import React from 'react';
import { ROUTES } from '../../constants/appConfig';
import { useLanguage } from '../../hooks/useLanguage';
import { ChatAssistantIcon } from './Icons';

export default function FloatingAssistantButton({ activePage, onNavigate }) {
  const { copy } = useLanguage();

  if (activePage === ROUTES.HELP || activePage === ROUTES.ASSISTANT) {
    return null;
  }

  return (
    <button
      type="button"
      className="floating-assistant-btn"
      aria-label="Open Yatra Sahayak AI Assistant"
      onClick={() => onNavigate(ROUTES.ASSISTANT)}
    >
      <ChatAssistantIcon size={19} />
      <span>{copy.assistantFabLabel}</span>
    </button>
  );
}
