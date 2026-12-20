import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { HomePage } from '@/features/restaurant/HomePage';
import { Footer } from '@/app/layout/Footer';
import { useCatalog } from '@/features/catalog';
import type { MenuItem, RestaurantSettings } from '@/features/catalog/types';

vi.mock('@/features/catalog', () => ({ useCatalog: vi.fn() }));
vi.mock('@/features/restaurant/components/HeroSection', () => ({ HeroSection: () => <section aria-label="Màn đầu đã duyệt" /> }));

function dish(id: string, pricing: Partial<MenuItem> = {}): MenuItem {
  return {
    id, name: `Món ${id}`, slug: id, category_id: 'food', description: '',
    price_vnd: 120000, image_path: '', image_url: '', available: true,
    is_available: true, allow_dine_in: true, allow_delivery: true,
    featured_rank: null, is_featured: true, tags: [], serving_size: '',
    pairing_note: '', delivery_eta: '', spice_level: 0, is_signature: false,
    is_bestseller: false, is_new: false, ...pricing,
  };
}

function catalog(items: MenuItem[] = [], settings: RestaurantSettings | null = null) {
  vi.mocked(useCatalog).mockReturnValue({
    items, featuredItems: items, settings, isLoadingMenu: false,
    isLoadingSettings: false, isLoading: false, menuError: null,
  } as ReturnType<typeof useCatalog>);
}

function renderHome() {
  return render(<MemoryRouter><HomePage /></MemoryRouter>);
}

