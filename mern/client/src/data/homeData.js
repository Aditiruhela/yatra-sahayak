import heroTempleGate from '../assets/images/hero-temple-gate.jpg';
import heroCourtyard from '../assets/images/hero-courtyard.jpg';
import heroEvening from '../assets/images/hero-evening.jpg';
import { DARSHAN_SLOT_TYPES, ROUTES } from '../constants/appConfig';

export const HERO_SLIDES = [
  {
    id: 'gate',
    image: heroTempleGate,
    alt: 'Shri Krishna Janmabhoomi Temple entrance gate with golden chariot sculpture in Mathura',
    objectPosition: 'center 25%',
    artwork: {
      visible: true,
      positionStyle: { top: '8px', right: '18%' },
      opacity: 0.5
    }
  },
  {
    id: 'courtyard',
    image: heroCourtyard,
    alt: 'Sacred temple courtyard and carved sandstone arches decorated with marigold garlands',
    objectPosition: 'center 24%',
    artwork: {
      visible: true,
      positionStyle: { top: '12px', right: '7%' },
      opacity: 0.64
    }
  },
  {
    id: 'evening',
    image: heroEvening,
    alt: 'Shri Krishna Janmabhoomi temple illuminated in warm golden sandhya evening light',
    objectPosition: 'center 26%',
    artwork: {
      visible: true,
      positionStyle: { top: '14px', right: '30%' },
      opacity: 0.52
    }
  }
];

export const FEATURE_STRIP_ITEMS = [
  {
    id: 'onlineBooking',
    icon: 'calendarCheck',
    route: ROUTES.BOOK
  },
  {
    id: 'verifiedSecure',
    icon: 'shieldCheck',
    route: ROUTES.GUIDELINES
  },
  {
    id: 'qrPass',
    icon: 'qrCode',
    route: ROUTES.MY_BOOKINGS
  },
  {
    id: 'crowdForecast',
    icon: 'crowdUsers',
    targetSectionId: 'crowd-forecast-section'
  }
];

export const DARSHAN_OVERVIEW_CARDS = [
  {
    id: 'morning',
    localeKey: 'morning',
    type: DARSHAN_SLOT_TYPES.MORNING,
    icon: 'sunHorizon',
    tone: 'gold',
    featured: true,
    actionRoute: ROUTES.BOOK
  },
  {
    id: 'evening',
    localeKey: 'evening',
    type: DARSHAN_SLOT_TYPES.EVENING,
    icon: 'sunBright',
    tone: 'amber',
    featured: false,
    actionRoute: ROUTES.BOOK
  },
  {
    id: 'festival',
    localeKey: 'festival',
    type: DARSHAN_SLOT_TYPES.FESTIVAL,
    icon: 'calendarRed',
    tone: 'crimson',
    featured: false,
    actionRoute: ROUTES.BOOK
  },
  {
    id: 'forecastCard',
    localeKey: 'forecastCard',
    type: DARSHAN_SLOT_TYPES.FORECAST,
    icon: 'crowdRed',
    tone: 'crimson',
    featured: false,
    scrollTargetId: 'crowd-forecast-section'
  }
];
