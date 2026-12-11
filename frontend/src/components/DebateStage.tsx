import type { CaseFile, LegalSystem, Look, Role } from '../types';
import { Character } from './Character';

type Pos = { x: number; y: number; s: number };

// Same seats as the courtroom so speech bubbles line up in both scenes.
const SEATS: Record<string, Pos> = {
  judge: { x: 500, y: 178, s: 1.3 },
  clerk: { x: 275, y: 246, s: 1 },
  plaintiff_counsel: { x: 170, y: 442, s: 1.25 },
  defense_counsel: { x: 830, y: 442, s: 1.25 },
  plaintiff_witness: { x: 305, y: 448, s: 1.15 },
  defense_witness: { x: 695, y: 448, s: 1.15 },
  jury: { x: 903, y: 276, s: 0.95 },
};
const LECTERN: Pos = { x: 722, y: 236, s: 1.1 };

const PANELISTS: { pos: Pos; look: Look }[] = [
  { pos: { x: 846, y: 280, s: 0.92 }, look: { skin: '#e2b590', hair: '#6b4426', hairStyle: 'long', outfit: '#3d4f6b', accent: '#e9eadf', glasses: true } },
  { pos: { x: 960, y: 280, s: 0.92 }, look: { skin: '#8d5b3e', hair: '#151110', hairStyle: 'crop', outfit: '#5a4a3a', accent: '#e6e9ef' } },
];

const AUDIENCE = Array.from({ length: 26 }, (_, i) => ({ x: 20 + i * 38 + ((i % 2) * 8), y: 596 - (i % 3) * 3 }));

const t = (p: Pos, lift = 0) => ({ transform: `translate(${p.x}px, ${p.y - lift}px) scale(${p.s})` });

function wrap(text: string, max: number, lines: number): string[] {
  const out: string[] = [];
  let cur = '';
  for (const w of text.split(/\s+/)) {
    if ((cur + ' ' + w).trim().length > max && cur) { out.push(cur); cur = w; } else cur = (cur + ' ' + w).trim();
  }
  if (cur) out.push(cur);
  if (out.length > lines) { out.length = lines; out[lines - 1] = out[lines - 1].replace(/\s*\S*$/, '') + '…'; }
  return out;
}

