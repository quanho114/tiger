import './HomeHeader.css';
import { useState, useEffect, useRef, useCallback } from 'react';
import type { FC } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Calendar, ShoppingBag, User, LogOut, Settings } from 'lucide-react';
import { BotanicalSprig } from '@/shared/ui/BotanicalDecorations';
import { useCart } from '@/features/cart';
import { useTableSession } from '@/features/table-session';
import { useAuth } from '@/features/auth';

const NAV_LINKS = [
  { name: 'Trang chủ', to: '/', id: 'home' },
  { name: 'Thực đơn', to: '/menu', id: 'menu' },
  { name: 'Đặt bàn', to: '/reservation', id: 'reservation' },
  { name: 'Địa chỉ', to: '/location', id: 'location' },
];

const ROUTE_BY_PATH: Record<string, string> = {
  '/': 'home',
  '/menu': 'menu',
  '/reservation': 'reservation',
  '/location': 'location',
};

export const Header: FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { totalCount, setCartOpen } = useCart();
  const { session } = useTableSession();
  const { role, user, customerProfile, adminProfile, signOut } = useAuth();
  const isAuthenticated = role === 'customer' || role === 'admin' || user !== null;
  const isAdmin = role === 'admin';

  const [isScrolled, setIsScrolled] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [failedAvatarSrc, setFailedAvatarSrc] = useState<string | null>(null);
  const accountRef = useRef<HTMLDivElement>(null);

  const activeSection = ROUTE_BY_PATH[location.pathname];

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 20);
    };
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Account dropdown: close on outside click / Escape
  useEffect(() => {
    if (!accountMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (accountRef.current && !accountRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAccountMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [accountMenuOpen]);

  // Reset avatar fallback when the source URL changes
  const displayName =
    adminProfile?.displayName ||
    customerProfile?.displayName ||
    user?.user_metadata?.full_name ||
    user?.email?.split('@')[0] ||
    'Tài khoản';
  const rawAvatarSrc =
    customerProfile?.avatarUrl || user?.user_metadata?.avatar_url || null;
  const avatarSrc =
    rawAvatarSrc && rawAvatarSrc !== failedAvatarSrc ? rawAvatarSrc : null;
  const accountInitial = (displayName.trim().charAt(0) || 'K').toUpperCase();

  const handleSignOut = async () => {
    setAccountMenuOpen(false);
    await signOut();
    navigate('/');
  };

  const navRef = useRef<HTMLElement>(null);
  const itemsRef = useRef<Record<string, HTMLAnchorElement | null>>({});
  const [indicatorStyle, setIndicatorStyle] = useState<{ left: number; width: number; opacity: number }>({
    left: 0,
    width: 0,
    opacity: 0,
  });
  const [hasMounted, setHasMounted] = useState(false);

  const handleLogoClick = () => {
    if (location.pathname === '/') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      navigate('/');
    }
  };

  const handleNavLinkClick = (to: string) => {
    if (location.pathname === to) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const updateIndicator = useCallback(() => {
    const activeEl = activeSection ? itemsRef.current[activeSection] : null;
    const container = navRef.current;
    if (activeEl && container) {
      const containerRect = container.getBoundingClientRect();
      const activeRect = activeEl.getBoundingClientRect();
      const left = activeRect.left - containerRect.left;
      const width = activeRect.width;
      setIndicatorStyle({
        left,
        width,
        opacity: 1,
      });
    } else {
      setIndicatorStyle(current => ({ ...current, opacity: 0 }));
    }
  }, [activeSection]);

  useEffect(() => {
    updateIndicator();

    const container = navRef.current;
    if (!container) return;

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        updateIndicator();
      });
      resizeObserver.observe(container);
    }

    if (document.fonts) {
      document.fonts.ready.then(updateIndicator);
    }

    const rafId = requestAnimationFrame(() => {
      setHasMounted(true);
    });

    return () => {
      resizeObserver?.disconnect();
      cancelAnimationFrame(rafId);
    };
  }, [updateIndicator]);

  return (
    <>
      <header
        data-home={location.pathname === '/' || undefined}
        style={{ paddingRight: 'var(--scrollbar-compensation, 0px)' }}
        className={`fixed top-0 left-0 right-0 z-40 transition-all duration-300 ${isScrolled
            ? 'bg-[#fbf9f6]/95 backdrop-blur-md shadow-xs py-2.5 md:py-[18px]'
            : 'bg-transparent py-3 md:py-[18px]'
          }`}
      >
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-10">
          <div className="flex items-center justify-between gap-2">

            {/* Brand Logo — compact on mobile */}
            <button
              type="button"
              onClick={handleLogoClick}
              data-at-table={!!session || undefined}
              className="site-brand flex items-center gap-2 sm:gap-3 group focus:outline-none shrink-0 min-w-0 cursor-pointer"
              aria-label="Tiger 345 — Trang chủ"
            >
              <img
                src="/tiger.svg"
                alt="Logo Tiger 345"
                className="w-8 h-8 sm:w-10 sm:h-10 rounded-full object-contain shadow-xs group-hover:scale-105 transition-transform duration-200 shrink-0"
              />
              <div className="flex flex-col min-w-0 md:max-lg:group-data-at-table:hidden">
                <span className="font-['Fraunces',serif] font-bold text-lg sm:text-xl md:text-2xl tracking-tight text-[#234386] leading-none whitespace-nowrap">
                  Tiger 345<span className="text-[#ed7328]">.</span>
                </span>
                <img
                  src="/brand/tiger345/vector/tiger-tagline.svg"
                  alt="Ẩm thực đương đại"
                  className="w-[120px] sm:w-[132px] md:w-[150px] h-auto mt-0.5"
                />
              </div>
            </button>

            {/* Desktop Navigation Links - Be Vietnam Pro 14px / 600 with single shared sliding underline */}
            <nav ref={navRef} className="relative hidden md:flex items-center gap-6 lg:gap-10">
              {NAV_LINKS.map((link) => {
                // The adjacent booking button already leads to this destination.
                if (location.pathname === '/' && link.id === 'reservation') return null;
                const isActive = activeSection === link.id;
                return (
                  <NavLink
                    key={link.id}
                    ref={(el) => {
                      itemsRef.current[link.id] = el;
                    }}
                    to={link.to}
                    onClick={() => handleNavLinkClick(link.to)}
                    className={`relative inline-flex min-h-11 items-center whitespace-nowrap font-['Be_Vietnam_Pro',sans-serif] text-[15px] font-semibold transition-colors duration-200 outline-none focus-visible:ring-2 focus-visible:ring-[#234386]/40 focus-visible:rounded-sm ${isActive
                        ? 'text-[#234386]'
                        : 'text-[#000000]/70 hover:text-[#234386]'
                      }`}
                  >
                    {link.name}
                  </NavLink>
                );
              })}

              {/* Single Shared Sliding Active Indicator */}
              <span
                aria-hidden="true"
                className={`absolute bottom-1.5 left-0 h-[2px] bg-[#234386] rounded-full pointer-events-none motion-reduce:transition-none ${hasMounted
                    ? 'transition-[transform,width,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]'
                    : ''
                  }`}
                style={{
                  transform: `translateX(${indicatorStyle.left}px)`,
                  width: `${indicatorStyle.width}px`,
                  opacity: indicatorStyle.opacity,
                }}
              />
            </nav>

            {/* Right Action Controls — Logo → Nav → Cart → CTA → Divider → Slogan → Account */}
            <div className="site-actions flex items-center gap-1 sm:gap-2 md:gap-0 shrink-0">

              {/* Active Table Session Indicator */}
              {session && (
                <div
                  className="site-table inline-flex items-center gap-1.5 px-2.5 py-1 sm:px-3 sm:py-1 rounded-full bg-[#ed7328]/10 text-[#ed7328] border border-[#ed7328]/25 text-xs font-semibold shadow-2xs md:mr-2 md:max-lg:max-w-28"
                  title={`Đang gọi món tại ${session.tableName}`}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-[#ed7328] animate-pulse" />
                  <span className="truncate">{session.tableName}</span>
                </div>
              )}

              {/* Delivery / Table Cart Trigger */}
              <div className="flex items-center gap-0.5 sm:gap-1">
                <button
                  type="button"
                  onClick={() => setCartOpen(true)}
                  className={`hidden md:flex relative items-center justify-center w-11 h-11 text-[#234386]/80 hover:text-[#ed7328] hover:bg-[#234386]/8 rounded-full transition-colors`}
                  aria-label="Xem giỏ hàng giao tận nơi"
                  title="Giỏ hàng giao tận nơi"
                >
                  <ShoppingBag size={20} />
                  {totalCount > 0 && (
                    <span className="absolute top-0.5 right-0.5 min-w-[17px] h-[17px] px-1 bg-[#ed7328] text-white text-[10px] font-semibold rounded-full flex items-center justify-center shadow-xs leading-none animate-in zoom-in-75 duration-150">
                      {totalCount}
                    </span>
                  )}
                </button>
              </div>

              {/* Home shows this button; every other page keeps the "Đặt bàn" link instead, so there is one way in. */}
              {location.pathname === '/' && (
                <button
                  type="button"
                  onClick={() => navigate('/reservation')}
                  className="site-header-booking hidden md:inline-flex font-['Be_Vietnam_Pro',sans-serif] items-center gap-2 bg-[#234386] hover:bg-[#1a3468] text-[#ffffff] px-5 sm:px-6 py-2.5 rounded-full text-[14px] font-semibold shadow-xs hover:shadow-sm transition-all duration-200 hover:-translate-y-0.5 md:ml-5 max-xl:order-3"
                >
                  <Calendar size={15} />
                  <span>Đặt bàn ngay</span>
                </button>
              )}

              {/* Top Right Corner Handwritten Accent (Dancing Script 500-600) — desktop xl only */}
              <div className="site-header-motto hidden xl:flex items-center gap-1.5 xl:ml-5 xl:pl-5 border-l border-[#d2b68c]/35">
                <BotanicalSprig className="w-5 h-5 -rotate-12" color="#4a6741" />
                <span className="font-['Dancing_Script',cursive] text-[18px] text-[#4a6741] font-semibold tracking-tight whitespace-nowrap">
                  Good Food, Brighter Days
                </span>
              </div>

              {/* Customer / Admin Account — in-flow below xl, docked to the viewport corner on xl+ */}
              <div ref={accountRef} className="relative hidden md:flex shrink-0 items-center md:ml-1 max-xl:order-2 xl:ml-0 xl:absolute xl:right-8 xl:top-1/2 xl:-translate-y-1/2">
                {isAuthenticated ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setAccountMenuOpen((v) => !v)}
                      className="flex items-center justify-center w-11 h-11 rounded-full overflow-hidden bg-[#fffefb] border border-[#e3d6bd] hover:border-[#234386]/50 transition-colors cursor-pointer"
                      aria-label={`Tài khoản ${displayName}`}
                      aria-haspopup="menu"
                      aria-expanded={accountMenuOpen}
                      title={displayName}
                    >
                      {avatarSrc ? (
                        <img
                          src={avatarSrc}
                          alt=""
                          className="w-full h-full object-cover"
                          onError={() => setFailedAvatarSrc(rawAvatarSrc)}
                        />
                      ) : (
                        <span className="font-['Be_Vietnam_Pro',sans-serif] text-sm font-semibold text-[#234386]">
                          {accountInitial}
                        </span>
                      )}
                    </button>
                    {accountMenuOpen && (
                      <div
                        role="menu"
                        aria-label="Menu tài khoản"
                        className="absolute right-0 top-full mt-2 w-56 py-1.5 bg-white rounded-2xl border border-[#e3d6bd] shadow-[0_8px_24px_rgba(35,67,134,0.12)] overflow-hidden animate-in fade-in zoom-in-95 duration-150"
                      >
                        {isAdmin ? (
                          <>
                            <div className="px-4 py-2.5 border-b border-[#e3d6bd]/60">
                              <p className="text-xs font-semibold text-[#171a17] truncate">
                                {displayName}
                              </p>
                              <div className="mt-1 flex items-center gap-1.5">
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#7cd56e]/20 text-[#24541c] border border-[#7cd56e]/40">
                                  Quản trị viên
                                </span>
                              </div>
                            </div>
                            <div className="py-1">
                              <Link
                                reloadDocument to="/admin"
                                onClick={() => setAccountMenuOpen(false)}
                                className="flex items-center gap-2.5 px-4 py-2.5 text-[13px] font-medium text-[#234386] hover:bg-[#fbf9f6] transition-colors"
                              >
                                <Settings size={15} className="text-[#234386] shrink-0" />
                                <span>Trang quản trị</span>
                              </Link>
                            </div>
                            <div className="my-1 border-t border-[#d2b68c]/25" />
                            <button
                              type="button"
                              role="menuitem"
                              onClick={handleSignOut}
                              className="flex w-full items-center gap-2.5 px-4 py-2.5 text-[13px] font-medium text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                            >
                              <LogOut size={15} className="shrink-0" />
                              <span>Đăng xuất</span>
                            </button>
                          </>
                        ) : (
                          <>
                            <div className="px-4 py-2 border-b border-[#e3d6bd]/60">
                              <p className="text-xs font-semibold text-[#171a17] truncate">
                                {displayName}
                              </p>
                              <p className="text-[11px] text-[#787979]">Khách hàng thân thiết</p>
                            </div>
                            <NavLink
                              to="/account"
                              end
                              onClick={() => setAccountMenuOpen(false)}
                              className="flex items-center gap-2.5 px-4 py-2.5 text-[13px] font-medium text-[#000000]/75 hover:bg-[#fbf9f6] hover:text-[#234386] transition-colors"
                            >
                              <User size={15} className="text-[#234386]/60 shrink-0" />
                              <span>Tài khoản của tôi</span>
                            </NavLink>
                            <NavLink
                              to="/account/reservations"
                              onClick={() => setAccountMenuOpen(false)}
                              className="flex items-center gap-2.5 px-4 py-2.5 text-[13px] font-medium text-[#000000]/75 hover:bg-[#fbf9f6] hover:text-[#234386] transition-colors"
                            >
                              <Calendar size={15} className="text-[#234386]/60 shrink-0" />
                              <span>Lịch sử đặt bàn</span>
                            </NavLink>
                            <NavLink
                              to="/account/orders"
                              onClick={() => setAccountMenuOpen(false)}
                              className="flex items-center gap-2.5 px-4 py-2.5 text-[13px] font-medium text-[#000000]/75 hover:bg-[#fbf9f6] hover:text-[#234386] transition-colors"
                            >
                              <ShoppingBag size={15} className="text-[#234386]/60 shrink-0" />
                              <span>Đơn hàng</span>
                            </NavLink>
                            <div className="my-1.5 border-t border-[#d2b68c]/25" />
                            <button
                              type="button"
                              role="menuitem"
                              onClick={handleSignOut}
                              className="flex w-full items-center gap-2.5 px-4 py-2.5 text-[13px] font-medium text-[#000000]/75 hover:bg-[#fbf9f6] hover:text-[#234386] transition-colors"
                            >
                              <LogOut size={15} className="text-[#234386]/60 shrink-0" />
                              <span>Đăng xuất</span>
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => navigate('/login')}
                    className="flex items-center justify-center w-11 h-11 rounded-full text-[#234386]/70 hover:text-[#234386] hover:bg-[#234386]/8 transition-colors cursor-pointer"
                    aria-label="Đăng nhập"
                    title="Đăng nhập"
                  >
                    <User size={21} />
                  </button>
                )}
              </div>

            </div>

          </div>
        </div>
      </header>

    </>
  );
};
