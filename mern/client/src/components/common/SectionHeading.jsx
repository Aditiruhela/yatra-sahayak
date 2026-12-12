import React from 'react';

export default function SectionHeading({ title, id }) {
  return (
    <div className="section-heading" id={id}>
      <span className="section-heading-line" aria-hidden="true" />
      <h2 className="section-heading-title">{title}</h2>
      <span className="section-heading-line right" aria-hidden="true" />
    </div>
  );
}
