import React from 'react';

const STATUS_CLASS_MAP = {
  green: 'badge green',
  yellow: 'badge yellow',
  red: 'badge red',
  confirmed: 'badge confirmed',
  cancelled: 'badge cancelled',
  checked_in: 'badge confirmed',
  checked_out: 'badge'
};

export default function StatusBadge({ tone = 'confirmed', label }) {
  const badgeClass = STATUS_CLASS_MAP[tone] || 'badge';
  return <span className={badgeClass}>{label}</span>;
}
