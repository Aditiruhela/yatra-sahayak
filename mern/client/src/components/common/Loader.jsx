import React from 'react';

export default function Loader({ message = 'Loading...' }) {
  return (
    <div className="loader-wrap" role="status" aria-live="polite">
      <div className="loader-spinner" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}
