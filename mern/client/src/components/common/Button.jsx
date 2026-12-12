import React from 'react';

const VARIANT_CLASSES = {
  primary: 'btn btn-primary',
  gold: 'btn btn-gold',
  heroOutline: 'btn btn-hero-outline',
  secondary: 'btn btn-secondary'
};

export default function Button({
  children,
  variant = 'primary',
  fullWidth = false,
  className = '',
  type = 'button',
  ...rest
}) {
  const variantClass = VARIANT_CLASSES[variant] || VARIANT_CLASSES.primary;
  const classes = [variantClass, fullWidth ? 'full-width' : '', className]
    .filter(Boolean)
    .join(' ');

  return (
    <button type={type} className={classes} {...rest}>
      {children}
    </button>
  );
}