export function DebateStage(props: {
  roles: Record<string, Role>; caseFile: CaseFile; speaker: string | null; onStand: string | null;
  verdict: string | null; system: LegalSystem & { id: string };
}) {
  const { roles, caseFile, speaker, onStand, verdict, system } = props;
  const posOf = (rid: string) => (onStand === rid ? LECTERN : SEATS[rid]);
  const lift = (rid: string) => (speaker === rid && rid.endsWith('counsel') ? 24 : 0);
  const person = (rid: string) => roles[rid] && (
    <g className="mover" style={t(posOf(rid), lift(rid))}>
      <Character look={roles[rid].look} speaking={speaker === rid} />
    </g>
  );
  const motion = wrap(caseFile.title, 40, 3);
  const fs = motion.length > 2 ? 17 : 20;

  return (
    <svg className="scene debate" viewBox="0 0 1000 600" role="img" aria-label={`Debate stage: ${caseFile.title}`}>
      <defs>
        <radialGradient id="halo"><stop offset="0" stopColor="#ffd77a" stopOpacity=".55" /><stop offset="1" stopColor="#ffd77a" stopOpacity="0" /></radialGradient>
        <linearGradient id="dWall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#10141f" /><stop offset="1" stopColor="#1c2335" /></linearGradient>
        <linearGradient id="dFloor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#2b2f38" /><stop offset="1" stopColor="#1b1e24" /></linearGradient>
        <linearGradient id="dDesk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#2c3140" /><stop offset="1" stopColor="#1d212b" /></linearGradient>
        <linearGradient id="dBrass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#e2c06a" /><stop offset="1" stopColor="#a98330" /></linearGradient>
        <linearGradient id="beam" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff3cf" stopOpacity=".16" /><stop offset="1" stopColor="#fff3cf" stopOpacity="0" /></linearGradient>
      </defs>

      {/* hall */}
      <rect width="1000" height="600" fill="url(#dWall)" />
      {[60, 180, 820, 940].map((x) => <rect key={x} x={x - 3} y="0" width="6" height="340" fill="#23304d" />)}
      <rect y="336" width="1000" height="264" fill="url(#dFloor)" />
      <rect y="332" width="1000" height="6" fill="#c08a3e" opacity=".55" />
      {[372, 420, 480].map((y) => <line key={y} x1="0" x2="1000" y1={y} y2={y} stroke="#00000040" />)}
      {/* spotlights */}
      <path d="M150,0 L60,600 L280,600 Z" fill="url(#beam)" />
      <path d="M850,0 L720,600 L940,600 Z" fill="url(#beam)" />
      <path d="M500,0 L400,340 L600,340 Z" fill="url(#beam)" />

      {/* motion screen */}
      <g>
        <rect x="290" y="14" width="420" height="120" rx="4" fill="#0a0d14" stroke="#c08a3e" strokeWidth="1.5" />
        <text x="500" y="34" textAnchor="middle" className="screen-eyebrow">{system.court.name.toUpperCase()} · THE MOTION</text>
        {motion.map((line, i) => (
          <text key={i} x="500" y={64 + i * (fs + 6) - (motion.length - 1) * 4} textAnchor="middle" className="screen-motion" style={{ fontSize: fs }}>{line}</text>
        ))}
      </g>

      {/* moderator */}
      {person('judge')}
      <rect x="380" y="208" width="240" height="10" rx="2" fill="#3a4152" />
      <rect x="390" y="216" width="220" height="120" fill="url(#dDesk)" />
      <rect x="390" y="216" width="220" height="4" fill="#c08a3e" />
      <rect x="440" y="234" width="120" height="20" rx="2" fill="url(#dBrass)" />
      <text x="500" y="248" textAnchor="middle" className="plate">THE CHAIR</text>
      <text x="500" y="300" textAnchor="middle" className="seat-label">{roles.judge?.name.toUpperCase()}</text>

      {/* timekeeper */}
      {person('clerk')}
      <rect x="200" y="262" width="150" height="10" rx="2" fill="#3a4152" />
      <rect x="208" y="270" width="134" height="66" fill="url(#dDesk)" />
      <rect x="244" y="282" width="62" height="24" rx="3" fill="#0a0d14" stroke="#3a4152" />
      <text x="275" y="300" textAnchor="middle" className={speaker ? 'clock running' : 'clock'}>{speaker ? '02:59' : '03:00'}</text>
      <text x="275" y="326" textAnchor="middle" className="seat-label">TIMEKEEPER</text>

      {/* adjudication panel */}
      {PANELISTS.map((p, i) => <g key={i} style={t(p.pos)}><Character look={p.look} /></g>)}
      {person('jury')}
      <rect x="800" y="300" width="200" height="10" rx="2" fill="#3a4152" />
      <rect x="806" y="308" width="194" height="40" fill="url(#dDesk)" />
      {[836, 892, 948].map((x) => <rect key={x} x={x} y="296" width="22" height="14" fill="#f1ede3" transform={`rotate(-6 ${x + 11} 303)`} />)}
      <text x="903" y="334" textAnchor="middle" className="seat-label">PANEL</text>

      {/* experts sit with their team until called to the lectern */}
      {person('plaintiff_witness')}
      {person('defense_witness')}

      {/* expert lectern */}
      <path d="M688,282 L756,282 L748,350 L696,350 Z" fill="url(#dDesk)" stroke="#c08a3e" strokeWidth="1" />
      <rect x="684" y="276" width="76" height="8" rx="2" fill="#3a4152" />
      <path d="M736,276 L730,250" stroke="#bbb" strokeWidth="1.6" />
      <ellipse cx="729" cy="248" rx="3" ry="5" fill="#2a2a2a" />
      <text x="722" y="322" textAnchor="middle" className="seat-label">EXPERT</text>

      {/* team desks */}
      {person('plaintiff_counsel')}
      {person('defense_counsel')}
      {[{ x: 50, label: caseFile.sides.plaintiff, c: '#23477a' }, { x: 590, label: caseFile.sides.defendant, c: '#8a2433' }].map((tb) => (
        <g key={tb.x}>
          <path d={`M${tb.x + 12},478 L${tb.x + 348},478 L${tb.x + 360},494 L${tb.x},494Z`} fill="#3a4152" />
          <rect x={tb.x + 4} y="494" width="352" height="58" fill={tb.c} />
          <rect x={tb.x + 4} y="494" width="352" height="5" fill="#00000040" />
          <rect x={tb.x + 120} y="510" width="120" height="20" rx="2" fill="url(#dBrass)" />
          <text x={tb.x + 180} y="524" textAnchor="middle" className="plate">{tb.label.toUpperCase()}</text>
          <rect x={tb.x + 60} y="470" width="46" height="10" fill="#e9e4d8" transform={`rotate(-3 ${tb.x + 83} 475)`} />
          <rect x={tb.x + 260} y="466" width="10" height="14" rx="2" fill="#cfd6e4" opacity=".8" />
        </g>
      ))}

      {/* audience */}
      <rect x="0" y="566" width="1000" height="34" fill="#0d1017" />
      {AUDIENCE.map((a, i) => (
        <g key={i} fill="#1b2130">
          <circle cx={a.x} cy={a.y - 22} r="9" />
          <path d={`M${a.x - 16},${a.y + 6} C${a.x - 16},${a.y - 12} ${a.x + 16},${a.y - 12} ${a.x + 16},${a.y + 6}Z`} />
        </g>
      ))}

      {verdict && (
        <g className="verdict-card">
          <rect x="270" y="380" width="460" height="86" rx="3" fill="#0a0d14" opacity=".95" />
          <rect x="276" y="386" width="448" height="74" rx="2" fill="none" stroke="#c9a04a" strokeWidth="1.2" />
          <text x="500" y="414" textAnchor="middle" className="verdict-eyebrow">{system.verdict_eyebrow}</text>
          <text x="500" y="446" textAnchor="middle" className="verdict-text">{verdict}</text>
        </g>
      )}
    </svg>
  );
}
