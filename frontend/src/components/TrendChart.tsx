interface TrendChartProps {
  trend: number[];
  room: string;
}

const LEVEL_NAMES = ['Calme', 'À surveiller', 'Attention', 'Alerte'];

/**
 * Courbe SVG native sur 1 heure avec remplissage doux et légende textuelle.
 */
export function TrendChart({ trend, room }: TrendChartProps) {
  const points = trend.length > 0 ? trend : [0, 0, 0];
  const width = 440;
  const height = 132;
  const padX = 28;
  const padY = 16;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const coords = points.map((val, idx) => {
    const x = padX + (points.length === 1 ? innerW / 2 : (idx / (points.length - 1)) * innerW);
    const clamped = Math.max(0, Math.min(3, val));
    const y = padY + innerH - (clamped / 3) * innerH;
    return { x, y, val: clamped };
  });

  const lineD = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');

  const areaD = `${lineD} L ${coords[coords.length - 1].x.toFixed(1)} ${(padY + innerH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padY + innerH).toFixed(1)} Z`;

  const maxLvl = Math.max(...points);
  const lastLvl = points[points.length - 1] ?? 0;
  const strokeColor = maxLvl === 3 ? 'var(--dash-crimson)' : 'var(--dash-ink)';

  return (
    <div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        role="img"
        aria-label={`Tendance sur 1 heure de la chambre ${room} : pic niveau ${maxLvl} (${LEVEL_NAMES[maxLvl]}), état récent niveau ${lastLvl} (${LEVEL_NAMES[lastLvl]}).`}
        style={{
          display: 'block',
          background: 'var(--dash-subtle)',
          borderRadius: 10,
          border: '1px solid var(--dash-hairline)',
        }}
      >
        {[0, 1, 2, 3].map((lvl) => {
          const y = padY + innerH - (lvl / 3) * innerH;
          return (
            <g key={lvl}>
              <line
                x1={padX}
                y1={y}
                x2={width - padX}
                y2={y}
                stroke="var(--dash-hairline-strong)"
                strokeDasharray={lvl === 3 ? '5 4' : '2 4'}
                strokeWidth="1"
              />
              <text
                x="10"
                y={y + 4}
                fontSize="11"
                fontWeight="700"
                fill="var(--dash-muted)"
              >
                {lvl}
              </text>
            </g>
          );
        })}

        <path d={areaD} fill={strokeColor} fillOpacity="0.1" />

        <path
          d={lineD}
          fill="none"
          stroke={strokeColor}
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {coords.map((c, idx) => (
          <circle
            key={idx}
            cx={c.x}
            cy={c.y}
            r={idx === coords.length - 1 ? 5 : 3.2}
            fill={c.val === 3 ? 'var(--dash-crimson)' : 'var(--dash-ink)'}
            stroke="var(--dash-card)"
            strokeWidth="1.5"
          />
        ))}
      </svg>

      <p style={{ margin: '8px 0 0', fontSize: 14, color: 'var(--dash-muted)' }}>
        Tendance 1 h (0 à 3) : pic à <strong>{LEVEL_NAMES[maxLvl]}</strong>, actuel{' '}
        <strong>{LEVEL_NAMES[lastLvl]}</strong>.
      </p>
    </div>
  );
}
