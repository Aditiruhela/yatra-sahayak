import React from 'react';
import {
  SunHorizonIcon,
  SunBrightIcon,
  CalendarOutlineIcon,
  CrowdUsersIcon
} from '../common/Icons';

const SLOT_ICON_MAP = {
  sunHorizon: SunHorizonIcon,
  sunBright: SunBrightIcon,
  calendarRed: CalendarOutlineIcon,
  crowdRed: CrowdUsersIcon
};

export default function DarshanSlotCard({
  title,
  subtitle,
  timeText,
  icon = 'sunHorizon',
  tone = 'amber',
  featured = false,
  onClick
}) {
  const IconComponent = SLOT_ICON_MAP[icon] || SunHorizonIcon;

  return (
    <button
      type="button"
      className={`darshan-slot-card ${featured ? 'featured' : ''}`}
      onClick={onClick}
    >
      <span className={`darshan-card-icon ${tone}`}>
        <IconComponent size={30} />
      </span>

      <div>
        <div className="darshan-card-title">{title}</div>
        {subtitle && <div className="darshan-card-meta">{subtitle}</div>}
        {timeText && <div className="darshan-card-meta">{timeText}</div>}
      </div>
    </button>
  );
}
