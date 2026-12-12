import React from 'react';
import GoldenPeacockFeather from '../common/GoldenPeacockFeather';

/**
 * DevotionalBackground
 * Global devotional backdrop rendered across ALL pages.
 * Displays sacred Hindi calligraphy "राधे राधे" in radiant golden color
 * alongside golden-bordered peacock feathers (मोर पंख) and temple skyline motifs.
 */
export default function DevotionalBackground() {
  return (
    <div className="devotional-global-bg" aria-hidden="true">
      {/* Sacred Golden Ambient Glows */}
      <div className="devotional-ambient-glow glow-top-left" />
      <div className="devotional-ambient-glow glow-top-right" />
      <div className="devotional-ambient-glow glow-bottom-left" />
      <div className="devotional-ambient-glow glow-bottom-right" />
      <div className="devotional-ambient-glow glow-center" />

      {/* ── TOP-LEFT CORNER: Golden "राधे राधे" + Golden Bordered Peacock Feather ── */}
      <div className="devotional-corner corner-top-left">
        <GoldenPeacockFeather
          width={135}
          height={175}
          flip={false}
          className="feather-motif feather-tl"
        />
        <div className="golden-radhe-cluster cluster-tl">
          <span className="golden-radhe-calligraphy calligraphy-corner">॥ श्री राधे राधे ॥</span>
          <span className="golden-subtext">श्री कृष्ण शरणं मम</span>
        </div>
      </div>

      {/* ── TOP-RIGHT CORNER: Golden "राधे राधे" + Golden Bordered Peacock Feather ── */}
      <div className="devotional-corner corner-top-right">
        <GoldenPeacockFeather
          width={135}
          height={175}
          flip={true}
          className="feather-motif feather-tr"
        />
        <div className="golden-radhe-cluster cluster-tr">
          <span className="golden-radhe-calligraphy calligraphy-corner">॥ श्री राधे राधे ॥</span>
          <span className="golden-subtext">जय श्री राधे कृष्णा</span>
        </div>
      </div>

      {/* ── DESKTOP LEFT MARGIN STREAM: Golden "राधे राधे" & Devotional Motifs ── */}
      <div className="devotional-side-stream stream-left">
        <div className="stream-item">
          <span className="golden-radhe-calligraphy calligraphy-stream">राधे राधे</span>
          <span className="stream-divider">✦</span>
        </div>
        <div className="stream-item">
          <GoldenPeacockFeather width={110} height={140} flip={false} className="stream-feather" />
        </div>
        <div className="stream-item">
          <span className="golden-radhe-calligraphy calligraphy-stream">॥ श्री राधे ॥</span>
          <span className="stream-divider">✦</span>
        </div>
        <div className="stream-item">
          <span className="golden-radhe-calligraphy calligraphy-stream">राधे राधे</span>
        </div>
      </div>

      {/* ── DESKTOP RIGHT MARGIN STREAM: Golden "राधे राधे" & Devotional Motifs ── */}
      <div className="devotional-side-stream stream-right">
        <div className="stream-item">
          <span className="golden-radhe-calligraphy calligraphy-stream">राधे राधे</span>
          <span className="stream-divider">✦</span>
        </div>
        <div className="stream-item">
          <GoldenPeacockFeather width={110} height={140} flip={true} className="stream-feather" />
        </div>
        <div className="stream-item">
          <span className="golden-radhe-calligraphy calligraphy-stream">॥ श्री राधे ॥</span>
          <span className="stream-divider">✦</span>
        </div>
        <div className="stream-item">
          <span className="golden-radhe-calligraphy calligraphy-stream">राधे राधे</span>
        </div>
      </div>

      {/* ── AMBIENT LARGE CENTRAL WATERMARK ── */}
      <div className="devotional-watermark-center">
        <span className="golden-radhe-calligraphy calligraphy-ambient">राधे राधे</span>
      </div>

      {/* ── BOTTOM-LEFT CORNER: Golden "राधे राधे" + Golden Bordered Peacock Feather ── */}
      <div className="devotional-corner corner-bottom-left">
        <GoldenPeacockFeather
          width={125}
          height={160}
          flip={false}
          className="feather-motif feather-bl"
        />
        <div className="golden-radhe-cluster cluster-bl">
          <span className="golden-radhe-calligraphy calligraphy-corner">॥ राधे राधे ॥</span>
        </div>
      </div>

      {/* ── BOTTOM-RIGHT CORNER: Golden "राधे राधे" + Golden Bordered Peacock Feather ── */}
      <div className="devotional-corner corner-bottom-right">
        <GoldenPeacockFeather
          width={125}
          height={160}
          flip={true}
          className="feather-motif feather-br"
        />
        <div className="golden-radhe-cluster cluster-br">
          <span className="golden-radhe-calligraphy calligraphy-corner">॥ राधे राधे ॥</span>
        </div>
      </div>

      {/* ── BOTTOM SACRED TEMPLE SKYLINE SILHOUETTE IN WARM GOLDEN ACCENTS ── */}
      <div className="devotional-skyline-wrap">
        <svg
          width="100%"
          height="80"
          viewBox="0 0 1200 80"
          preserveAspectRatio="none"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <linearGradient id="skylineGoldGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#d4af37" stopOpacity="0.08" />
              <stop offset="25%" stopColor="#f5c542" stopOpacity="0.14" />
              <stop offset="50%" stopColor="#d4af37" stopOpacity="0.18" />
              <stop offset="75%" stopColor="#f5c542" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#d4af37" stopOpacity="0.08" />
            </linearGradient>
          </defs>
          <path
            d="M0,80 L0,70 L35,70 L45,55 L55,38 L60,22 L65,38 L75,55 L85,70 L145,70 L155,50 L165,20 L170,8 L175,20 L185,50 L195,70 L275,70 L295,44 L310,16 L315,6 L320,16 L335,44 L355,70 L470,70 L490,50 L510,28 L520,12 L525,3 L530,12 L540,28 L560,50 L580,70 L690,70 L710,48 L725,22 L730,10 L735,22 L750,48 L770,70 L870,70 L890,44 L905,18 L910,7 L915,18 L930,44 L950,70 L1040,70 L1060,52 L1075,28 L1080,14 L1085,28 L1100,52 L1120,70 L1200,70 L1200,80 Z"
            fill="url(#skylineGoldGrad)"
          />
        </svg>
      </div>
    </div>
  );
}
