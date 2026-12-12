import React, { useState, useEffect, useRef } from 'react';
import { ROUTES } from '../../constants/appConfig';
import { HERO_SLIDES } from '../../data/homeData';
import { useLanguage } from '../../hooks/useLanguage';
import radhaKrishnaArtwork from '../../assets/illustrations/radha-krishna-lineart.jpg';
import Button from '../common/Button';
import {
  MapPinIcon,
  ArrowRightIcon,
  CalendarOutlineIcon
} from '../common/Icons';

const AUTO_SLIDE_MS = 6000;

export default function HeroSection({ onNavigate, onCheckAvailability }) {
  const [activeSlide, setActiveSlide] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const timerRef = useRef(null);
  const { copy } = useLanguage();

  useEffect(() => {
    const handleVisibilityChange = () => {
      setIsPaused(document.hidden);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  useEffect(() => {
    if (isPaused) return undefined;
    timerRef.current = setInterval(() => {
      setActiveSlide(prev => (prev + 1) % HERO_SLIDES.length);
    }, AUTO_SLIDE_MS);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [activeSlide, isPaused]);

  const goToSlide = (index) => {
    setActiveSlide((index + HERO_SLIDES.length) % HERO_SLIDES.length);
  };

  const currentSlide = HERO_SLIDES[activeSlide] || HERO_SLIDES[0];

  return (
    <section
      className="hero-banner"
      aria-label="Shri Krishna Janmabhoomi Darshan Portal Hero"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
    >
      {HERO_SLIDES.map((slide, idx) => (
        <img
          key={slide.id}
          src={slide.image}
          alt={slide.alt}
          style={{ objectPosition: slide.objectPosition || 'center' }}
          className={`hero-bg-image ${idx === activeSlide ? 'active' : ''}`}
          aria-hidden={idx !== activeSlide}
        />
      ))}

      <div className="hero-scrim" aria-hidden="true" />

      {currentSlide.artwork?.visible && (
        <img
          src={radhaKrishnaArtwork}
          alt=""
          aria-hidden="true"
          className="hero-artwork"
          style={{
            ...currentSlide.artwork.positionStyle,
            opacity: currentSlide.artwork.opacity
          }}
        />
      )}

      <div className="hero-content-wrap">
        <div className="container">
          <div className="hero-content">
            <span className="hero-pill-badge">{copy.hero.badge}</span>

            <h1 className="hero-title">{copy.hero.title}</h1>

            <div className="hero-location">
              <MapPinIcon size={16} />
              <span>{copy.hero.location}</span>
            </div>

            <p className="hero-description">{copy.hero.description}</p>

            <div className="hero-cta-group">
              <Button variant="gold" onClick={() => onNavigate(ROUTES.BOOK)}>
                <span>{copy.hero.primaryCta}</span>
                <ArrowRightIcon size={17} />
              </Button>

              <Button variant="heroOutline" onClick={onCheckAvailability}>
                <CalendarOutlineIcon size={17} />
                <span>{copy.hero.secondaryCta}</span>
              </Button>
            </div>

            <div className="hero-carousel-controls">
              <div className="hero-dots" role="tablist" aria-label="Hero showcase slides">
                {HERO_SLIDES.map((slide, index) => (
                  <button
                    key={slide.id}
                    type="button"
                    role="tab"
                    aria-selected={index === activeSlide}
                    aria-label={`Show temple view ${index + 1}`}
                    className={`hero-dot ${index === activeSlide ? 'active' : ''}`}
                    onClick={() => goToSlide(index)}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
