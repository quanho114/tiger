import { useSyncExternalStore, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import './CustomerDisplay.css';

// The pre-React welcome reads the same media query from index.html.
const desktop = window.matchMedia(document.documentElement.dataset.desktopQuery!);

function subscribe(onChange: () => void) {
  desktop.addEventListener('change', onChange);
  return () => desktop.removeEventListener('change', onChange);
}

export function CustomerDisplay({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const isDesktop = useSyncExternalStore(subscribe, () => desktop.matches);
  // Allow the OAuth callback to exchange its code and clear sensitive URL params.
  if (!isDesktop || /^\/(?:admin(?:\/|$)|auth\/callback\/*$)/i.test(pathname)) return children;

  return (
    <main className="desktop-notice" aria-labelledby="desktop-notice-title">
      <div className="desktop-notice-art" aria-hidden="true">
        <img src="/brand/tiger345/concierge/tiger-bot-tet.webp" alt="" width="180" height="180" />
      </div>
      <p className="desktop-notice-brand">Tiger 345</p>
      <h1 id="desktop-notice-title">Hẹn bạn trên điện thoại <br />hoặc máy tính bảng</h1>
      <p className="desktop-notice-copy">
        Tiger 345 đang hoàn thiện phiên bản máy tính. Bạn mở lại đường dẫn này trên thiết bị di động để xem thực đơn và đặt bàn nhé.
      </p>
    </main>
  );
}
