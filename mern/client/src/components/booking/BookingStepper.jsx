import React, { useRef } from 'react';
import { useLanguage } from '../../hooks/useLanguage';

export default function BookingStepper({
  currentStep = 1,
  completedSteps = [],
  unlockedSteps = [1],
  onStepSelect
}) {
  const { copy } = useLanguage();
  const stCopy = copy.booking?.stepper || {};
  const tabRefs = useRef([]);

  const STEPS = [
    { id: 1, label: stCopy.step1 || 'Date & Slot' },
    { id: 2, label: stCopy.step2 || 'Visitor Details' },
    { id: 3, label: stCopy.step3 || 'Review & Pass' }
  ];

  const handleKeyDown = (e, idx) => {
    let nextIdx = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIdx = (idx + 1) % STEPS.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      nextIdx = (idx - 1 + STEPS.length) % STEPS.length;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = STEPS.length - 1;
    }

    if (nextIdx !== null) {
      e.preventDefault();
      tabRefs.current[nextIdx]?.focus();
    }
  };

  return (
    <div className="stepper-bar" role="tablist" aria-label={stCopy.ariaLabel || 'Booking progress steps'}>
      {STEPS.map((step, idx) => {
        const isDone = completedSteps.includes(step.id) && currentStep !== step.id;
        const isActive = currentStep === step.id;
        const isUnlocked = unlockedSteps.includes(step.id);
        const statusClass = isDone ? 'done' : isActive ? 'active' : !isUnlocked ? 'locked' : '';

        return (
          <button
            key={step.id}
            ref={el => {
              tabRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            id={`booking-step-tab-${step.id}`}
            aria-selected={isActive}
            aria-current={isActive ? 'step' : undefined}
            aria-disabled={!isUnlocked}
            className={`stepper-step ${statusClass}`}
            onClick={() => onStepSelect && onStepSelect(step.id)}
            onKeyDown={e => handleKeyDown(e, idx)}
          >
            <span className="stepper-num" aria-hidden="true">
              {isDone ? '✓' : step.id}
            </span>
            <span className="stepper-label-wrap">
              <span className="stepper-step-tag">
                {stCopy.stepWord || 'Step'} {step.id}
              </span>
              <span className="stepper-title">{step.label}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
