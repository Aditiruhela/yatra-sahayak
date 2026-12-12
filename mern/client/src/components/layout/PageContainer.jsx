import React from 'react';

const WIDTH_CLASS_MAP = {
  narrow: 'page',
  medium: 'page medium',
  wide: 'page wide'
};

export default function PageContainer({
  title,
  intro,
  width = 'narrow',
  headerRight = null,
  children
}) {
  const containerClass = WIDTH_CLASS_MAP[width] || WIDTH_CLASS_MAP.narrow;

  return (
    <div className={containerClass}>
      {(title || headerRight) && (
        <div className={headerRight ? 'page-head' : undefined}>
          <div>
            {title && <h1>{title}</h1>}
            {intro && <p className="page-intro">{intro}</p>}
          </div>
          {headerRight}
        </div>
      )}
      {children}
    </div>
  );
}
