import type { FC, RefObject } from 'react';

interface BookingHeroProps {
  /** Two short lines, so the lettering stays large beside the tiger. */
  lines: [string, string];
  evening: boolean;
  size?: 'default' | 'compact' | 'poster';
  titleRef?: RefObject<HTMLHeadingElement | null>;
}

/** Illustrated title: the tiger waits at the table, in daylight for lunch and at night for dinner. */
export const BookingHero: FC<BookingHeroProps> = ({ lines, evening, size = 'default', titleRef }) => (
  <div className="booking-hero" data-period={evening ? 'evening' : 'noon'} data-size={size}>
    <span className="booking-hero-orb" aria-hidden="true" />
    <svg className="booking-hero-tiger" viewBox="0 0 240 200" aria-hidden="true">
      <path d="M50 200c-4-34 6-52 24-64h92c18 12 28 30 24 64z" fill="var(--fg)" />
      <g fill="var(--fg)"><circle cx="50" cy="42" r="28" /><circle cx="190" cy="42" r="28" /></g>
      <g fill="var(--pop)"><circle cx="46" cy="38" r="13" /><circle cx="194" cy="38" r="13" /></g>
      <path d="M120 20c58 0 94 28 94 70 0 44-38 66-94 66s-94-22-94-66c0-42 36-70 94-70z" fill="var(--fg)" stroke="var(--bg)" strokeWidth="5" />
      <g fill="var(--bg)">
        <path d="M112 21c0 15 2 27 8 36 6-9 8-21 8-36zM84 25c4 12 10 20 19 25 0-10-2-19-6-28zM156 25c-4 12-10 20-19 25 0-10 2-19 6-28z" />
        <path d="M28 80c12-1 22 2 29 9-9 4-20 5-31 3zM30 107c11-4 21-3 29 2-7 6-15 9-25 9zM212 80c-12-1-22 2-29 9 9 4 20 5 31 3zM210 107c-11-4-21-3-29 2 7 6 15 9 25 9z" />
      </g>
      <g className="booking-hero-eyes">
        <g fill="var(--bg)"><ellipse cx="86" cy="92" rx="9" ry="11" /><ellipse cx="154" cy="92" rx="9" ry="11" /></g>
        <g fill="var(--fg)"><circle cx="89.5" cy="87.5" r="3" /><circle cx="157.5" cy="87.5" r="3" /></g>
      </g>
      <path d="M109 99h22c5 0 6 4 2 7l-10 9c-2 2-4 2-6 0l-10-9c-4-3-3-7 2-7zM106 125c2 14 26 14 28 0z" fill="var(--pop)" />
      <path d="M120 116v6M120 122c-3 10-21 11-26 0M120 122c3 10 21 11 26 0" fill="none" stroke="var(--bg)" strokeWidth="5" strokeLinecap="round" />
    </svg>
    <h1 ref={titleRef} tabIndex={-1}><span>{lines[0]}</span>{' '}<span>{lines[1]}</span></h1>
    <svg className="booking-hero-table" viewBox="0 0 425 42" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 20C24 4 46 4 70 18s46 14 70 2c22-11 44-18 74-15 40 4 120-3 211 5v33H0z" />
    </svg>
    <svg className="booking-hero-paws" viewBox="0 0 240 52" aria-hidden="true">
      <path d="M190 38l22-66M200 40l30-62" stroke="var(--pop)" strokeWidth="6" strokeLinecap="round" />
      <g fill="var(--fg)" stroke="var(--bg)" strokeWidth="4"><rect x="34" y="8" width="54" height="38" rx="19" /><rect x="154" y="8" width="54" height="38" rx="19" /></g>
      <path d="M53 45v-13M69 45v-13M173 45v-13M189 45v-13" stroke="var(--bg)" strokeWidth="4" strokeLinecap="round" />
    </svg>
  </div>
);
