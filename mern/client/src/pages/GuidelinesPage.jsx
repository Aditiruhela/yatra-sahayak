import React from 'react';
import { ROUTES } from '../constants/appConfig';
import { DARSHAN_GUIDELINES, DAILY_AARTI_SCHEDULE } from '../data/guidelinesData';
import { useLanguage } from '../hooks/useLanguage';
import PageContainer from '../components/layout/PageContainer';
import Button from '../components/common/Button';

export default function GuidelinesPage({ onNavigate }) {
  const { copy } = useLanguage();

  const guidelinesRules = copy.guidelines?.rules || DARSHAN_GUIDELINES;
  const aartiList = copy.guidelines?.aartiList || DAILY_AARTI_SCHEDULE;
  const aartiHeading = copy.guidelines?.aartiHeading || 'Daily Temple Aarti Schedule';

  return (
    <PageContainer
      title={copy.guidelines.pageTitle}
      intro={copy.guidelines.pageIntro}
      width="wide"
    >
      <div className="guidelines-grid" style={{ marginBottom: '28px' }}>
        {guidelinesRules.map(rule => (
          <article key={rule.id} className="panel">
            <div className="eyebrow-label">{rule.category}</div>
            <h2 style={{ margin: '0 0 8px', fontSize: '1.08rem' }}>{rule.title}</h2>
            <p style={{ margin: 0, color: 'var(--ink-soft)', fontSize: '0.9rem', lineHeight: 1.55 }}>
              {rule.description}
            </p>
          </article>
        ))}
      </div>

      <section className="panel" style={{ marginBottom: '24px' }}>
        <h2 style={{ margin: '0 0 14px', fontSize: '1.2rem' }}>{aartiHeading}</h2>
        <div className="aarti-grid">
          {aartiList.map(aarti => (
            <div key={aarti.name} className="aarti-card">
              <div style={{ fontSize: '0.76rem', color: 'var(--ink-muted)', fontWeight: 600 }}>
                {aarti.session}
              </div>
              <div style={{ fontWeight: 700, color: 'var(--navy-900)', margin: '2px 0' }}>
                {aarti.name}
              </div>
              <div style={{ fontSize: '0.9rem', color: 'var(--marigold)', fontWeight: 600 }}>
                {aarti.time}
              </div>
            </div>
          ))}
        </div>
      </section>

      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <Button variant="gold" onClick={() => onNavigate(ROUTES.BOOK)}>
          {copy.guidelines.bookNow} →
        </Button>
      </div>
    </PageContainer>
  );
}
