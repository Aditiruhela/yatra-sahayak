import React, { useId } from 'react';

/**
 * Golden-bordered Peacock Feather (मोर पंख)
 * Devotional SVG illustration featuring radiant golden borders,
 * metallic gradient rachis, authentic teal-indigo eye layers, and shimmering barbs.
 */
export default function GoldenPeacockFeather({
  width = 180,
  height = 180,
  flip = false,
  className = '',
  style = {},
  opacity = 1
}) {
  const uniqueId = useId().replace(/:/g, '');
  const goldGradId = `gold-grad-${uniqueId}`;
  const goldBorderGradId = `gold-border-grad-${uniqueId}`;
  const tealGradId = `teal-grad-${uniqueId}`;
  const navyGradId = `navy-grad-${uniqueId}`;
  const violetGradId = `violet-grad-${uniqueId}`;
  const glowFilterId = `glow-${uniqueId}`;

  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 200 300"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      style={{
        transform: flip ? 'scaleX(-1)' : 'none',
        opacity,
        pointerEvents: 'none',
        userSelect: 'none',
        ...style
      }}
      aria-hidden="true"
    >
      <defs>
        {/* Shimmering Sacred Gold Gradient */}
        <linearGradient id={goldGradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fff6c4" />
          <stop offset="20%" stopColor="#fad46a" />
          <stop offset="45%" stopColor="#d4af37" />
          <stop offset="75%" stopColor="#b8860b" />
          <stop offset="100%" stopColor="#784f04" />
        </linearGradient>

        {/* High-Contrast Golden Border Gradient */}
        <linearGradient id={goldBorderGradId} x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#d4af37" />
          <stop offset="35%" stopColor="#fff8cf" />
          <stop offset="65%" stopColor="#e5b842" />
          <stop offset="100%" stopColor="#94620b" />
        </linearGradient>

        {/* Peacock Turquoise / Emerald Teal Gradient */}
        <linearGradient id={tealGradId} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="40%" stopColor="#0284c7" />
          <stop offset="100%" stopColor="#0f766e" />
        </linearGradient>

        {/* Lord Krishna Royal Navy / Shyam Gradient */}
        <linearGradient id={navyGradId} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#1e40af" />
          <stop offset="60%" stopColor="#1e3a8a" />
          <stop offset="100%" stopColor="#0b2347" />
        </linearGradient>

        {/* Sacred Divine Violet Core */}
        <linearGradient id={violetGradId} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#818cf8" />
          <stop offset="50%" stopColor="#4338ca" />
          <stop offset="100%" stopColor="#312e81" />
        </linearGradient>

        {/* Golden Radiance Drop Shadow */}
        <filter id={glowFilterId} x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="2" stdDeviation="3" floodColor="#d4af37" floodOpacity="0.5" />
        </filter>
      </defs>

      {/* Central Golden Spine / Rachis */}
      <path
        d="M 100 290 Q 97 175 100 38"
        stroke={`url(#${goldGradId})`}
        strokeWidth="3.2"
        strokeLinecap="round"
        filter={`url(#${glowFilterId})`}
      />

      {/* Lower Stem Golden Accent Wrap */}
      <path
        d="M 98 285 Q 100 230 100 180"
        stroke="#ffd54f"
        strokeWidth="1.2"
        strokeDasharray="4 4"
        opacity="0.8"
      />

      {/* Delicate Golden Radiating Barbs (Lower Plumage) */}
      <g stroke={`url(#${goldGradId})`} strokeLinecap="round">
        <path d="M 98 260 Q 65 240 42 222" strokeWidth="1.3" opacity="0.75" />
        <path d="M 102 260 Q 135 240 158 222" strokeWidth="1.3" opacity="0.75" />
        <path d="M 98 235 Q 56 210 34 186" strokeWidth="1.4" opacity="0.8" />
        <path d="M 102 235 Q 144 210 166 186" strokeWidth="1.4" opacity="0.8" />
        <path d="M 98 210 Q 48 180 28 152" strokeWidth="1.5" opacity="0.85" />
        <path d="M 102 210 Q 152 180 172 152" strokeWidth="1.5" opacity="0.85" />
        <path d="M 98 185 Q 44 152 24 120" strokeWidth="1.6" opacity="0.88" />
        <path d="M 102 185 Q 156 152 176 120" strokeWidth="1.6" opacity="0.88" />
        <path d="M 98 160 Q 42 126 22 92" strokeWidth="1.7" opacity="0.9" />
        <path d="M 102 160 Q 158 126 178 92" strokeWidth="1.7" opacity="0.9" />
      </g>

      {/* Emerald & Teal Whisps Interwoven with Gold */}
      <g stroke="#0d9488" strokeWidth="1" strokeLinecap="round" opacity="0.6">
        <path d="M 98 248 Q 50 220 28 198" />
        <path d="M 102 248 Q 150 220 172 198" />
        <path d="M 98 222 Q 44 190 22 162" />
        <path d="M 102 222 Q 156 190 178 162" />
        <path d="M 98 195 Q 38 160 18 128" />
        <path d="M 102 195 Q 162 160 182 128" />
      </g>

      {/* Golden Feather Crown / Top Fluff Filaments */}
      <g stroke={`url(#${goldGradId})`} strokeLinecap="round" filter={`url(#${glowFilterId})`}>
        <path d="M 100 40 Q 82 16 52 10" strokeWidth="2.2" />
        <path d="M 100 38 Q 94 12 76 4" strokeWidth="2.2" />
        <path d="M 100 36 Q 100 10 100 2" strokeWidth="2.4" />
        <path d="M 100 38 Q 106 12 124 4" strokeWidth="2.2" />
        <path d="M 100 40 Q 118 16 148 10" strokeWidth="2.2" />
        <path d="M 100 46 Q 66 26 34 22" strokeWidth="1.8" />
        <path d="M 100 46 Q 134 26 166 22" strokeWidth="1.8" />
      </g>

      {/* ── THE SACRED EYE OF THE PEACOCK FEATHER WITH GOLDEN BORDERS ── */}

      {/* 1. Outer Golden Contour & Golden Bordered Halo */}
      <path
        d="M 100 40 C 54 40, 36 76, 56 122 C 70 154, 98 180, 100 184 C 102 180, 130 154, 144 122 C 164 76, 146 40, 100 40 Z"
        fill="rgba(245, 180, 26, 0.18)"
        stroke={`url(#${goldBorderGradId})`}
        strokeWidth="3.2"
        filter={`url(#${glowFilterId})`}
      />

      {/* 2. Delicate Golden Filigree Ring */}
      <path
        d="M 100 48 C 64 48, 48 78, 66 116 C 78 142, 98 165, 100 168 C 102 165, 122 142, 134 116 C 152 78, 136 48, 100 48 Z"
        fill="none"
        stroke={`url(#${goldGradId})`}
        strokeWidth="1.6"
        strokeDasharray="4 2.5"
      />

      {/* 3. Peacock Turquoise-Teal Ring with Golden Border */}
      <ellipse
        cx="100"
        cy="98"
        rx="28"
        ry="34"
        fill={`url(#${tealGradId})`}
        stroke={`url(#${goldBorderGradId})`}
        strokeWidth="2.4"
        filter={`url(#${glowFilterId})`}
      />

      {/* 4. Deep Krishna Royal Navy Blue with Golden Border */}
      <ellipse
        cx="100"
        cy="104"
        rx="19"
        ry="23"
        fill={`url(#${navyGradId})`}
        stroke={`url(#${goldBorderGradId})`}
        strokeWidth="2"
      />

      {/* 5. Sacred Krishna Violet Eye Core with Golden Border */}
      <ellipse
        cx="100"
        cy="108"
        rx="12"
        ry="15"
        fill={`url(#${violetGradId})`}
        stroke={`url(#${goldGradId})`}
        strokeWidth="1.5"
      />

      {/* 6. Glowing Golden Spark Nucleus Reflection */}
      <ellipse
        cx="100"
        cy="103"
        rx="5.5"
        ry="4.5"
        fill="#fffbeb"
        stroke="#f59e0b"
        strokeWidth="1.2"
      />
    </svg>
  );
}
