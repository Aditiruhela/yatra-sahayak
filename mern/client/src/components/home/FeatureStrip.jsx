import React from 'react';
import { FEATURE_STRIP_ITEMS } from '../../data/homeData';
import { useLanguage } from '../../hooks/useLanguage';
import {
  CalendarCheckIcon,
  ShieldCheckIcon,
  QrCodeIcon,
  CrowdUsersIcon
} from '../common/Icons';

const FEATURE_ICON_MAP = {
  calendarCheck: CalendarCheckIcon,
  shieldCheck: ShieldCheckIcon,
  qrCode: QrCodeIcon,
  crowdUsers: CrowdUsersIcon
};

export default function FeatureStrip({ onNavigate, onScrollToSection }) {
  const { copy } = useLanguage();

  const handleItemClick = (item) => {
    if (item.targetSectionId && onScrollToSection) {
      onScrollToSection(item.targetSectionId);
    } else if (item.route && onNavigate) {
      onNavigate(item.route);
    }
  };

  return (
    <section className="feature-strip" aria-label="Portal highlights">
      <div className="container">
        <div className="feature-strip-grid">
          {FEATURE_STRIP_ITEMS.map(item => {
            const IconComponent = FEATURE_ICON_MAP[item.icon] || CalendarCheckIcon;
            const itemCopy = copy.features[item.id] || { title: item.id, subtitle: '' };

            return (
              <button
                key={item.id}
                type="button"
                className="feature-item"
                onClick={() => handleItemClick(item)}
              >
                <span className="feature-icon-wrap">
                  <IconComponent size={26} />
                </span>
                <span>
                  <span className="feature-title" style={{ display: 'block' }}>
                    {itemCopy.title}
                  </span>
                  <span className="feature-subtitle" style={{ display: 'block' }}>
                    {itemCopy.subtitle}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
