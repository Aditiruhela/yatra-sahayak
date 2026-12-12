import React, { useState } from 'react';
import { HELP_FAQS, TEMPLE_HELPDESK } from '../data/helpData';
import { useLanguage } from '../hooks/useLanguage';
import PageContainer from '../components/layout/PageContainer';
import AssistantPage from './AssistantPage';

export default function HelpPage({ authUser, onNavigate }) {
  const { copy } = useLanguage();
  const [openFaqId, setOpenFaqId] = useState(HELP_FAQS[0]?.id || null);

  return (
    <PageContainer
      title={copy.help.pageTitle}
      intro={copy.help.pageIntro}
      width="wide"
    >
      <div className="grid-two" style={{ alignItems: 'start' }}>
        <div>
          <section className="panel" style={{ marginBottom: '20px' }}>
            <h2 style={{ margin: '0 0 10px', fontSize: '1.18rem' }}>{copy.help?.helpdeskTitle || 'Temple Helpdesk'}</h2>
            <p style={{ margin: '0 0 6px', fontSize: '0.9rem', color: 'var(--ink-soft)' }}>
              <strong>{copy.help?.locationLabel || 'Location:'}</strong> {copy.help?.locationVal || TEMPLE_HELPDESK.location}
            </p>
            <p style={{ margin: '0 0 6px', fontSize: '0.9rem', color: 'var(--ink-soft)' }}>
              <strong>{copy.help?.gatesLabel || 'Entry Gates:'}</strong> {copy.help?.gatesVal || TEMPLE_HELPDESK.gates}
            </p>
            <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--ink-soft)' }}>
              <strong>{copy.help?.hoursLabel || 'Hours:'}</strong> {copy.help?.hoursVal || TEMPLE_HELPDESK.hours}
            </p>
          </section>

          <section className="panel">
            <h2 style={{ margin: '0 0 8px', fontSize: '1.18rem' }}>{copy.help.faqsHeading}</h2>
            {HELP_FAQS.map(faq => {
              const isOpen = openFaqId === faq.id;
              return (
                <div key={faq.id} className="faq-item">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                    style={{
                      width: '100%',
                      background: 'transparent',
                      border: 'none',
                      padding: 0,
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      textAlign: 'left',
                      cursor: 'pointer',
                      fontWeight: 600,
                      fontSize: '0.94rem',
                      color: 'var(--navy-900)'
                    }}
                  >
                    <span>{faq.question}</span>
                    <span style={{ marginLeft: '10px', color: 'var(--marigold)' }}>
                      {isOpen ? '−' : '+'}
                    </span>
                  </button>
                  {isOpen && (
                    <p style={{ margin: '8px 0 0', fontSize: '0.88rem', color: 'var(--ink-soft)', lineHeight: 1.55 }}>
                      {faq.answer}
                    </p>
                  )}
                </div>
              );
            })}
          </section>
        </div>

        <section className="panel" style={{ padding: '18px 20px' }}>
          <AssistantPage authUser={authUser} onNavigate={onNavigate} embedded />
        </section>
      </div>
    </PageContainer>
  );
}
