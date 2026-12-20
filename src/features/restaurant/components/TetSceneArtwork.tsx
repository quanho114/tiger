import type { FC } from 'react';

interface Lantern3DProps {
  className: string;
  x: number;
  y: number;
  cordLength: number;
  width: number;
}

/**
 * Genuine 3D-rendered Hội An silk lantern hanging on a slender golden cord.
 * Outer <g> places the anchor point; inner <g className="tet-svg-lantern ...">
 * swings around (0, 0) via CSS animation without overriding the SVG translation.
 */
const Lantern3D: FC<Lantern3DProps> = ({ className, x, y, cordLength, width }) => {
  // Original lantern.webp ratio is 160 x 291 (~1 : 1.819)
  const height = Math.round(width * 1.819);

  return (
    <g transform={`translate(${x} ${y})`}>
      <g className={`tet-svg-lantern ${className}`}>
        {/* Warm radial lantern candle glow */}
        <ellipse
          cx="0"
          cy={cordLength + height * 0.34}
          rx={width * 0.85}
          ry={width * 0.82}
          fill="url(#tet-lantern-aura)"
        />
        {/* Golden hanging cord */}
        <line
          x1="0"
          y1="0"
          x2="0"
          y2={cordLength + 6}
          stroke="url(#tet-gold-grad)"
          strokeWidth="2.2"
        />
        {/* 3D sculpted silk lantern + golden tassel */}
        <image
          href="/images/hero/tet-layers/lantern.webp"
          x={-width / 2}
          y={cordLength}
          width={width}
          height={height}
          preserveAspectRatio="xMidYMid meet"
        />
      </g>
    </g>
  );
};

interface StarGlintProps {
  cx: number;
  cy: number;
  size: number;
  className: string;
}

const StarGlint: FC<StarGlintProps> = ({ cx, cy, size, className }) => (
  <g transform={`translate(${cx} ${cy})`}>
    <g className={`tet-year-glint ${className}`}>
      <circle cx="0" cy="0" r={size * 0.42} fill="url(#tet-glint-glow)" />
      <path
        d={`M0 ${-size} Q0 0 ${size} 0 Q0 0 0 ${size} Q0 0 ${-size} 0 Q0 0 0 ${-size} Z`}
        fill="#fffdf2"
      />
    </g>
  </g>
);

