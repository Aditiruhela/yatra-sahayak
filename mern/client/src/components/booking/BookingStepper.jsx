import React from 'react';
import { useLanguage } from '../../hooks/useLanguage';

export default function BookingStepper({ currentStep = 1 }) {
  const { copy } = useLanguage();
  const stCopy = copy.booking?.stepper || {};

  const STEPS = [
    { id: 1, label: stCopy.step1 || 'Date & Slot' },
    { id: 2, label: stCopy.step2 || 'Visitor Details' },
    { id: 3, label: stCopy.step3 || 'Review & Pass' }
  ];

  return (
    <div className="stepper-bar" role="list" aria-label="Booking progress">
      {STEPS.map(step => {
        const isDone = currentStep > step.id;
        const isActive = currentStep === step.id;
        const statusClass = isDone ? 'done' : isActive ? 'active' : '';

        return (
          <div key={step.id} className={`stepper-step ${statusClass}`} role="listitem">
            <span className="stepper-num">{isDone ? '✓' : step.id}</span>
            <span>{step.label}</span>
          </div>
        );
      })}
    </div>
  );
}
