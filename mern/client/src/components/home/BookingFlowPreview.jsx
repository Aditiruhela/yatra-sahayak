import React from 'react';
import { ROUTES } from '../../constants/appConfig';
import { useLanguage } from '../../hooks/useLanguage';
import SectionHeading from '../common/SectionHeading';
import Button from '../common/Button';
import { ArrowRightIcon } from '../common/Icons';

export default function BookingFlowPreview({ onNavigate }) {
  const { copy } = useLanguage();
  const steps = copy.bookingFlow?.steps || [];

  return (
    <section className="home-section" id="booking-flow-section">
      <div className="container">
        <SectionHeading title={copy.bookingFlow.heading} />

        <div className="booking-flow-track">
          {steps.map((step, index) => (
            <React.Fragment key={step.number}>
              <button
                type="button"
                className="booking-step-card"
                onClick={() => onNavigate(ROUTES.BOOK)}
              >
                <span className="booking-step-badge">{step.number}</span>
                <div className="booking-step-content">
                  <div className="booking-step-title">{step.title}</div>
                  <div className="booking-step-desc">{step.description}</div>
                </div>
              </button>
              {index < steps.length - 1 && (
                <span className="booking-step-arrow" aria-hidden="true">
                  <ArrowRightIcon size={18} />
                </span>
              )}
            </React.Fragment>
          ))}
        </div>

        <div style={{ textAlign: 'center', marginTop: '22px' }}>
          <Button variant="primary" onClick={() => onNavigate(ROUTES.BOOK)}>
            <span>{copy.bookingFlow.cta}</span>
            <ArrowRightIcon size={16} />
          </Button>
        </div>
      </div>
    </section>
  );
}