export const TetSceneArtwork: FC = () => (
  <svg
    className="tet-scene-svg"
    viewBox="0 0 600 800"
    preserveAspectRatio="xMidYMid slice"
    role="img"
    aria-label="Linh vật cừu con 3D mặc áo dài đỏ cầm lì xì đón Tết Đinh Mùi 2027 cùng pháo hoa, đèn lồng Hội An, hoa đào và hoa mai"
  >
    <defs>
      {/* Subtle warm radial glow behind the 3D mascot */}
      <radialGradient id="tet-mascot-halo" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor="#ffdfa0" stopOpacity="0.44" />
        <stop offset="44%" stopColor="#ff884d" stopOpacity="0.18" />
        <stop offset="100%" stopColor="#7a1220" stopOpacity="0" />
      </radialGradient>

      {/* Soft ambient warmth behind 3D sculpted 2027 */}
      <radialGradient id="tet-year-aura" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor="#ffd97a" stopOpacity="0.3" />
        <stop offset="58%" stopColor="#d94a38" stopOpacity="0.08" />
        <stop offset="100%" stopColor="#591019" stopOpacity="0" />
      </radialGradient>

      {/* Lustrous 24K molten gold for lantern cords */}
      <linearGradient id="tet-gold-grad" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stopColor="#fff8d6" />
        <stop offset="32%" stopColor="#ffd966" />
        <stop offset="72%" stopColor="#e69e1d" />
        <stop offset="100%" stopColor="#b0690d" />
      </linearGradient>

      {/* Tapered hairline gold rules for XUÂN ĐINH MÙI */}
      <linearGradient id="tet-rule-left" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stopColor="#ffe394" stopOpacity="0" />
        <stop offset="100%" stopColor="#ffe394" stopOpacity="0.88" />
      </linearGradient>
      <linearGradient id="tet-rule-right" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stopColor="#ffe394" stopOpacity="0.88" />
        <stop offset="100%" stopColor="#ffe394" stopOpacity="0" />
      </linearGradient>

      {/* Fine diamond starlight glint */}
      <radialGradient id="tet-glint-glow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
        <stop offset="45%" stopColor="#ffe38a" stopOpacity="0.45" />
        <stop offset="100%" stopColor="#ffe38a" stopOpacity="0" />
      </radialGradient>

      {/* Warm glow behind each 3D lantern */}
      <radialGradient id="tet-lantern-aura" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor="#ffca5c" stopOpacity="0.52" />
        <stop offset="52%" stopColor="#ff6b35" stopOpacity="0.16" />
        <stop offset="100%" stopColor="#ff6b35" stopOpacity="0" />
      </radialGradient>

      {/* Soft cinematic drop shadow for 3D mascot */}
      <filter id="tet-soft-shadow" x="-18%" y="-18%" width="136%" height="136%">
        <feDropShadow dx="0" dy="10" stdDeviation="11" floodColor="#2b0308" floodOpacity="0.52" />
      </filter>

      {/* Rich luxury drop shadow beneath 3D engraved gold 2027 */}
      <filter id="tet-year-shadow" x="-18%" y="-24%" width="136%" height="156%">
        <feDropShadow dx="0" dy="8" stdDeviation="9" floodColor="#220206" floodOpacity="0.64" />
      </filter>
    </defs>

    {/* Ambient warm stage aura + refined festival rings behind mascot */}
    <g className="tet-layer-rings">
      <circle cx="300" cy="485" r="235" fill="url(#tet-mascot-halo)" />
      <circle
        cx="300"
        cy="485"
        r="196"
        fill="none"
        stroke="#ffd878"
        strokeOpacity="0.22"
        strokeWidth="1"
        strokeDasharray="5 8"
      />
      <circle
        cx="300"
        cy="485"
        r="166"
        fill="none"
        stroke="#ffd878"
        strokeOpacity="0.18"
        strokeWidth="1.2"
      />
    </g>

    {/* Genuine 3D filigree-engraved 24K gold 2027 sculpture */}
    <g className="tet-layer-year">
      <ellipse cx="300" cy="176" rx="196" ry="76" fill="url(#tet-year-aura)" />

      <g filter="url(#tet-year-shadow)">
        <image
          href="/images/hero/tet-layers/year-2027.webp"
          x="130"
          y="108"
          width="340"
          height="124"
          preserveAspectRatio="xMidYMid meet"
        />
      </g>

      {/* Subtle twinkling starlight glints aligned with the sculpted gold highlights */}
      <StarGlint cx={202} cy={124} size={9.5} className="tet-year-glint--1" />
      <StarGlint cx={455} cy={118} size={11} className="tet-year-glint--2" />

      {/* Refined fine-dining editorial sub-badge */}
      <g transform="translate(300 252)">
        <rect x="-152" y="-0.5" width="48" height="1" fill="url(#tet-rule-left)" />
        <path d="M-98 0 L-94 -2.8 L-90 0 L-94 2.8 Z" fill="#ffe499" opacity="0.92" />
        <text x="0" y="4" textAnchor="middle" className="tet-svg-subyear">
          XUÂN ĐINH MÙI
        </text>
        <path d="M90 0 L94 -2.8 L98 0 L94 2.8 Z" fill="#ffe499" opacity="0.92" />
        <rect x="104" y="-0.5" width="48" height="1" fill="url(#tet-rule-right)" />
      </g>
    </g>

    {/* Swinging 3D Hội An silk lanterns with pendulum physics */}
    <g className="tet-layer-lanterns">
      <Lantern3D className="tet-svg-lantern--left" x={70} y={-8} cordLength={186} width={86} />
      <Lantern3D className="tet-svg-lantern--right" x={530} y={-8} cordLength={186} width={86} />
    </g>

    {/* Hero 3D Baby Sheep Mascot (Áo Dài đỏ + bao lì xì + mây đỏ viền vàng) */}
    <g className="tet-layer-mascot">
      <g className="tet-mascot-float" filter="url(#tet-soft-shadow)">
        <image
          href="/images/hero/tet-layers/mascot.webp"
          x="104"
          y="272"
          width="392"
          height="458"
          preserveAspectRatio="xMidYMid meet"
        />
      </g>
    </g>

    {/* Lush 3D Hoa Đào (left) & Hoa Mai (right) branches swaying gently in the spring breeze */}
    <g className="tet-layer-branches">
      {/* Top-left 3D Hoa Đào */}
      <g className="tet-branch-sway tet-branch-sway--tl">
        <image
          href="/images/hero/tet-layers/dao-top.webp"
          x="-22"
          y="22"
          width="192"
          height="154"
          preserveAspectRatio="xMidYMid meet"
        />
      </g>

      {/* Top-right 3D Hoa Mai */}
      <g className="tet-branch-sway tet-branch-sway--tr">
        <image
          href="/images/hero/tet-layers/mai-top.webp"
          x="442"
          y="18"
          width="174"
          height="180"
          preserveAspectRatio="xMidYMid meet"
        />
      </g>

      {/* Bottom-left 3D Hoa Đào */}
      <g className="tet-branch-sway tet-branch-sway--bl">
        <image
          href="/images/hero/tet-layers/dao-bottom.webp"
          x="-18"
          y="580"
          width="194"
          height="178"
          preserveAspectRatio="xMidYMid meet"
        />
      </g>

      {/* Bottom-right 3D Hoa Mai */}
      <g className="tet-branch-sway tet-branch-sway--br">
        <image
          href="/images/hero/tet-layers/mai-bottom.webp"
          x="420"
          y="574"
          width="196"
          height="194"
          preserveAspectRatio="xMidYMid meet"
        />
      </g>
    </g>
  </svg>
);
