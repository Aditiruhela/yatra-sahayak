import React from 'react';
import { useLanguage } from '../../hooks/useLanguage';

export default function Footer() {
  const { copy } = useLanguage();

  return (
    <footer className="site-footer">
      <p className="site-footer-title">{copy.footer.templeLine}</p>
      <p className="site-footer-meta">{copy.footer.timingsLine}</p>
      <p className="site-footer-meta" style={{ fontSize: '0.78rem', opacity: 0.85 }}>
        {copy.footer.copyright}
      </p>
    </footer>
  );
}
