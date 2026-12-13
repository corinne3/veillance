import type { LedState, PostureState } from '../lib/guardianEngine';
import type { RiskSample } from '../lib/guardianStore';

interface RadarRoomSvgProps {
  posture: PostureState;
  caregiverPresent: boolean;
  ledState: LedState;
  isDark: boolean;
  imuTiltDeg: number;
}

/**
 * Schéma architectural vue de dessus de la chambre 60 GHz (zéro caméra, zéro pixel vidéo).
 */
export function RadarRoomSvg({
  posture,
  caregiverPresent,
  ledState,
  isDark,
  imuTiltDeg,
}: RadarRoomSvgProps) {
  // Position anonyme du patient selon l'état TinyML 60 GHz
  const patientPos: Record<PostureState, { cx: number; cy: number; rx: number; ry: number; label: string }> = {
    EMPTY: { cx: 112, cy: 86, rx: 0, ry: 0, label: 'Lit vide' },
    LYING: { cx: 112, cy: 84, rx: 14, ry: 34, label: 'Couché' },
    SITTING_IN_BED: { cx: 112, cy: 76, rx: 15, ry: 17, label: 'Assis au lit' },
    BED_EDGE: { cx: 154, cy: 86, rx: 14, ry: 16, label: 'Bord du lit' },
    STANDING: { cx: 204, cy: 96, rx: 13, ry: 13, label: 'Debout' },
    FALL: { cx: 214, cy: 132, rx: 24, ry: 12, label: 'Chute sol' },
  };

  const pos = patientPos[posture];
  const patientColor =
    posture === 'FALL'
      ? '#B91C1C'
      : posture === 'BED_EDGE' || posture === 'STANDING'
        ? '#B45309'
        : '#2D6A5B';

  const ledStroke =
    ledState === 'ALERT_RED'
      ? '#DC2626'
      : ledState === 'VISUAL_PULSE'
        ? '#7C3AED'
        : ledState === 'SOFT_AMBER'
          ? '#D97706'
          : ledState === 'SOFT_WHITE'
            ? '#F59E0B'
            : 'transparent';

  const floorBg = isDark ? '#242A32' : '#EAE6DC';
  const wallStroke = isDark ? '#3B4552' : '#C9C2B5';
  const bedFill = isDark ? '#303944' : '#FAF8F4';
  const bedStroke = isDark ? '#4B5766' : '#C9C2B5';

  return (
    <svg
      viewBox="0 0 300 172"
      className="radar-room-svg"
      role="img"
      aria-label={`Plan radar 60 GHz : ${pos.label}`}
    >
      {/* Sol de la chambre */}
      <rect x="6" y="8" width="288" height="156" rx="14" fill={floorBg} stroke={wallStroke} strokeWidth="1.5" />

      {/* Cône de détection 60 GHz depuis le boîtier mural */}
      <path
        d="M 150 18 L 42 152 L 258 152 Z"
        fill={isDark ? 'rgba(45, 106, 91, 0.14)' : 'rgba(45, 106, 91, 0.08)'}
      />

      {/* Zone de détection bord de lit (calibrée BedZone) */}
      <rect
        x="140"
        y="34"
        width="34"
        height="108"
        rx="6"
        fill="none"
        stroke={posture === 'BED_EDGE' ? '#B45309' : wallStroke}
        strokeDasharray="4 3"
        strokeWidth="1.4"
      />

      {/* Lit médicalisé */}
      <rect x="64" y="34" width="88" height="108" rx="10" fill={bedFill} stroke={bedStroke} strokeWidth="1.6" />
      {/* Oreiller */}
      <rect
        x="76"
        y="42"
        width="64"
        height="18"
        rx="6"
        fill={isDark ? '#3F4B58' : '#E7E3D9'}
      />
      {/* Barrière latérale gauche */}
      <line x1="64" y1="54" x2="64" y2="124" stroke="#64707C" strokeWidth="3.2" strokeLinecap="round" />

      {/* Bandeau LED au sol sous le lit */}
      {ledStroke !== 'transparent' && (
        <line
          x1="154"
          y1="40"
          x2="154"
          y2="136"
          stroke={ledStroke}
          strokeWidth="4.5"
          strokeLinecap="round"
          opacity="0.9"
        />
      )}

      {/* Boîtier mural Guardian 60 GHz en tête de lit */}
      <g transform={`translate(150, 14) rotate(${Math.max(-25, Math.min(25, imuTiltDeg))})`}>
        <rect
          x="-20"
          y="-6"
          width="40"
          height="12"
          rx="4"
          fill={Math.abs(imuTiltDeg) >= 5 ? '#6D28D9' : '#1C242B'}
        />
        <circle cx="0" cy="0" r="2.4" fill={Math.abs(imuTiltDeg) >= 5 ? '#FDE047' : '#34D399'} />
      </g>

      {/* Silhouette anonyme du patient */}
      {posture !== 'EMPTY' && (
        <g>
          <ellipse
            cx={pos.cx}
            cy={pos.cy}
            rx={pos.rx}
            ry={pos.ry}
            fill={patientColor}
            opacity="0.9"
          />
          <circle cx={pos.cx} cy={posture === 'LYING' ? 62 : pos.cy - 4} r="7.5" fill="#FAF8F4" opacity="0.92" />
        </g>
      )}

      {/* Soignant détecté (>= 2 cibles -> inhibition anti-fausse alarme) */}
      {caregiverPresent && (
        <g>
          <circle cx="218" cy="76" r="13" fill="#6D28D9" opacity="0.92" />
          <text x="218" y="80" textAnchor="middle" fill="#FFFFFF" fontSize="9.5" fontWeight="700">
            IDE
          </text>
        </g>
      )}

      {/* Légende discrète */}
      <text x="16" y="156" fill={isDark ? '#CBD5E1' : '#46515C'} fontSize="9.5" fontWeight="600">
        Radar 60 GHz · {isDark ? 'Nuit (<10 lux)' : 'Jour'}
      </text>
      <text x="284" y="156" textAnchor="end" fill={patientColor} fontSize="10" fontWeight="700">
        {pos.label}
      </text>
    </svg>
  );
}

