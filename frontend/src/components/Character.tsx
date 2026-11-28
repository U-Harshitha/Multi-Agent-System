import type { Look } from '../types';

const HAIR: Record<string, string> = {
  short: 'M-15.5,-1 C-17,-15 -8,-20 0,-20 C9,-20 17,-15 15.5,-1 C13,-9 7,-12.5 0,-12.5 C-7,-12.5 -13,-9 -15.5,-1Z',
  crop: 'M-14.5,-4 C-15,-15 -7,-18.5 0,-18.5 C8,-18.5 15,-15 14.5,-4 C12,-10 6,-13 0,-13 C-6,-13 -12,-10 -14.5,-4Z',
  long: 'M-16.5,2 C-19,-17 -8,-21 0,-21 C9,-21 19,-17 16.5,2 L18,24 C12,26 9,19 11.5,8 C10,-5 5,-11.5 0,-11.5 C-5,-11.5 -10,-5 -11.5,8 C-9,19 -12,26 -18,24Z',
  bun: 'M-15.5,-1 C-17,-15 -8,-20 0,-20 C9,-20 17,-15 15.5,-1 C13,-9 7,-12.5 0,-12.5 C-7,-12.5 -13,-9 -15.5,-1Z',
};

export function Character({ look, speaking = false, robe = false }: { look: Look; speaking?: boolean; robe?: boolean }) {
  return (
    <g className={speaking ? 'char speaking' : 'char'}>
      {speaking && <ellipse className="halo" cx="0" cy="18" rx="46" ry="52" fill="url(#halo)" />}
      {look.hairStyle === 'long' && <path d="M-17,4 L-19,30 L19,30 L17,4Z" fill={look.hair} />}
      <path d="M-34,78 C-34,38 -23,23 0,23 C23,23 34,38 34,78Z" fill={look.outfit} />
      {look.bands ? (
        <>
          <path d="M-9,23 L0,34 L9,23Z" fill={look.accent} />
          <rect x="-3.6" y="27" width="3" height="13" rx="0.8" fill="#fbfbf8" />
          <rect x="0.6" y="27" width="3" height="13" rx="0.8" fill="#fbfbf8" />
        </>
      ) : robe ? (
        <path d="M-8,22 L0,36 L8,22 L5,40 L0,44 L-5,40Z" fill={look.accent} />
      ) : (
        <>
          <path d="M-10,23 L0,42 L10,23Z" fill={look.accent} />
          <path d="M-2.3,26 L2.3,26 L3.2,41 L0,46 L-3.2,41Z" fill={look.tie || '#00000040'} />
          {look.tie && <path d="M-10,23 L-3,38 L-6,24Z M10,23 L3,38 L6,24Z" fill="#00000030" />}
          {look.pocket && <path d="M-24,37 L-17,37 L-19,33 L-21,35.5 L-22.5,33Z" fill="#f4f1ea" />}
        </>
      )}
      <rect x="-5.5" y="12" width="11" height="13" rx="3" fill={look.skin} />
      <ellipse cx="0" cy="0" rx="15" ry="17" fill={look.skin} />
      <ellipse cx="0" cy="11" rx="10" ry="5" fill="#00000010" />
      {look.hairStyle === 'bun' && <circle cx="0" cy="-20" r="7" fill={look.hair} />}
      <path d={HAIR[look.hairStyle] || HAIR.short} fill={look.hair} />
      <circle cx="-5.5" cy="1.5" r="1.7" fill="#1f1b18" />
      <circle cx="5.5" cy="1.5" r="1.7" fill="#1f1b18" />
      <path d="M-8.5,-3.5 Q-5.5,-5 -2.5,-3.5 M2.5,-3.5 Q5.5,-5 8.5,-3.5" stroke={look.hair} strokeWidth="1.3" fill="none" strokeLinecap="round" />
      {look.glasses && (
        <g stroke="#2a2522" strokeWidth="1.1" fill="#ffffff22">
          <circle cx="-5.5" cy="1.5" r="4.2" />
          <circle cx="5.5" cy="1.5" r="4.2" />
          <path d="M-1.3,1.5 L1.3,1.5" />
        </g>
      )}
      <ellipse className="mouth" cx="0" cy="9" rx={speaking ? 3.4 : 3} ry={speaking ? 2.2 : 0.9} fill="#5a2a26" />
    </g>
  );
}

export function Avatar({ look, robe, size = 44 }: { look: Look; robe?: boolean; size?: number }) {
  return (
    <svg className="avatar" width={size} height={size} viewBox="-30 -28 60 60" aria-hidden="true">
      <Character look={look} robe={robe} />
    </svg>
  );
}
