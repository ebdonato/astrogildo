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

export const Avatar: React.FC<AvatarProps> = ({ state = 'idle', size = 168 }) => {
  const color = STATE_COLOR[state];

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 12
      }}
      data-avatar-state={state}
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
            <stop offset="0%" stopColor={color} stopOpacity="0.28" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </radialGradient>
        </defs>

        <circle cx="80" cy="80" r="74" fill="url(#astro-glow)" />

        <circle
          cx="80"
          cy="80"
          r="56"
          fill="#111622"
          stroke={color}
          strokeWidth="2.5"
          className={state === 'idle' ? 'avatar-idle-ring' : undefined}
        />

        <circle cx="62" cy="74" r="6" fill={color} />
        <circle cx="98" cy="74" r="6" fill={color} />

        <path
          d="M 64 98 Q 80 108 96 98"
          fill="none"
          stroke={color}
          strokeWidth="3"
          strokeLinecap="round"
        />
      </svg>

      <span className="badge">
        <span className="badge-dot" style={{ background: color }} />
        {STATE_LABEL[state]}
      </span>
    </div>
  );
};