export function RiskTimelineChart({ samples }: { samples: RiskSample[] }) {
  const safe = samples.length >= 2 ? samples : [
    { time: '--:--', risk: 10, posture: 'LYING' as PostureState, alert: 'NONE' as const },
    { time: '--:--', risk: 12, posture: 'LYING' as PostureState, alert: 'NONE' as const },
  ];

  const w = 280;
  const h = 76;
  const padX = 10;
  const padY = 10;
  const innerW = w - padX * 2;
  const innerH = h - padY * 2;

  const points = safe.map((s, i) => {
    const x = padX + (i / Math.max(1, safe.length - 1)) * innerW;
    const y = padY + innerH - (Math.min(100, Math.max(0, s.risk)) / 100) * innerH;
    return { x, y, sample: s };
  });

  const polyline = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const area = `${padX},${padY + innerH} ${polyline} ${padX + innerW},${padY + innerH}`;
  const thresholdY = padY + innerH - 0.6 * innerH;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="risk-timeline-svg" role="img" aria-label="Courbe d'indice de vigilance">
      <line
        x1={padX}
        y1={thresholdY}
        x2={padX + innerW}
        y2={thresholdY}
        stroke="#B45309"
        strokeDasharray="3 3"
        strokeWidth="1"
        opacity="0.65"
      />
      <polygon points={area} fill="rgba(45, 106, 91, 0.14)" />
      <polyline
        fill="none"
        stroke="#2D6A5B"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={polyline}
      />
      {points.map((p, idx) => (
        <circle
          key={idx}
          cx={p.x}
          cy={p.y}
          r={idx === points.length - 1 ? 4 : 2.6}
          fill={
            p.sample.alert === 'CRITICAL_RED'
              ? '#B91C1C'
              : p.sample.alert === 'PRE_ALERT_ORANGE'
                ? '#B45309'
                : p.sample.alert === 'MAINTENANCE'
                  ? '#6D28D9'
                  : '#2D6A5B'
          }
        />
      ))}
    </svg>
  );
}
