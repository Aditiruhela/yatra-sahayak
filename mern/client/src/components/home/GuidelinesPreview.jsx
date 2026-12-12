import React from 'react';
import { ROUTES } from '../../constants/appConfig';
import { useLanguage } from '../../hooks/useLanguage';
import SectionHeading from '../common/SectionHeading';
import Button from '../common/Button';
import { CheckIcon, ArrowRightIcon } from '../common/Icons';

export default function GuidelinesPreview({ onNavigate }) {
  const { copy } = useLanguage();
  const preview = copy.guidelinesPreview;

  return (
    <section className="home-section" id="darshan-guidelines-section" style={{ paddingBottom: '48px' }}>
      <div className="container">
        <SectionHeading title={preview.heading} />

        <div className="panel guidelines-preview-panel">
          <ul className="guidelines-check-list">
            {preview.items.map((itemText, idx) => (
              <li key={idx} className="guidelines-check-item">
                <span className="guidelines-check-icon" aria-hidden="true">
                  <CheckIcon size={15} />
                </span>
                <span>{itemText}</span>
              </li>
            ))}
          </ul>

          <div className="guidelines-preview-actions">
            <Button variant="secondary" onClick={() => onNavigate(ROUTES.GUIDELINES)}>
              <span>{preview.viewAll}</span>
              <ArrowRightIcon size={15} />
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
