import React from 'react';

export type AvatarState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'working'
  | 'error';

export interface AvatarProps {
  state?: AvatarState;
  rms?: number;
  errorMessage?: string | null;
  size?: number;
}

const STATE_COLOR: Record<AvatarState, string> = {
  idle: '#38bdf8',
  listening: '#34d399',
  thinking: '#a78bfa',
  speaking: '#22d3ee',
  working: '#fbbf24',
  error: '#f87171'
};

const STATE_LABEL: Record<AvatarState, string> = {
  idle: 'Em repouso',
  listening: 'Ouvindo',
  thinking: 'Pensando',
  speaking: 'Falando',
  working: 'Executando',
  error: 'Erro'
};

export const Avatar: React.FC<AvatarProps> = ({
  state = 'idle',
  rms = 0,
  errorMessage = null,
  size = 168
}) => {
  const color = STATE_COLOR[state];
  const clampedRms = Math.max(0, Math.min(1, rms));
  const reactiveScale =
    state === 'listening' || state === 'speaking' ? 1 + clampedRms * 0.14 : 1;
  const mouthDepth = state === 'speaking' ? 10 + clampedRms * 16 : 10;

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 12
      }}
      data-avatar-state={state}
      title={state === 'error' && errorMessage ? errorMessage : undefined}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 160 160"
        role="img"
        aria-label={`Avatar Astrogildo (${STATE_LABEL[state]})`}
      >
        <defs>
          <radialGradient id="astro-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={color} stopOpacity={0.24 + clampedRms * 0.3} />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </radialGradient>
        </defs>

        <circle
          cx="80"
          cy="80"
          r={64 + clampedRms * 12}
          fill="url(#astro-glow)"
          style={{ transition: 'r 80ms ease-out' }}
        />

        {(state === 'thinking' || state === 'working') && (
          <circle
            cx="80"
            cy="80"
            r="64"
            fill="none"
            stroke={color}
            strokeWidth="2"
            strokeDasharray="28 18"
            strokeLinecap="round"
            className="avatar-orbital-ring"
          />
        )}

        <g
          style={{
            transform: `scale(${reactiveScale})`,
            transformOrigin: '80px 80px',
            transition: 'transform 75ms ease-out'
          }}
        >
          <circle
            cx="80"
            cy="80"
            r="56"
            fill="#111622"
            stroke={color}
            strokeWidth={state === 'error' ? '3' : '2.5'}
            className={state === 'idle' ? 'avatar-idle-ring' : undefined}
          />

          <circle cx="62" cy="74" r="6" fill={color} />
          <circle cx="98" cy="74" r="6" fill={color} />

          <path
            d={`M 64 98 Q 80 ${98 + mouthDepth} 96 98`}
            fill="none"
            stroke={color}
            strokeWidth="3"
            strokeLinecap="round"
          />
        </g>
      </svg>

      <span className="badge">
        <span className="badge-dot" style={{ background: color }} />
        {STATE_LABEL[state]}
      </span>
    </div>
  );
};
