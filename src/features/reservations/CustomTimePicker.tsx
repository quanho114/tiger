import type { FC } from 'react';

const MINUTES = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'));

interface CustomTimePickerProps {
  hours: string[];
  value: string;
  isBookable: (time: string) => boolean;
  onChange: (time: string) => void;
}

/** Hour and minute buttons; times the restaurant cannot take are disabled rather than rejected later. */
export const CustomTimePicker: FC<CustomTimePickerProps> = ({ hours, value, isBookable, onChange }) => {
  const [hour, minute] = value.split(':');
  return (
    <div className="booking-custom">
      <span id="booking-hour">Giờ</span>
      <div role="group" aria-labelledby="booking-hour" className="booking-custom-hours">
        {hours.map(h => {
          // Keep the chosen minute when the new hour allows it.
          const time = [minute, ...MINUTES].map(m => `${h}:${m}`).find(isBookable);
          return (
            <button key={h} type="button" aria-label={`${h} giờ`} aria-pressed={h === hour} disabled={!time}
              onClick={() => { if (time) onChange(time); }}>{h}</button>
          );
        })}
      </div>
      <span id="booking-minute">Phút</span>
      <div role="group" aria-labelledby="booking-minute" className="booking-custom-minutes">
        {MINUTES.map(m => (
          <button key={m} type="button" aria-label={`${m} phút`} aria-pressed={m === minute} disabled={!isBookable(`${hour}:${m}`)}
            onClick={() => onChange(`${hour}:${m}`)}>{m}</button>
        ))}
      </div>
    </div>
  );
};
