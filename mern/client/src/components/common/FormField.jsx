import React from 'react';

export default function FormField({ label, error, hint, children, style }) {
  return (
    <label className="form-field" style={style}>
      <span>{label}</span>
      {children}
      {hint && !error && (
        <span style={{ display: 'block', fontSize: '0.78rem', color: 'var(--ink-muted)', marginTop: '4px' }}>
          {hint}
        </span>
      )}
      {error && <span className="form-field-error">{error}</span>}
    </label>
  );
}
