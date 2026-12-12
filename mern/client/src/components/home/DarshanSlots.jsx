import React from 'react';
import { DARSHAN_OVERVIEW_CARDS } from '../../data/homeData';
import { useLanguage } from '../../hooks/useLanguage';
import SectionHeading from '../common/SectionHeading';
import DarshanSlotCard from './DarshanSlotCard';

export default function DarshanSlots({ onNavigate, onScrollToSection }) {
  const { copy } = useLanguage();

  const handleCardAction = (card) => {
    if (card.scrollTargetId && onScrollToSection) {
      onScrollToSection(card.scrollTargetId);
      return;
    }
    if (card.actionRoute && onNavigate) {
      onNavigate(card.actionRoute);
    }
  };

  return (
    <section className="darshan-overview-section" id="darshan-slots-section">
      <div className="container">
        <SectionHeading title={copy.slotsSection.heading} />

        <div className="darshan-cards-grid">
          {DARSHAN_OVERVIEW_CARDS.map(card => {
            const cardLocale = copy.slotsSection[card.localeKey] || {};
            return (
              <DarshanSlotCard
                key={card.id}
                title={cardLocale.title}
                subtitle={card.id === 'festival' ? cardLocale.time : cardLocale.subtitle}
                timeText={card.id === 'festival' ? cardLocale.subtitle : cardLocale.time}
                icon={card.icon}
                tone={card.tone}
                featured={card.featured}
                onClick={() => handleCardAction(card)}
              />
            );
          })}
        </div>
      </div>
    </section>
  );
}
