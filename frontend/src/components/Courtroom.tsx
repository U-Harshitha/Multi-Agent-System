import type { CaseFile, LegalSystem, Look, Role } from '../types';
import { Character } from './Character';

type Pos = { x: number; y: number; s: number };

const SEATS: Record<string, Pos> = {
  judge: { x: 500, y: 178, s: 1.3 },
  clerk: { x: 275, y: 246, s: 1 },
  plaintiff_counsel: { x: 170, y: 442, s: 1.25 },
  defense_counsel: { x: 830, y: 442, s: 1.25 },
  plaintiff_witness: { x: 305, y: 448, s: 1.15 },
  defense_witness: { x: 695, y: 448, s: 1.15 },
  jury: { x: 903, y: 276, s: 0.95 },
};
const STAND: Pos = { x: 722, y: 236, s: 1.1 };

const JURORS: { pos: Pos; look: Look }[] = [
  { pos: { x: 840, y: 226, s: 0.9 }, look: { skin: '#e2b590', hair: '#6b4426', hairStyle: 'long', outfit: '#6e7f5c', accent: '#e9eadf' } },
  { pos: { x: 895, y: 226, s: 0.9 }, look: { skin: '#8d5b3e', hair: '#151110', hairStyle: 'crop', outfit: '#4f5f7a', accent: '#e6e9ef' } },
  { pos: { x: 950, y: 226, s: 0.9 }, look: { skin: '#f1cfb4', hair: '#b8b2aa', hairStyle: 'short', outfit: '#8a6a45', accent: '#efe8dc' } },
  { pos: { x: 848, y: 276, s: 0.95 }, look: { skin: '#c99473', hair: '#2e1d15', hairStyle: 'bun', outfit: '#9a5a4a', accent: '#f0e4e0' } },
  { pos: { x: 958, y: 276, s: 0.95 }, look: { skin: '#a77455', hair: '#2a2321', hairStyle: 'short', outfit: '#3f6b6a', accent: '#e1ecea' } },
];

const t = (p: Pos, lift = 0) => ({ transform: `translate(${p.x}px, ${p.y - lift}px) scale(${p.s})` });

