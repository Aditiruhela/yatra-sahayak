import React, { useState, useRef, useEffect } from 'react';
import { SUPPORTED_LANGUAGES } from '../../constants/appConfig';
import { useLanguage } from '../../hooks/useLanguage';
import { GlobeIcon, ChevronDownIcon } from './Icons';

export default function LanguageSelector() {
  const { language, handleLanguageChange } = useLanguage();
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const containerRef = useRef(null);
  const searchInputRef = useRef(null);

  const activeLang =
    SUPPORTED_LANGUAGES.find(item => item.code === language) || SUPPORTED_LANGUAGES[0];

  useEffect(() => {
    const handleOutsideClick = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    const handleEscape = (event) => {
      if (event.key === 'Escape') setIsOpen(false);
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  useEffect(() => {
    if (isOpen && searchInputRef.current) {
      searchInputRef.current.focus();
    }
    if (!isOpen) {
      setSearchQuery('');
    }
  }, [isOpen]);

  const selectLanguage = (code) => {
    handleLanguageChange(code);
    setIsOpen(false);
  };

  const filteredLanguages = SUPPORTED_LANGUAGES.filter(item => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return item.label.toLowerCase().includes(q) ||
           item.shortLabel.toLowerCase().includes(q) ||
           item.code.toLowerCase().includes(q);
  });

  return (
    <div className="lang-selector" ref={containerRef}>
      <button
        type="button"
        className="lang-trigger"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label="Select display language"
        onClick={() => setIsOpen(prev => !prev)}
      >
        <GlobeIcon size={16} />
        <span>{activeLang.shortLabel}</span>
        <ChevronDownIcon size={14} />
      </button>

      {isOpen && (
        <div className="lang-menu" role="listbox" aria-label="Supported languages">
          <div className="lang-menu-header">
            <span className="lang-menu-title">Languages of India ({SUPPORTED_LANGUAGES.length})</span>
            <input
              ref={searchInputRef}
              type="text"
              className="lang-search-input"
              placeholder="Search language..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              onClick={e => e.stopPropagation()}
            />
          </div>

          <div className="lang-options-list">
            {filteredLanguages.length === 0 ? (
              <div className="lang-no-match">No language found</div>
            ) : (
              filteredLanguages.map(item => (
                <button
                  key={item.code}
                  type="button"
                  role="option"
                  aria-selected={item.code === language}
                  className={`lang-option ${item.code === language ? 'selected' : ''}`}
                  onClick={() => selectLanguage(item.code)}
                >
                  <span className="lang-option-label">{item.label}</span>
                  {item.code === language && <span className="lang-check" aria-hidden="true">✓</span>}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
