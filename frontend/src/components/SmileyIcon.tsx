import type { PatientFeeling } from '../types';

interface SmileyIconProps {
  feeling: PatientFeeling;
  size?: number;
}

/**
 * Pictogrammes géométriques SVG (sans emoji) pour le ressenti patient :
 * Bien (souriant), Moyen (neutre), Pas bien (mécontent).
 */
export function SmileyIcon({ feeling, size = 52 }: SmileyIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden="true"
      focusable="false"
      style={{ flexShrink: 0, display: 'block' }}
    >
      <circle cx="24" cy="24" r="20" stroke="currentColor" strokeWidth="3.2" />
      <circle cx="17" cy="19" r="2.6" fill="currentColor" />
      <circle cx="31" cy="19" r="2.6" fill="currentColor" />
      {feeling === 'bien' && (
        <path
          d="M15 27.5C17 32.5 21 34.5 24 34.5C27 34.5 31 32.5 33 27.5"
          stroke="currentColor"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
      )}
      {feeling === 'moyen' && (
        <line
          x1="16"
          y1="31"
          x2="32"
          y2="31"
          stroke="currentColor"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
      )}
      {feeling === 'pas_bien' && (
        <path
          d="M15.5 34C17.5 29.5 21 27.5 24 27.5C27 27.5 30.5 29.5 32.5 34"
          stroke="currentColor"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}