export function Courtroom(props: {
  roles: Record<string, Role>; caseFile: CaseFile; speaker: string | null; onStand: string | null;
  gavel: number; verdict: string | null; system: LegalSystem & { id: string };
}) {
  const { roles, caseFile, speaker, onStand, gavel, verdict, system } = props;
  const courtName = system.court.name;
  const india = system.id === 'india';
  const posOf = (rid: string) => (onStand === rid ? STAND : SEATS[rid]);
  const lift = (rid: string) => (speaker === rid && rid.endsWith('counsel') ? 24 : 0);
  const person = (rid: string) => roles[rid] && (
    <g className="mover" style={t(posOf(rid), lift(rid))}>
      <Character look={roles[rid].look} speaking={speaker === rid} robe={rid === 'judge'} />
    </g>
  );

  return (
    <svg className="scene" viewBox="0 0 1000 600" role="img" aria-label={`Courtroom: ${caseFile.title}`}>
      <defs>
        <radialGradient id="halo"><stop offset="0" stopColor="#ffd77a" stopOpacity=".55" /><stop offset="1" stopColor="#ffd77a" stopOpacity="0" /></radialGradient>
        <linearGradient id="wood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#7a4e30" /><stop offset="1" stopColor="#5a371f" /></linearGradient>
        <linearGradient id="woodDark" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#5b3a24" /><stop offset="1" stopColor="#3f2716" /></linearGradient>
        <linearGradient id="floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#8a6446" /><stop offset="1" stopColor="#6e4c33" /></linearGradient>
        <linearGradient id="wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#3b4a43" /><stop offset="1" stopColor="#4a5a52" /></linearGradient>
        <linearGradient id="brass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#e2c06a" /><stop offset="1" stopColor="#a98330" /></linearGradient>
      </defs>

      {/* back wall + wainscot */}
      <rect width="1000" height="362" fill="url(#wall)" />
      <rect y="34" width="1000" height="6" fill="#2f3b35" />
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <rect key={i} x={20 + i * 125} y="60" width="105" height="150" rx="2" fill="none" stroke="#35433c" strokeWidth="3" />)}
      <rect y="228" width="1000" height="134" fill="url(#woodDark)" />
      <rect y="224" width="1000" height="8" fill="#7a5233" />
      {/* floor */}
      <rect y="360" width="1000" height="240" fill="url(#floor)" />
      {[392, 428, 470, 518, 572].map((y, i) => <line key={y} x1="0" x2="1000" y1={y} y2={y} stroke="#5e412b" strokeWidth={1 + i * 0.4} opacity=".5" />)}
      {Array.from({ length: 18 }, (_, i) => <line key={i} x1={i * 60 + ((i % 2) * 30)} x2={i * 60 + ((i % 2) * 30) - 8} y1="360" y2="600" stroke="#5e412b" strokeWidth="1" opacity=".25" />)}

      {/* seal + flags */}
      <g transform="translate(500 92)">
        <circle r="50" fill="url(#brass)" />
        <circle r="42" fill="#2c3a33" />
        <circle r="36" fill="none" stroke="#c9a24a" strokeWidth="1.5" strokeDasharray="2 4" />
        <g stroke="#e0bd62" strokeWidth="2.4" fill="none" strokeLinecap="round">
          <path d="M0,-22 L0,20 M-14,20 L14,20 M-22,-12 L22,-12" />
          <path d="M-22,-12 L-30,6 M-22,-12 L-14,6 M22,-12 L14,6 M22,-12 L30,6" strokeWidth="1.4" />
          <path d="M-31,6 Q-22,14 -13,6 Z M13,6 Q22,14 31,6 Z" fill="#e0bd62" />
        </g>
      </g>
      <text x="500" y="24" textAnchor="middle" className="scene-caption">{courtName.toUpperCase()}</text>
      {india && (
        <g transform="translate(180 118)">
          <circle r="30" fill="#efe9dc" stroke="#7a5233" strokeWidth="5" />
          {Array.from({ length: 12 }, (_, i) => <rect key={i} x="-1" y="-26" width="2" height="5" fill="#3a2a1c" transform={`rotate(${i * 30})`} />)}
          <path d="M0,0 L0,-17 M0,0 L12,6" stroke="#1d1a16" strokeWidth="2.4" strokeLinecap="round" />
        </g>
      )}
      {!india && [350, 650].map((x, i) => (
        <g key={x}>
          <line x1={x} x2={x} y1="30" y2="226" stroke="url(#brass)" strokeWidth="4" />
          <circle cx={x} cy="28" r="5" fill="url(#brass)" />
          <path d={i ? `M${x},40 C${x - 28},48 ${x - 34},38 ${x - 62},46 L${x - 62},108 C${x - 34},100 ${x - 28},110 ${x},102Z` : `M${x},40 C${x + 28},48 ${x + 34},38 ${x + 62},46 L${x + 62},108 C${x + 34},100 ${x + 28},110 ${x},102Z`}
            fill={i ? '#6f2433' : '#23406a'} />
          <circle cx={i ? x - 31 : x + 31} cy="73" r="9" fill="none" stroke="#d6b45c" strokeWidth="2" />
        </g>
      ))}

      {/* judge and bench */}
      {person('judge')}
      <rect x="350" y="206" width="300" height="14" rx="2" fill="#8a5a38" />
      <rect x="360" y="218" width="280" height="144" fill="url(#wood)" />
      {[0, 1, 2].map((i) => <rect key={i} x={378 + i * 88} y="262" width="72" height="84" rx="2" fill="none" stroke="#4a2e1b" strokeWidth="2.5" />)}
      <rect x="440" y="230" width="120" height="20" rx="2" fill="url(#brass)" />
      <text x="500" y="244" textAnchor="middle" className="plate">{roles.judge?.name}</text>
      {india && <text x="500" y="300" textAnchor="middle" className="seat-label">{roles.judge?.title.toUpperCase()}</text>}
      <g transform="translate(600 204)">
        <rect x="-14" y="-2" width="28" height="5" rx="2" fill="#3d2414" />
        <g key={gavel} className={gavel ? 'gavel strike' : 'gavel'}>
          <rect x="-3" y="-26" width="5" height="24" rx="2" fill="#6a3f22" transform="rotate(-35)" />
          <rect x="-14" y="-34" width="20" height="10" rx="3" fill="#4a2a15" transform="rotate(-35)" />
        </g>
      </g>

      {/* clerk */}
      {person('clerk')}
      <rect x="200" y="262" width="150" height="10" rx="2" fill="#8a5a38" />
      <rect x="208" y="270" width="134" height="92" fill="url(#wood)" />
      <rect x="226" y="254" width="34" height="9" fill="#efeae0" transform="rotate(-4 243 258)" />
      <text x="275" y="300" textAnchor="middle" className="seat-label">{india ? 'BENCH CLERK' : 'CLERK'}</text>

      {india ? (
        <g>
          {/* law reports shelf */}
          <rect x="812" y="150" width="176" height="212" fill="url(#woodDark)" stroke="#2f1d10" strokeWidth="3" />
          {[0, 1, 2].map((row) => (
            <g key={row}>
              <rect x="816" y={210 + row * 50} width="168" height="5" fill="#7a5233" />
              {Array.from({ length: 11 }, (_, i) => {
                const colors = ['#6d1f24', '#1f3a5c', '#2d4a35', '#6b5426', '#4a2335'];
                const h = 34 + ((i * 7 + row * 3) % 9);
                return <rect key={i} x={820 + i * 15} y={210 + row * 50 - h} width="13" height={h} fill={colors[(i + row) % 5]} />;
              })}
              <text x="900" y={204 + row * 50} textAnchor="middle" className="spine">{['SCC · AIR · ILR', 'BNS · BNSS · BSA', 'CPC · ICA · CPA'][row]}</text>
            </g>
          ))}
        </g>
      ) : (
        <>
          {JURORS.slice(0, 3).map((j, i) => <g key={i} style={t(j.pos)}><Character look={j.look} /></g>)}
          <rect x="805" y="252" width="195" height="10" fill="#7a5233" />
          {JURORS.slice(3).map((j, i) => <g key={i} style={t(j.pos)}><Character look={j.look} /></g>)}
          {person('jury')}
          <rect x="800" y="300" width="200" height="12" rx="2" fill="#8a5a38" />
          <rect x="806" y="310" width="194" height="52" fill="url(#wood)" />
          <text x="903" y="342" textAnchor="middle" className="seat-label">JURY</text>
        </>
      )}

      {/* witnesses (seated at counsel tables until called) */}
      {person('plaintiff_witness')}
      {person('defense_witness')}

      {/* witness stand */}
      <rect x="650" y="276" width="146" height="10" rx="2" fill="#8a5a38" />
      <rect x="658" y="284" width="130" height="78" fill="url(#wood)" />
      <path d="M760,282 L752,248" stroke="#2a2a2a" strokeWidth="2" />
      <ellipse cx="751" cy="246" rx="3" ry="5" fill="#2a2a2a" />
      <text x="723" y="330" textAnchor="middle" className="seat-label">{india ? 'WITNESS BOX' : 'WITNESS'}</text>

      {/* counsel */}
      {person('plaintiff_counsel')}
      {person('defense_counsel')}
      {[{ x: 50, label: caseFile.sides.plaintiff }, { x: 590, label: caseFile.sides.defendant }].map((tb) => (
        <g key={tb.x}>
          <path d={`M${tb.x + 12},478 L${tb.x + 348},478 L${tb.x + 360},496 L${tb.x},496Z`} fill="#8f5f3b" />
          <rect x={tb.x + 4} y="496" width="352" height="54" fill="url(#wood)" />
          <rect x={tb.x + 20} y="550" width="10" height="20" fill="#3f2716" />
          <rect x={tb.x + 330} y="550" width="10" height="20" fill="#3f2716" />
          <rect x={tb.x + 130} y="508" width="100" height="18" rx="2" fill="url(#brass)" />
          <text x={tb.x + 180} y="521" textAnchor="middle" className="plate">{tb.label.toUpperCase()}</text>
          <rect x={tb.x + 60} y="470" width="46" height="10" fill="#e9e4d8" transform={`rotate(-3 ${tb.x + 83} 475)`} />
          <rect x={tb.x + 250} y="468" width="38" height="12" fill="#2b2b2b" rx="2" />
        </g>
      ))}

      {/* gallery bar */}
      <rect x="0" y="566" width="1000" height="10" fill="#7a5233" />
      {Array.from({ length: 34 }, (_, i) => <rect key={i} x={6 + i * 30} y="576" width="7" height="24" rx="2" fill="#5a371f" />)}

      {verdict && (
        <g className="verdict-card">
          <rect x="270" y="380" width="460" height="86" rx="3" fill="#121418" opacity=".94" />
          <rect x="276" y="386" width="448" height="74" rx="2" fill="none" stroke="#c9a04a" strokeWidth="1.2" />
          <text x="500" y="414" textAnchor="middle" className="verdict-eyebrow">{system.verdict_eyebrow}</text>
          <text x="500" y="446" textAnchor="middle" className="verdict-text">{verdict}</text>
        </g>
      )}
    </svg>
  );
}

export const BUBBLE_SPOT: Record<string, string> = {
  judge: 'spot-judge', clerk: 'spot-clerk', plaintiff_counsel: 'spot-pc', defense_counsel: 'spot-dc',
  jury: 'spot-jury', witness: 'spot-witness',
};
