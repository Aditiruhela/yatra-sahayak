import React, { useEffect, useState } from 'react';
import { crowdService } from '../services/crowdService';
import HeroSection from '../components/home/HeroSection';
import FeatureStrip from '../components/home/FeatureStrip';
import DarshanSlots from '../components/home/DarshanSlots';
import BookingFlowPreview from '../components/home/BookingFlowPreview';
import CrowdForecast from '../components/home/CrowdForecast';
import GuidelinesPreview from '../components/home/GuidelinesPreview';
import OccupancyBar from '../components/common/OccupancyBar';

export default function HomePage({ onNavigate, onBookWithDate }) {
  const [forecast, setForecast] = useState([]);
  const [weatherSource, setWeatherSource] = useState('fallback');
  const [loadingForecast, setLoadingForecast] = useState(true);

  useEffect(() => {
    let mounted = true;
    crowdService
      .getForecast()
      .then(res => {
        if (mounted && res && Array.isArray(res.forecast)) {
          setForecast(res.forecast);
          setWeatherSource(res.weatherSource || 'fallback');
        }
      })
      .catch(() => {
        if (mounted) setForecast([]);
      })
      .finally(() => {
        if (mounted) setLoadingForecast(false);
      });

    return () => {
      mounted = false;
    };
  }, []);

  const scrollToSection = (sectionId) => {
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div>
      <HeroSection
        onNavigate={onNavigate}
        onCheckAvailability={() => scrollToSection('darshan-slots-section')}
      />

      <FeatureStrip
        onNavigate={onNavigate}
        onScrollToSection={scrollToSection}
      />

      <DarshanSlots
        onNavigate={onNavigate}
        onScrollToSection={scrollToSection}
      />

      <div className="container" style={{ marginBottom: '20px' }}>
        <OccupancyBar compact showPredictionComparison />
      </div>

      <BookingFlowPreview onNavigate={onNavigate} />

      <CrowdForecast
        forecast={forecast}
        weatherSource={weatherSource}
        loading={loadingForecast}
        onSelectDateForBooking={onBookWithDate}
        onNavigate={onNavigate}
      />

      <GuidelinesPreview onNavigate={onNavigate} />
    </div>
  );
}
