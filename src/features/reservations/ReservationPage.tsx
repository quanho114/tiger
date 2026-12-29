import { useState, useId, useRef, type FC, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowLeft, CalendarDays, ChevronDown, Clock, Minus, Moon, Phone, Plus, Sun } from 'lucide-react';
import { getVietnamNow, validatePhoneNumber, validateReservationDateTime } from '@/shared/lib/validation';
import { Field } from '@/shared/ui/Field';
import { useCatalog } from '@/features/catalog';
import { formatPhoneDisplay } from '@/features/restaurant/site';
import { submitReservation, type ReservationReceipt } from '@/features/reservations';

import { sanitizePhoneHref } from '@/shared/lib/security';
import { BookingHero } from './BookingHero';
import { CustomTimePicker } from './CustomTimePicker';
import './ReservationPage.css';

const slots = [
  '11:00', '11:30', '12:00', '12:30', '13:00', '13:30',
  '17:30', '18:00', '18:30', '19:00', '19:30', '20:00', '20:30', '21:00',
];

function offsetDate(day: string, offset: number) {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function preferredTime(day: string, preferred: string, times: string[]) {
  if (validateReservationDateTime(day, preferred).isValid) return preferred;
  return times.find(t => validateReservationDateTime(day, t).isValid) ?? preferred;
}

const shortDate = (day: string) => day.slice(8) + '/' + day.slice(5, 7);

const MAX_BOWLS = 5;
const LUNCH_HOURS = ['10', '11', '12', '13', '14'];
const DINNER_HOURS = ['17', '18', '19', '20', '21'];

export const ReservationPage: FC = () => {
  const location = useLocation();
  const prefill = new URLSearchParams(location.search);
  const prefillStartsAt = prefill.get('starts_at');
  const prefillDate = prefillStartsAt && !isNaN(Date.parse(prefillStartsAt))
    ? new Date(prefillStartsAt).toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }) : null;
  const prefillTime = prefillStartsAt && !isNaN(Date.parse(prefillStartsAt))
    ? new Date(prefillStartsAt).toLocaleTimeString('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' }) : null;
  const prefillGuests = Number(prefill.get('guest_count'));
  const dishNameFromState = (location.state as { dishName?: string } | null)?.dishName;
  const initialNote = dishNameFromState ? `Thực khách mong muốn thưởng thức món: ${dishNameFromState}` : '';

  const { settings } = useCatalog();
  const seatingAreas = settings?.seating_areas || [];

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const today = getVietnamNow().isoDate;
  const [date, setDate] = useState(() => prefillDate ?? (
    validateReservationDateTime(today, '21:00').isValid ? today : offsetDate(today, 1)
  ));
  const [timeSlot, setTimeSlot] = useState(() => prefillTime ?? preferredTime(date, '18:30', slots));
  const [guestCount, setGuestCount] = useState(Number.isInteger(prefillGuests) && prefillGuests >= 1 && prefillGuests <= 30 ? String(prefillGuests) : '4');
  const [seatingAreaId, setSeatingAreaId] = useState<string>('');
  const [note, setNote] = useState(initialNote);
  const [formStep, setFormStep] = useState<1 | 2>(1);
  const title = useRef<HTMLHeadingElement>(null);

  const [receipt, setReceipt] = useState<ReservationReceipt | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [nameError, setNameError] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [apiError, setApiError] = useState<string | null>(null);

  // Stable idempotency key for retries on identical input
  const defaultKeyId = useId();
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => `idemp-resv-${Date.now()}-${defaultKeyId.replace(/[^a-zA-Z0-9]/g, '')}`);

  const [customTimeOpen, setCustomTimeOpen] = useState(false);
  const isCustomTime = !slots.includes(timeSlot);
  // The restaurant's own booking hours for that weekday; the server checks the same window again.
  const intake = settings?.business_hours.filter(h => h.service_type === 'reservation' && h.weekday === new Date(date + 'T12:00:00Z').getUTCDay()) ?? [];
  const isBookable = (time: string) => validateReservationDateTime(date, time).isValid
    && (intake.length ? intake.some(h => time >= h.open_time.slice(0, 5) && time <= h.close_time.slice(0, 5)) : time <= '21:00');
  // Start from the first day that still takes bookings, so no dead choice is shown.
  const firstDay = validateReservationDateTime(today, '21:00').isValid ? 0 : 1;
  const days = [0, 1, 2, 3, 4].map(offset => offsetDate(today, firstDay + offset));
  const customDate = !days.includes(date);
  const dinner = timeSlot >= '15:00';
  const dayWord = date === today ? 'nay' : date === offsetDate(today, 1) ? 'mai'
    : new Date(date + 'T12:00:00Z').toLocaleDateString('vi-VN', { weekday: 'long', timeZone: 'UTC' }).replace(/^T/, 't').replace('Nhật', 'nhật') + ' ' + shortDate(date);
  const when = `${dinner ? 'tối' : 'trưa'} ${dayWord}`;
  const hotline = sanitizePhoneHref(settings?.phone);
  const lastDay = offsetDate(today, 30);
  const timeError = () => {
    if (date > lastDay) return 'Chọn ngày trong vòng 30 ngày tới.';
    return validateReservationDateTime(date, timeSlot).error;
  };

  function selectDay(day: string) {
    if (!day) return;
    setDate(day);
    setTimeSlot(preferredTime(day, timeSlot, slots));
    setApiError(null);
  }

  function goToStep(step: 1 | 2) {
    setApiError(null);
    setFormStep(step);
    window.scrollTo({ top: 0, behavior: 'instant' });
    requestAnimationFrame(() => title.current?.focus({ preventScroll: true }));
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    const invalidTime = timeError();
    if (invalidTime) {
      goToStep(1);
      setApiError(invalidTime);
      return;
    }
    if (formStep === 1) {
      goToStep(2);
      return;
    }
    const trimmedName = fullName.trim();
    const phoneValidation = validatePhoneNumber(phone);
    const invalidName = trimmedName.length < 2 || trimmedName.length > 100;
    setNameError(invalidName ? 'Nhập họ tên từ 2 đến 100 ký tự.' : '');
    setPhoneError(phoneValidation.isValid ? '' : 'Nhập số di động Việt Nam hợp lệ.');
    if (invalidName || !phoneValidation.isValid) return;
    const guests = Number(guestCount);
    if (!Number.isInteger(guests) || guests < 1 || guests > 30) {
      goToStep(1);
      setApiError('Chọn từ 1 đến 30 khách.');
      return;
    }
    setApiError(null);
    // Convert local VN datetime (UTC+7) to ISO 8601 UTC string
    const startsAtIso = new Date(`${date}T${timeSlot}:00+07:00`).toISOString();

    try {
      setIsSubmitting(true);
      const res = await submitReservation(
        {
          customer_name: trimmedName,
          customer_phone: phoneValidation.normalized || phone.trim(),
          starts_at: startsAtIso,
          guest_count: guests,
          seating_area_id: seatingAreaId || null,
          note: note.trim() || undefined,
        },
        idempotencyKey
      );

      setReceipt(res);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Không thể gửi yêu cầu đặt bàn';
      if (msg.includes('RESERVATION_NOTICE_TOO_SHORT')) {
        setApiError('Quán cần tối thiểu 30 phút để chuẩn bị. Vui lòng chọn giờ hẹn muộn hơn.');
      } else if (msg.includes('RESERVATION_TOO_FAR_AHEAD')) {
        setApiError('Quán chỉ nhận đặt bàn trước tối đa 30 ngày.');
      } else if (msg.includes('SERVICE_CLOSED')) {
        setApiError('Nhà hàng đóng cửa trong ngày hoặc khung giờ này. Vui lòng chọn ngày khác.');
      } else if (msg.includes('OUTSIDE_RESERVATION_HOURS')) {
        setApiError('Khung giờ nhận đặt bàn là từ 10:30 đến 21:00.');
      } else {
        setApiError(msg);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  function handleReset() {
    setReceipt(null);
    setNote('');
    setIdempotencyKey(`idemp-resv-${Date.now()}-${defaultKeyId.replace(/[^a-zA-Z0-9]/g, '')}`);
    goToStep(1);
  }

  const support = hotline && (
    <a className="booking-phone" href={hotline}><Phone size={15} aria-hidden="true" /> {formatPhoneDisplay(settings?.phone)}</a>
  );

  if (receipt) {
    const visit = getVietnamNow(new Date(receipt.starts_at));
    return (
      <section className="booking" data-step="receipt">
        <BookingHero lines={['Cảm ơn', 'bạn nhé']} evening={visit.timeString >= '15:00'} size="poster" />
        <div className="booking-body">
          <div>
            <h2>Đã nhận yêu cầu đặt bàn</h2>
            <p><strong>Chờ nhà hàng xác nhận</strong> qua điện thoại, bạn để ý máy giúp quán nhé.</p>
          </div>
          <dl className="booking-receipt">
            <div className="booking-code"><dt>Mã đặt bàn</dt><dd>{receipt.code}</dd></div>
            <div><dt>Giờ đến</dt><dd>{visit.timeString} · {shortDate(visit.isoDate)}/{visit.year}</dd></div>
            <div><dt>Số khách</dt><dd>{receipt.guest_count}</dd></div>
            <div><dt>Liên hệ</dt><dd>{receipt.customer_name} · {receipt.customer_phone}</dd></div>
            <div><dt>Chỗ ngồi</dt><dd>{receipt.area_name_snapshot || 'Quán xếp'}</dd></div>
            {receipt.note && <div><dt>Ghi chú</dt><dd>{receipt.note}</dd></div>}
          </dl>
          <Link className="booking-primary" to="/menu">Xem thực đơn</Link>
          <div className="booking-help">
            <button type="button" onClick={handleReset}>Đặt thêm bàn</button>
            {support}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="booking" data-step={formStep}>
      <BookingHero lines={formStep === 1 ? ['Đặt', 'bàn'] : ['Xin chào', 'bạn nhé']} evening={dinner}
        size={formStep === 1 ? 'default' : 'compact'} titleRef={title} />
      <form className="booking-body" onSubmit={handleSubmit} noValidate>
        <p className="sr-only">Bước {formStep} trên 2</p>
        {formStep === 1 ? (
          <>
            <div className="booking-row">
              <div>
                <label htmlFor="booking-count">Số khách</label>
                <div className="booking-bowls" aria-hidden="true">
                  {Array.from({ length: Math.min(Number(guestCount), MAX_BOWLS) }, (_, i) => (
                    <svg key={i} viewBox="0 0 30 20"><path d="M1 3h28c0 8-4 12-8 14v2H9v-2C5 15 1 11 1 3z" /></svg>
                  ))}
                  {Number(guestCount) > MAX_BOWLS && <span>+{Number(guestCount) - MAX_BOWLS}</span>}
                </div>
              </div>
              <div className="booking-stepper">
                <button type="button" aria-label="Giảm số khách" disabled={guestCount === '1'}
                  onClick={() => setGuestCount(String(Number(guestCount) - 1))}><Minus size={22} /></button>
                <select id="booking-count" value={guestCount} onChange={e => setGuestCount(e.target.value)}>
                  {Array.from({ length: 30 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
                </select>
                <button type="button" aria-label="Tăng số khách" disabled={guestCount === '30'}
                  onClick={() => setGuestCount(String(Number(guestCount) + 1))}><Plus size={22} /></button>
              </div>
            </div>

            <fieldset>
              <legend>Ngày dùng bữa</legend>
              <div className="booking-strip booking-dates">
                {days.map(day => {
                  const label = day === today ? 'Hôm nay' : day === offsetDate(today, 1) ? 'Mai'
                    : new Date(day + 'T12:00:00Z').toLocaleDateString('vi-VN', { weekday: 'short', timeZone: 'UTC' });
                  return (
                    <button key={day} type="button" aria-label={`${label} ${shortDate(day)}`} aria-pressed={date === day} onClick={() => selectDay(day)}>
                      <small>{label}</small>
                      <b>{Number(day.slice(8))}</b>
                    </button>
                  );
                })}
                <label className="booking-calendar" data-selected={customDate}>
                  <small>Khác</small>
                  {customDate ? <b>{shortDate(date)}</b> : <CalendarDays size={22} aria-hidden="true" />}
                  <input type="date" aria-label="Ngày dùng bữa" value={date} min={today} max={lastDay}
                    onChange={event => selectDay(event.target.value)} />
                </label>
              </div>
            </fieldset>

            <div role="group" aria-labelledby="booking-time">
              <div className="booking-row">
                <strong id="booking-time">Giờ đến</strong>
                <div className="booking-period">
                  {[false, true].map(evening => {
                    const times = slots.filter(t => (t >= '15:00') === evening);
                    return (
                      <button key={String(evening)} type="button" aria-pressed={dinner === evening}
                        disabled={!times.some(t => validateReservationDateTime(date, t).isValid)}
                        onClick={() => {
                          if (dinner !== evening) setTimeSlot(preferredTime(date, evening ? '18:30' : '12:00', times));
                          setApiError(null);
                        }}>
                        {evening ? <Moon size={18} /> : <Sun size={18} />} {evening ? 'Tối' : 'Trưa'}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="booking-strip booking-times">
                {customTimeOpen ? (
                  <CustomTimePicker hours={dinner ? DINNER_HOURS : LUNCH_HOURS} value={timeSlot} isBookable={isBookable}
                    onChange={time => { setTimeSlot(time); setApiError(null); }} />
                ) : (
                  <div className="booking-slots" data-evening={dinner}>
                    {slots.filter(t => (t >= '15:00') === dinner).map(slot => (
                      <button key={slot} type="button" aria-pressed={timeSlot === slot}
                        disabled={!validateReservationDateTime(date, slot).isValid}
                        onClick={() => { setTimeSlot(slot); setApiError(null); }}>
                        {slot}
                      </button>
                    ))}
                  </div>
                )}
                <button type="button" className="booking-custom-toggle" aria-expanded={customTimeOpen}
                  aria-pressed={isCustomTime && !customTimeOpen} onClick={() => setCustomTimeOpen(open => !open)}>
                  <Clock size={18} aria-hidden="true" />
                  {customTimeOpen ? 'Xem giờ gợi ý' : isCustomTime ? `Giờ khác · ${timeSlot}` : 'Chọn giờ khác'}
                </button>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="booking-row booking-summary">
              <button type="button" aria-label="Quay lại" disabled={isSubmitting} onClick={() => goToStep(1)}><ArrowLeft size={22} /></button>
              <strong>{when.replace(/^t/, 'T')} · {timeSlot} · {guestCount} khách</strong>
              <button type="button" disabled={isSubmitting} onClick={() => goToStep(1)}>Sửa</button>
            </div>
            <Field label="Họ và tên" required error={nameError}>
              <input type="text" autoComplete="name" maxLength={100} placeholder="Nguyễn Văn An"
                value={fullName} onChange={e => { setFullName(e.target.value); setNameError(''); }} />
            </Field>
            <Field label="Số điện thoại" required error={phoneError}>
              <input type="tel" autoComplete="tel" placeholder="09xx xxx xxx"
                value={phone} onChange={e => { setPhone(e.target.value); setPhoneError(''); }} />
            </Field>
            <Field label="Ghi chú cho quán (không bắt buộc)">
              <textarea rows={3} maxLength={500} placeholder="Ví dụ: mừng sinh nhật, cần ghế cho bé, ăn ít cay…" value={note} onChange={e => setNote(e.target.value)} />
            </Field>
            {seatingAreas.length > 0 && (
              <fieldset>
                <legend>Chỗ ngồi</legend>
                <div className="booking-strip booking-areas">
                  {[{ id: '', name: 'Quán xếp' }, ...seatingAreas].map(area => (
                    <button key={area.id} type="button" aria-pressed={seatingAreaId === area.id} onClick={() => setSeatingAreaId(area.id)}>
                      {area.name}
                    </button>
                  ))}
                </div>
              </fieldset>
            )}
          </>
        )}
        {apiError && <p className="booking-error" role="alert">{apiError}</p>}
        <div className="booking-submit">
          <button key={formStep} className="booking-primary" type="submit" disabled={isSubmitting}>
            {formStep === 1 ? `Tiếp tục · ${timeSlot} ${when}` : isSubmitting ? 'Đang gửi…' : 'Gửi yêu cầu đặt bàn'}
          </button>
        </div>
        <div className="booking-help">
          <details>
            <summary>Lưu ý đặt bàn <ChevronDown size={16} /></summary>
            <p>Đặt trước ít nhất 30 phút. Quán giữ bàn 15 phút sau giờ hẹn.</p>
            <p>Trưa 10:30–14:00 · Tối 17:30–22:30</p>
            <p>Không cần đặt cọc. Gọi quán nếu bạn muốn đổi giờ.</p>
          </details>
          {support}
        </div>
      </form>
    </section>
  );
};
