import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { DEFAULT_LANGUAGE, STORAGE_KEYS, SUPPORTED_LANGUAGES } from '../constants/appConfig';
import { getLocaleBundle } from '../locales';

const LanguageContext = createContext(null);

function getInitialLanguage() {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.LANGUAGE);
    if (saved && SUPPORTED_LANGUAGES.some(lang => lang.code === saved)) {
      return saved;
    }
  } catch {
    // Fallback cleanly if storage is blocked
  }
  return DEFAULT_LANGUAGE;
}

export function LanguageProvider({ children }) {
  const [language, setLanguage] = useState(getInitialLanguage);

  // Preserve selected language across browser sessions
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.LANGUAGE, language);
      document.documentElement.lang = language === 'hi' ? 'hi' : 'en';
    } catch {
      // Ignore storage persistence errors
    }
  }, [language]);

  const handleLanguageChange = useCallback((nextLangCode) => {
    if (SUPPORTED_LANGUAGES.some(lang => lang.code === nextLangCode)) {
      setLanguage(nextLangCode);
    }
  }, []);

  const copy = getLocaleBundle(language);

  return (
    <LanguageContext.Provider value={{ language, handleLanguageChange, copy }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
}
