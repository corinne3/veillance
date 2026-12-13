import type { CSSProperties } from 'react';

export type IconKind =
  | 'level-0'
  | 'level-1'
  | 'level-2'
  | 'level-3'
  | 'confirmed'
  | 'offline'
  | 'call'
  | 'volume-on'
  | 'volume-off'
  | 'repeat';

interface LevelIconProps {
  kind: IconKind;
  size?: number;
  className?: string;
  style?: CSSProperties;
}

/**
 * Distinct geometric SVG icons (2.5px stroke) so vigilance levels never rely on color alone.
 */
export function LevelIcon({ kind, size = 24, className, style }: LevelIconProps) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    'aria-hidden': true as const,
    focusable: 'false' as const,
    className,
    style: { flexShrink: 0, display: 'inline-block', ...style },
  };

  switch (kind) {
    case 'level-0':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeWidth="2.4" />
          <path
            d="M8 12.2L10.8 15L16.2 9.2"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'level-1':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeWidth="2.4" />
          <path d="M12 2.5A9.5 9.5 0 0 1 12 21.5Z" fill="currentColor" />
        </svg>
      );

    case 'level-2':
      return (
        <svg {...common}>
          <path
            d="M12 3L21.5 19.5H2.5L12 3Z"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <path d="M12 9.2V14" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
          <circle cx="12" cy="16.9" r="1.3" fill="currentColor" />
        </svg>
      );

    case 'level-3':
      return (
        <svg {...common}>
          <polygon
            points="7.8,2.5 16.2,2.5 21.5,7.8 21.5,16.2 16.2,21.5 7.8,21.5 2.5,16.2 2.5,7.8"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <path d="M12 7.5V13.5" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
          <circle cx="12" cy="17" r="1.4" fill="currentColor" />
        </svg>
      );

    case 'confirmed':
      return (
        <svg {...common}>
          <rect x="3" y="3" width="18" height="18" rx="4" stroke="currentColor" strokeWidth="2.4" />
          <path
            d="M7.5 12.5L10.5 15.5L16.8 8.8"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'offline':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeWidth="2.4" strokeDasharray="4 3" />
          <path d="M7 7L17 17" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
        </svg>
      );

    case 'call':
      return (
        <svg {...common}>
          <path
            d="M18 15V10a6 6 0 1 0-12 0v5l-2 2.5h16L18 15Z"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <path d="M10 19.5a2 2 0 0 0 4 0" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );

    case 'volume-on':
      return (
        <svg {...common}>
          <path
            d="M4 9.5H8L13 5V19L8 14.5H4V9.5Z"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <path d="M16.5 8.5a5 5 0 0 1 0 7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M19 6a8.5 8.5 0 0 1 0 12" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );

    case 'volume-off':
      return (
        <svg {...common}>
          <path
            d="M4 9.5H8L13 5V19L8 14.5H4V9.5Z"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <path d="M16.5 9.5L21 14.5M21 9.5L16.5 14.5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );

    case 'repeat':
      return (
        <svg {...common}>
          <path
            d="M4 12a8 8 0 0 1 13.7-5.6L20 8.5M20 4v4.5h-4.5"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M20 12a8 8 0 0 1-13.7 5.6L4 15.5M4 20v-4.5h4.5"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
}
