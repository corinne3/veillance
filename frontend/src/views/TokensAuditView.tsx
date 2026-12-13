import { LevelIcon } from '../components/LevelIcon';
import { navigate } from '../lib/router';
import { useRoomStore } from '../lib/roomStore';
import type { ColorblindMode } from '../types';

const TOKEN_ROWS = [
  { name: '--bg', hex: '#F6F4EF', usage: 'Fond clair principal', ratio: '16,16:1 (avec --text)' },
  { name: '--text', hex: '#16181D', usage: 'Texte principal', ratio: '16,16:1' },
  { name: '--text-2', hex: '#4A4F58', usage: 'Texte secondaire', ratio: '7,49:1' },
  { name: '--primary', hex: '#1F4E79', usage: 'Bouton principal (texte blanc)', ratio: '8,66:1' },
  { name: '--focus', hex: '#0B4F9C', usage: 'Anneau de focus 3 px', ratio: '8,04:1' },
  { name: '--dark-bg', hex: '#15181E', usage: 'Fond mode sombre', ratio: '16,17:1 (avec --dark-text)' },
  { name: '--dark-link', hex: '#9FD3FF', usage: 'Lien mode sombre', ratio: '11,20:1' },
];

const LEVEL_CARDS = [
  {
    key: 'lvl-0',
    label: '0 — Calme',
    icon: 'level-0' as const,
    bg: '#15603F',
    fg: '#FFFFFF',
    ratio: '7,56:1',
    note: 'Silence · Aucune vibration',
  },
  {
    key: 'lvl-1',
    label: '1 — À surveiller',
    icon: 'level-1' as const,
    bg: '#FFE08A',
    fg: '#3D2B00',
    ratio: '10,55:1',
    note: '1 bip · Cercle mi-plein distinct du niveau 2',
  },
  {
    key: 'lvl-2',
    label: '2 — Attention',
    icon: 'level-2' as const,
    bg: '#FFC770',
    fg: '#4A2A00',
    ratio: '8,42:1',
    note: '2 bips · Triangle + point exclamation',
  },
  {
    key: 'lvl-3',
    label: '3 — Alerte',
    icon: 'level-3' as const,
    bg: '#A4262C',
    fg: '#FFFFFF',
    ratio: '7,26:1',
    note: 'Bip répété jusqu’à prise en charge · Octogone',
  },
  {
    key: 'confirmed',
    label: 'Confirmé par un humain',
    icon: 'confirmed' as const,
    bg: '#5B3FA3',
    fg: '#FFFFFF',
    ratio: '7,82:1',
    note: 'Validation humaine obligatoire',
  },
];

const CVD_MODES: { id: ColorblindMode; label: string }[] = [
  { id: 'none', label: 'Vision standard' },
  { id: 'deuteranopia', label: 'Deutéranopie' },
  { id: 'protanopia', label: 'Protanopie' },
  { id: 'tritanopia', label: 'Tritanopie' },
  { id: 'achromatopsia', label: 'Achromatopsie' },
];

export function TokensAuditView() {
  const { theme, toggleTheme, cvdMode, setCvdMode } = useRoomStore();

  return (
    <div style={{ minHeight: '100vh', padding: '24px', maxWidth: 1120, margin: '0 auto' }}>
      <header
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 12,
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingBottom: 16,
          borderBottom: '2px solid var(--border)',
          marginBottom: 24,
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: 32, lineHeight: 1.2 }}>
            Audit Design System & Accessibilité (Doc 13)
          </h1>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button
            type="button"
            onClick={toggleTheme}
            style={{
              minHeight: 48,
              padding: '0 16px',
              borderRadius: 12,
              border: '2px solid var(--border-strong)',
              background: 'var(--surface)',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Mode : {theme === 'light' ? 'Clair' : 'Sombre'}
          </button>
          <button
            type="button"
            onClick={() => navigate('/')}
            style={{
              minHeight: 48,
              padding: '0 16px',
              borderRadius: 12,
              border: '2px solid var(--primary)',
              background: 'var(--primary)',
              color: 'var(--primary-text)',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Dashboard infirmière
          </button>
          <button
            type="button"
            onClick={() => navigate('/appareil/203')}
            style={{
              minHeight: 48,
              padding: '0 16px',
              borderRadius: 12,
              border: '2px solid var(--border-strong)',
              background: 'var(--surface)',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Écran appareil 203
          </button>
        </div>
      </header>

      <section aria-labelledby="cvd-heading" style={{ marginBottom: 32 }}>
        <h2 id="cvd-heading" style={{ fontSize: 22, marginBottom: 12 }}>
          Aperçu daltonisme (niveaux 1 & 2)
        </h2>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {CVD_MODES.map((m) => {
            const active = cvdMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                aria-pressed={active}
                onClick={() => setCvdMode(m.id)}
                style={{
                  minHeight: 48,
                  padding: '0 16px',
                  borderRadius: 12,
                  border: '2px solid var(--border-strong)',
                  background: active ? 'var(--primary)' : 'var(--surface)',
                  color: active ? 'var(--primary-text)' : 'var(--text)',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {m.label}
              </button>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="levels-heading" style={{ marginBottom: 32 }}>
        <h2 id="levels-heading" style={{ fontSize: 22, marginBottom: 12 }}>
          Paliers de vigilance (couleur + forme géométrique + libellé)
        </h2>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
            gap: 16,
          }}
        >
          {LEVEL_CARDS.map((card) => (
            <div
              key={card.key}
              style={{
                background: card.bg,
                color: card.fg,
                borderRadius: 12,
                border: '2px solid var(--border-strong)',
                padding: 16,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                <LevelIcon kind={card.icon} size={32} />
                <strong style={{ fontSize: 20 }}>{card.label}</strong>
              </div>
              <p style={{ margin: '0 0 6px', fontSize: 18 }}>Contraste WCAG : {card.ratio}</p>
              <p style={{ margin: 0, fontSize: 16 }}>{card.note}</p>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="tokens-heading">
        <h2 id="tokens-heading" style={{ fontSize: 22, marginBottom: 12 }}>
          Tokens CSS & Échelle typographique Atkinson Hyperlegible (local)
        </h2>
        <div
          style={{
            background: 'var(--surface)',
            border: '2px solid var(--border)',
            borderRadius: 12,
            overflowX: 'auto',
          }}
        >
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
            <thead>
              <tr style={{ borderBottom: '2px solid var(--border)' }}>
                <th style={{ padding: 12 }}>Token</th>
                <th style={{ padding: 12 }}>Hex</th>
                <th style={{ padding: 12 }}>Usage</th>
                <th style={{ padding: 12 }}>Contraste</th>
              </tr>
            </thead>
            <tbody>
              {TOKEN_ROWS.map((row) => (
                <tr key={row.name} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td style={{ padding: 12, fontWeight: 700 }}>{row.name}</td>
                  <td style={{ padding: 12 }}>
                    <span
                      style={{
                        display: 'inline-block',
                        width: 18,
                        height: 18,
                        borderRadius: 4,
                        background: row.hex,
                        border: '1px solid var(--border-strong)',
                        verticalAlign: 'middle',
                        marginRight: 8,
                      }}
                    />
                    {row.hex}
                  </td>
                  <td style={{ padding: 12 }}>{row.usage}</td>
                  <td style={{ padding: 12 }}>{row.ratio}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
