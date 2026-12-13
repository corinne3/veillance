import type { PatientNeedId } from '../types';

interface NeedPictogramProps {
  need: PatientNeedId;
  size?: number;
}

/**
 * 6 pictogrammes géométriques SVG épurés (trait 2,4 px, zéro emoji)
 * pour exprimer rapidement un besoin concret depuis l'écran du boîtier patient.
 */
export function NeedPictogram({ need, size = 40 }: NeedPictogramProps) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 48 48',
    fill: 'none',
    'aria-hidden': true as const,
    focusable: 'false' as const,
    style: { flexShrink: 0, display: 'block' },
  };

  switch (need) {
    case 'toilettes':
      return (
        <svg {...common}>
          <rect x="11" y="6" width="26" height="36" rx="4" stroke="currentColor" strokeWidth="2.8" />
          <circle cx="24" cy="17" r="4" stroke="currentColor" strokeWidth="2.6" />
          <path d="M18 33v-7a6 6 0 0 1 12 0v7" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
        </svg>
      );

    case 'boire':
      return (
        <svg {...common}>
          <path
            d="M13 10h22l-3 28a3 3 0 0 1-3 2.7H19a3 3 0 0 1-3-2.7L13 10Z"
            stroke="currentColor"
            strokeWidth="2.8"
            strokeLinejoin="round"
          />
          <path
            d="M14.5 22c3.2-2.2 6.2 2.2 9.5 0s6.3-2.2 9.5 0"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'douleur':
      return (
        <svg {...common}>
          <circle cx="24" cy="24" r="18" stroke="currentColor" strokeWidth="2.8" />
          <path
            d="M12 24h5l3-7 4.5 14 3.5-7H36"
            stroke="currentColor"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'lever':
      return (
        <svg {...common}>
          <circle cx="24" cy="11" r="4.5" stroke="currentColor" strokeWidth="2.8" />
          <path
            d="M24 18v12m0-12l-7 6m7-6l7 6M19 40l5-10 5 10"
            stroke="currentColor"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M10 38h28" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
        </svg>
      );

    case 'confort':
      return (
        <svg {...common}>
          <path
            d="M20 26.8V12a4 4 0 1 1 8 0v14.8a8 8 0 1 1-8 0Z"
            stroke="currentColor"
            strokeWidth="2.8"
            strokeLinejoin="round"
          />
          <circle cx="24" cy="33" r="3" fill="currentColor" />
          <path d="M24 21v9" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
        </svg>
      );

    case 'parler':
      return (
        <svg {...common}>
          <path
            d="M10 12a4 4 0 0 1 4-4h20a4 4 0 0 1 4 4v16a4 4 0 0 1-4 4H21l-8 7v-7h-0a3 3 0 0 1-3-3V12Z"
            stroke="currentColor"
            strokeWidth="2.8"
            strokeLinejoin="round"
          />
          <circle cx="19" cy="20" r="2" fill="currentColor" />
          <circle cx="24" cy="20" r="2" fill="currentColor" />
          <circle cx="29" cy="20" r="2" fill="currentColor" />
        </svg>
      );
  }
}