describe('Homepage refresh', () => {
  it('shows the Tết illustration and links to the menu and booking', () => {
    catalog();
    renderHome();
    const banner = within(screen.getByRole('region', { name: 'Tết sum vầy ở Tiger 345' }));
    const tray = banner.getByRole('img', { name: /Tranh mâm ngũ quả Tết/ });
    expect(tray).toHaveAttribute('src', '/images/hero/tet-fruit-tray.webp');
    expect(tray).toHaveAttribute('fetchpriority', 'high');
    expect(banner.getByText('Mừng xuân 2027')).toBeInTheDocument();
    expect(banner.getByRole('link', { name: 'Xem thực đơn' })).toHaveAttribute('href', '/menu');
    expect(banner.getByRole('link', { name: 'Đặt bàn đón Tết' })).toHaveAttribute('href', '/reservation');
  });

  it('shows catalog prices without turning range, market, or unknown prices into fixed amounts', () => {
    catalog([
      dish('range', { pricing_mode: 'range', price_min: 280000, price_max: 300000 }),
      dish('market', { pricing_mode: 'market', price_vnd: 0 }),
      dish('unknown', { pricing_mode: 'unknown', price_vnd: 0 }),
    ]);
    renderHome();
    const highlights = screen.getByRole('region', { name: 'Món ngon đặc trưng' });
    expect(within(highlights).getByText('280.000 – 300.000 đ')).toBeInTheDocument();
    expect(within(highlights).getByText('Theo thời giá')).toBeInTheDocument();
    expect(within(highlights).getByText('Liên hệ')).toBeInTheDocument();
  });

  it('shows three available dishes, prioritizing ranked signatures over other featured dishes', () => {
    catalog([
      dish('featured'),
      dish('lower', { is_signature: true, featured_rank: 4 }),
      dish('top', { is_signature: true, featured_rank: 1 }),
      dish('sold-out', { is_signature: true, featured_rank: 2, available: false }),
      dish('middle', { is_signature: true, featured_rank: 3 }),
    ]);
    renderHome();
    const rail = within(screen.getByRole('list', { name: 'Món ngon nổi bật' }));
    expect(rail.getAllByRole('heading').map(heading => heading.textContent)).toEqual([
      'Món top', 'Món middle', 'Món lower',
    ]);
    expect(rail.getAllByText('120.000 đ')).toHaveLength(3);
  });

  it('uses an available restaurant photo below the rail when one is supplied', () => {
    catalog([
      dish('first'), dish('second'), dish('third'),
      dish('sold-out', { available: false, image_source: 'restaurant', image_path: '/sold-out.webp' }),
      dish('illustration', { image_source: 'illustration', image_path: '/illustration.webp' }),
      dish('real', { image_source: 'restaurant', image_path: '/restaurant.webp' }),
    ]);
    renderHome();
    expect(screen.getByRole('img', { name: 'Món real' })).toHaveAttribute('src', '/restaurant.webp');
    expect(screen.queryByText('Ảnh minh họa')).not.toBeInTheDocument();
  });

  it('keeps the disclosure on the fallback image when no restaurant photo is available', () => {
    catalog();
    renderHome();
    const photo = screen.getByRole('img', { name: /Mâm món Việt/ });
    expect(photo.closest('figure')).toHaveTextContent('Ảnh minh họa');
  });

  it('uses current restaurant settings for visit information and contact links', () => {
    catalog([], {
      name: 'Tiger 345', address: 'Địa chỉ kiểm thử', maps_url: 'https://example.test/map',
      phone: '0902000100', facebook: 'https://facebook.com/tiger345',
      business_hours: Array.from({ length: 7 }, (_, weekday) => ({
        id: `${weekday}`, weekday, service_type: 'restaurant', open_time: '10:00:00', close_time: '21:30:00',
      })),
    } as RestaurantSettings);
    renderHome();
    expect(screen.getByText('Địa chỉ kiểm thử')).toBeInTheDocument();
    expect(screen.getByText('10:00 – 21:30')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Chỉ đường/ })).toHaveAttribute('href', 'https://example.test/map');
    const visit = within(screen.getByRole('region', { name: 'Ghé Tiger nhé.' }));
    expect(visit.getByRole('link', { name: 'Đặt bàn' })).toHaveAttribute('href', '/reservation');
    expect(visit.getByRole('link', { name: 'Hotline 090 200 0100' })).toHaveAttribute('href', 'tel:0902000100');
    expect(visit.getByRole('link', { name: 'Facebook' })).toHaveAttribute('href', 'https://facebook.com/tiger345');
  });

  it('links to the location page when visit information is unavailable', () => {
    catalog();
    renderHome();
    expect(screen.getByText('Xem các món đang phục vụ trong thực đơn.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Thông tin quán' })).toHaveAttribute('href', '/location');
    expect(screen.queryByText('Chưa cập nhật')).not.toBeInTheDocument();
  });

  it('asks guests to call when all days are configured with an all-day slot', () => {
    catalog([], {
      name: 'Tiger 345', phone: '0902000100',
      business_hours: Array.from({ length: 7 }, (_, weekday) => ({
        id: `${weekday}`, weekday, service_type: 'restaurant', open_time: '00:00:00', close_time: '23:59:59',
      })),
    } as RestaurantSettings);
    renderHome();
    expect(screen.getByText('Gọi quán để xác nhận giờ mở cửa.')).toBeInTheDocument();
    expect(screen.queryByText('00:00 – 23:59')).not.toBeInTheDocument();
  });

  it('renders a compact footer without repeating the full navigation and brand story', () => {
    catalog();
    render(<MemoryRouter><Footer compact /></MemoryRouter>);
    expect(screen.getByRole('contentinfo')).toBeInTheDocument();
    expect(screen.queryByText('Khám Phá')).not.toBeInTheDocument();
    expect(screen.queryByText(/Gìn giữ hương vị Việt/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Lên đầu trang/ })).toBeInTheDocument();
    const author = screen.getByRole('link', { name: /Tác giả website.*Minh Quân.*0344123089.*Zalo/ });
    expect(author).toHaveAttribute('href', 'https://zalo.me/0344123089');
    expect(within(author).getByText('Tác giả website')).not.toHaveClass('sr-only');
  });
});
