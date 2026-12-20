import type { FC } from 'react';
import { Link } from 'react-router-dom';
import {
  MapPin,
  Phone,
  ArrowUp,
} from 'lucide-react';
import { FacebookMark } from '@/shared/ui/FacebookMark';
import { BotanicalBranch } from '@/shared/ui/BotanicalDecorations';
import { useCatalog } from '@/features/catalog';
import { getSiteInfo } from '@/features/restaurant/site';

const AUTHOR_PHONE = '0344123089';

export const Footer: FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { settings } = useCatalog();
  const site = getSiteInfo(settings);

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (compact) {
    return (
      <footer className="home-compact-footer px-6 py-5 font-['Tiger_Home_Body',sans-serif] md:px-10 md:py-7">
        <div className="mx-auto max-w-[1080px]">
          <div className="flex flex-wrap items-center gap-x-6">
            <Link to="/" aria-label="Tiger 345 — Trang chủ" className="mr-auto inline-flex min-h-11 items-center gap-2.5 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2">
              <img src="/tiger.svg" alt="" width="36" height="36" />
              <span className="font-['Tiger_Home_Brand',serif] text-[23px] font-bold leading-none tracking-tight">Tiger 345<span className="text-[#ed7328]">.</span></span>
            </Link>
            <button type="button" onClick={scrollToTop} aria-label="Lên đầu trang"
              className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded-sm text-xs whitespace-nowrap text-[#526071] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2">
              Lên đầu <ArrowUp size={14} aria-hidden="true" />
            </button>
          </div>

          <div className="mt-2 flex flex-col border-t border-[#0b3477]/10 pt-1 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <a
              href={`https://zalo.me/${AUTHOR_PHONE}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Thiết kế và phát triển bởi Minh Quân"
              className="group inline-flex min-h-10 items-center gap-2 rounded-sm py-1 text-[10px] tracking-[0.02em] text-[#7c8190] transition-colors hover:text-[#234386] focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[#ed7328]/70 transition-transform group-hover:scale-125" aria-hidden="true" />
              <span>Thiết kế &amp; phát triển</span>
              <span className="text-[#234386]/75">Minh Quân</span>
            </a>
            <p className="text-[11px] leading-5 text-[#626674] sm:order-first">© 2026 Tiger 345. Hẹn bạn một bữa ngon.</p>
          </div>
        </div>
      </footer>
    );
  }

  return (
    <footer className="bg-[#fbf9f6] text-[#000000] pt-12 pb-8 sm:pt-16 sm:pb-10 relative overflow-hidden border-t border-[#d2b68c]/40">

      {/* Botanical watermark */}
      <div
        aria-hidden="true"
        className="hidden sm:block absolute top-0 right-0 w-80 h-80 opacity-[0.07] pointer-events-none"
      >
        <BotanicalBranch className="w-full h-full rotate-45" color="#234386" />
      </div>

      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-10 relative z-10">

        {/* Top Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-8 sm:gap-10 pb-8 sm:pb-12 border-b border-[#d2b68c]/35">

          {/* Brand Col */}
          <div className="lg:col-span-5 space-y-4">
            <Link to="/" className="flex items-center gap-3 inline-block group">
              <img
                src="/tiger.svg"
                alt="Logo Tiger 345"
                className="w-10 h-10 rounded-full object-contain shadow-xs group-hover:scale-105 transition-transform"
              />
              <div className="flex flex-col">
                <span className="font-['Fraunces',serif] font-bold text-2xl tracking-tight text-[#234386] leading-none">
                  Tiger 345<span className="text-[#ed7328]">.</span>
                </span>
                <span className="text-[9px] tracking-[0.2em] font-semibold uppercase text-[#ed7328] mt-1">
                  Bếp Ẩm Thực Đương Đại
                </span>
              </div>
            </Link>

            <p className="font-['Be_Vietnam_Pro',sans-serif] text-xs sm:text-sm text-[#000000]/70 max-w-sm leading-relaxed font-normal">
              Gìn giữ hương vị Việt qua nguồn nguyên liệu tươi sạch và cách chế biến sáng tạo,
              để mỗi bữa ăn là một trải nghiệm trọn vẹn, gần gũi mà đầy cảm hứng.
            </p>

            <div className="font-['Dancing_Script',cursive] text-xl text-[#234386] font-semibold">
              Một bữa ăn ngon là một ngày tươi đẹp hơn.
            </div>
          </div>

          {/* Quick Nav */}
          <div className="lg:col-span-3 space-y-3">
            <h4 className="font-['Be_Vietnam_Pro',sans-serif] text-xs font-semibold text-[#234386] tracking-[0.16em] uppercase">
              Khám Phá
            </h4>
            <ul className="grid grid-cols-2 sm:grid-cols-1 gap-x-4 gap-y-2 text-xs sm:text-sm text-[#000000]/70 font-normal">
              <li>
                <Link to="/" className="hover:text-[#234386] hover:underline underline-offset-4 transition-colors">
                  Trang chủ
                </Link>
              </li>
              <li>
                <Link to="/menu?mode=dine-in" className="hover:text-[#234386] hover:underline underline-offset-4 transition-colors">
                  Thực đơn tại quán
                </Link>
              </li>
              <li>
                <Link to="/menu?mode=delivery" className="hover:text-[#234386] hover:underline underline-offset-4 transition-colors">
                  Thực đơn giao tận nơi
                </Link>
              </li>
              <li>
                <Link to="/reservation" className="hover:text-[#234386] hover:underline underline-offset-4 transition-colors">
                  Đặt bàn trực tuyến
                </Link>
              </li>
              <li>
                <Link to="/location" className="hover:text-[#234386] hover:underline underline-offset-4 transition-colors">
                  Địa chỉ & Liên hệ
                </Link>
              </li>
            </ul>
          </div>

          {/* Thông tin liên hệ & phục vụ */}
          <div className="lg:col-span-4 space-y-3">
            <h4 className="font-['Be_Vietnam_Pro',sans-serif] text-xs font-semibold text-[#234386] tracking-[0.16em] uppercase">
              Liên Hệ & Đặt Bàn Trực Tiếp
            </h4>
            <p className="text-xs text-[#000000]/65 leading-relaxed">
              Quý khách vui lòng liên hệ trực tiếp hotline để được tư vấn thực đơn, đặt bàn tiệc hoặc yêu cầu hỗ trợ nhanh nhất.
            </p>

            <div className="pt-2 text-xs text-[#000000]/65 space-y-1.5">
              {site.phoneHref ? <a href={site.phoneHref} className="flex items-center gap-2 hover:text-[#ed7328] transition-colors">
                <Phone size={12} className="text-[#ed7328] shrink-0" />
                <span>Hotline: {site.phoneDisplay}</span>
              </a> : <span>Hotline: {site.phoneDisplay}</span>}
              <div className="flex items-center gap-2">
                <MapPin size={12} className="text-[#ed7328] shrink-0" />
                <span>{site.addressShort}</span>
              </div>
              {site.facebook && <div className="flex items-center gap-2">
                <FacebookMark size={12} className="text-[#ed7328] shrink-0" />
                <a href={site.facebook} target="_blank" rel="noopener noreferrer" className="hover:text-[#ed7328] transition-colors">
                  Facebook: Tiger 345
                </a>
              </div>}
            </div>
          </div>

        </div>

        {/* Bottom bar */}
        <div className="pt-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#000000]/55">
          <div>
            © 2026 Tiger 345 Contemporary Bistro. Bản quyền được bảo lưu.
          </div>

          <div className="flex items-center gap-6">
            <Link to="/" className="hover:text-[#234386] transition-colors">Điều khoản</Link>
            <Link to="/" className="hover:text-[#234386] transition-colors">Chính sách</Link>
            {import.meta.env.DEV && (
              <Link to="/admin" className="text-amber-700 hover:text-amber-800 font-semibold transition-colors">
                Quản trị (Dev)
              </Link>
            )}
            <button
              type="button"
              onClick={scrollToTop}
              className="inline-flex items-center gap-1 text-[#234386] hover:text-[#ed7328] transition-colors py-1.5 px-3 rounded-full hover:bg-[#234386]/5 cursor-pointer font-medium"
            >
              <span>Lên đầu trang</span>
              <ArrowUp size={12} />
            </button>
          </div>
        </div>

      </div>
    </footer>
  );
};
