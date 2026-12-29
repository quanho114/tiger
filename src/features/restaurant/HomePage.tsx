import type { FC } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CalendarDays, ChevronRight, Clock3, Phone } from 'lucide-react';
import { useCatalog } from '@/features/catalog';
import type { MenuItem } from '@/features/catalog/types';
import { DishImage } from '@/features/catalog/components/DishImage';
import { toLegacyMenuItem } from '@/features/catalog/legacyMenuItem';
import { useMouseDragScroll } from '@/shared/hooks/useMouseDragScroll';
import { FacebookMark } from '@/shared/ui/FacebookMark';
import { TetBannerArt } from './components/TetBannerArt';
import { getSiteInfo, SITE } from './site';
import './HomePage.css';

function dishPrice(dish: MenuItem): string {
  if (dish.pricing_mode === 'market') return 'Theo thời giá';
  if (dish.pricing_mode === 'unknown') return 'Liên hệ';
  if (dish.pricing_mode === 'range') {
    return `${(dish.price_min ?? dish.price_vnd).toLocaleString('vi-VN')} – ${(dish.price_max ?? dish.price_vnd).toLocaleString('vi-VN')} đ`;
  }
  return `${dish.price_vnd.toLocaleString('vi-VN')} đ`;
}

export const HomePage: FC = () => {
  const dishRailDrag = useMouseDragScroll<HTMLUListElement>();
  const { featuredItems, items, settings, isLoadingMenu, menuError } = useCatalog();
  const signatureDishes = items
    .filter(dish => dish.available && dish.is_signature)
    .sort((a, b) => (a.featured_rank ?? Infinity) - (b.featured_rank ?? Infinity));
  const featuredAlternatives = featuredItems.filter(dish => dish.available && !dish.is_signature);
  const teaserDishes = [...signatureDishes, ...featuredAlternatives].slice(0, 3);
  const restaurantPhoto = items.find(dish =>
    dish.available && dish.image_source === 'restaurant' && (dish.image_path || dish.image_url)
    && !teaserDishes.includes(dish)
  );
  const site = getSiteInfo(settings);
  const hasAddress = site.addressFull !== SITE.addressFull;
  const hasConfirmedHours = site.hours !== SITE.hours && site.hours !== '00:00 – 23:59';

  return (
    <div className="space-y-0">
      <section className="tet-banner" aria-labelledby="tet-banner-title">
        <div className="tet-banner-layout">
          <div className="tet-banner-heading">
            <span className="tet-petals" aria-hidden="true"><i /><i /><i /></span>
            <p className="tet-banner-year"><span>Mừng xuân 2027</span></p>
            <h1 id="tet-banner-title">
              <span className="tet-banner-greeting">Tết sum vầy</span>{' '}
              <span className="tet-banner-signature">ở Tiger 345</span>
            </h1>
          </div>
          <TetBannerArt />
          <div className="tet-banner-copy">
            <p className="tet-banner-invitation">Đậm vị Tết, trọn tình thân.</p>
            <div className="tet-banner-actions">
              <Link className="tet-banner-menu" to="/menu">
                Xem thực đơn <ArrowRight size={17} aria-hidden="true" />
              </Link>
              <Link
                className="tet-banner-book"
                to="/reservation"
                aria-labelledby="tet-banner-book-title"
                aria-describedby="tet-banner-book-sub"
              >
                <span className="tet-banner-book-icon" aria-hidden="true">
                  <CalendarDays size={18} />
                </span>
                <span className="tet-banner-book-body">
                  <span id="tet-banner-book-title" className="tet-banner-book-title">
                    Đặt bàn đón Tết
                  </span>
                  <span id="tet-banner-book-sub" className="tet-banner-book-sub">
                    Giữ chỗ trưa · tối · Nhóm 1–30 khách
                  </span>
                </span>
                <span className="tet-banner-book-arrow" aria-hidden="true">
                  <ChevronRight size={16} />
                </span>
              </Link>
            </div>
          </div>
        </div>
      </section>

      <div className="home-content">
        <section className="home-highlights" aria-labelledby="home-highlights-title">
          <div className="home-section-heading home-content-container">
            <h2 id="home-highlights-title">Món ngon đặc trưng</h2>
            <Link className="home-text-link" to="/menu">
              Xem thực đơn <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>

          {isLoadingMenu ? (
            <div className="home-dish-rail" role="status" aria-label="Đang tải món ngon">
              {[0, 1, 2].map(index => (
                <div key={index} className="home-dish-skeleton" aria-hidden="true">
                  <div /><span /><span />
                </div>
              ))}
            </div>
          ) : teaserDishes.length ? (
            <ul className="home-dish-rail" aria-label="Món ngon nổi bật" {...dishRailDrag}>
              {teaserDishes.map(dish => (
                <li className="home-dish" key={dish.id}>
                  <Link to="/menu" className="home-dish-link" aria-label={`Xem thực đơn: ${dish.name}`}>
                    <div className="home-dish-image">
                      <DishImage dish={toLegacyMenuItem(dish)} />
                    </div>
                    <h3>{dish.name}</h3>
                    <span className="home-dish-price">{dishPrice(dish)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="home-content-container home-catalog-notice" role="status">
              {menuError ? 'Chưa tải được món ngon. Bạn có thể thử lại trong thực đơn.' : 'Xem các món đang phục vụ trong thực đơn.'}
            </p>
          )}
        </section>

        <section className="home-atmosphere home-content-container" aria-labelledby="home-atmosphere-title">
          <figure className="home-atmosphere-photo">
            {restaurantPhoto ? (
              <DishImage dish={toLegacyMenuItem(restaurantPhoto)} />
            ) : (
              <>
                {/* Photo by Hong Nhung on Pexels, photo 36847521. */}
                <img
                  src="/images/restaurant/vietnamese-sharing-table.webp"
                  alt="Mâm món Việt dùng chung trên bàn gỗ"
                  width="1080"
                  height="720"
                  loading="lazy"
                  decoding="async"
                />
                <figcaption>Ảnh minh họa</figcaption>
              </>
            )}
          </figure>
          <div className="home-atmosphere-copy">
            <span className="home-kicker">Một góc Tiger</span>
            <h2 id="home-atmosphere-title">Một bàn ngon.<br />Một buổi sum vầy.</h2>
            <p>Món Việt đậm vị, thêm những câu chuyện rôm rả. Tiger hẹn bạn một bữa ăn thật gần gũi.</p>
          </div>
        </section>

        <section className="home-visit" aria-labelledby="home-visit-title">
          <div className="home-visit-inner home-content-container">
            <div className="home-visit-intro">
              <span className="home-kicker">Hẹn một bữa ngon</span>
              <h2 id="home-visit-title">Ghé Tiger nhé.</h2>
            </div>
            <div className="home-visit-details">
              {(hasAddress || hasConfirmedHours || site.phoneHref) && (
                <dl>
                  {hasAddress && (
                    <div>
                      <dt><img src="/images/google-maps.png" width="20" height="20" alt="" /><span className="sr-only">Địa chỉ</span></dt>
                      <dd>{site.addressFull}</dd>
                    </div>
                  )}
                  {(hasConfirmedHours || site.phoneHref) && (
                    <div>
                      <dt><Clock3 size={18} aria-hidden="true" /><span className="sr-only">Giờ mở cửa</span></dt>
                      <dd>{hasConfirmedHours ? site.hours : 'Gọi quán để xác nhận giờ mở cửa.'}</dd>
                    </div>
                  )}
                </dl>
              )}
              <div className="home-visit-actions">
                <Link className="home-visit-book" to="/reservation">
                  Đặt bàn <ArrowRight size={17} aria-hidden="true" />
                </Link>
                {site.mapsUrl ? (
                  <a className="home-visit-directions" href={site.mapsUrl} target="_blank" rel="noopener noreferrer">
                    Chỉ đường <img src="/images/google-maps.png" width="18" height="18" alt="" />
                  </a>
                ) : (
                  <Link className="home-visit-directions" to="/location" state={{ locationParent: "home" }}>
                    Thông tin quán <img src="/images/google-maps.png" width="18" height="18" alt="" />
                  </Link>
                )}
              </div>
              {(site.phoneHref || site.facebook) && (
                <div className="home-visit-contact">
                  {site.phoneHref && (
                    <a href={site.phoneHref}>
                      <Phone className="visit-phone" size={18} aria-hidden="true" /> Hotline {site.phoneDisplay}
                    </a>
                  )}
                  {site.facebook && (
                    <a href={site.facebook} target="_blank" rel="noopener noreferrer">
                      <FacebookMark className="visit-facebook" size={18} /> Facebook
                    </a>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
