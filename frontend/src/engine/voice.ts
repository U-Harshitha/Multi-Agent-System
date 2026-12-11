// Per-role voices. Uses Claude's voices inside a claude.ai artifact (the `tts` capability),
// and the browser's built-in speech synthesis everywhere else.

export interface VoiceEngine {
  kind: 'claude' | 'browser' | 'none';
  speak(text: string, roleId: string, systemId: string): Promise<void>;
  stop(): void;
}

const CLAUDE_VOICE: Record<string, string> = {
  judge: 'rounded', clerk: 'glassy', plaintiff_counsel: 'airy', defense_counsel: 'glassy',
  plaintiff_witness: 'buttery', defense_witness: 'rounded', jury: 'buttery',
};
// pitch / rate per role so voices stay distinct even when the browser has only one voice
const BROWSER_TONE: Record<string, { pitch: number; rate: number; slot: number }> = {
  judge: { pitch: 0.82, rate: 0.9, slot: 0 }, clerk: { pitch: 1.05, rate: 1.0, slot: 3 },
  plaintiff_counsel: { pitch: 1.1, rate: 1.0, slot: 1 }, defense_counsel: { pitch: 0.92, rate: 0.98, slot: 2 },
  plaintiff_witness: { pitch: 1.18, rate: 0.96, slot: 4 }, defense_witness: { pitch: 0.98, rate: 0.95, slot: 5 },
  jury: { pitch: 1.0, rate: 0.95, slot: 6 },
};

export async function createVoice(): Promise<VoiceEngine> {
  const c = (window as any).claude;
  if (c?.use) {
    try {
      const tts = await c.use('tts');
      if (tts) {
        return {
          kind: 'claude',
          async speak(text, roleId) {
            try { await tts.speak(text.slice(0, 1900), { voice: CLAUDE_VOICE[roleId] || 'buttery' }); } catch { /* stopped or unavailable */ }
          },
          stop() { try { tts.stop(); } catch { /* ignore */ } },
        };
      }
    } catch { /* fall through */ }
  }
  const synth: SpeechSynthesis | undefined = (window as any).speechSynthesis;
  if (!synth) return { kind: 'none', async speak() {}, stop() {} };
  const voicesFor = (systemId: string) => {
    const all = synth.getVoices().filter((v) => v.lang?.toLowerCase().startsWith('en'));
    const pref = systemId === 'india' ? ['en-in'] : ['en-us', 'en-gb'];
    const preferred = all.filter((v) => pref.some((p) => v.lang.toLowerCase() === p));
    return preferred.length >= 2 ? preferred : all;
  };
  let stopped = false;
  return {
    kind: 'browser',
    async speak(text, roleId, systemId) {
      // Speak sentence by sentence: Chrome cuts long utterances off, and some engines never
      // fire onend, so each chunk also has a safety timeout.
      const tone = BROWSER_TONE[roleId] || { pitch: 1, rate: 1, slot: 0 };
      const vs = voicesFor(systemId);
      const chunks = text.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) || [text];
      stopped = false;
      for (const chunk of chunks) {
        if (stopped) return;
        await new Promise<void>((resolve) => {
          const u = new SpeechSynthesisUtterance(chunk.trim());
          if (vs.length) u.voice = vs[tone.slot % vs.length];
          u.pitch = tone.pitch; u.rate = tone.rate;
          const guard = setTimeout(resolve, 2500 + chunk.split(/\s+/).length * 600);
          u.onend = () => { clearTimeout(guard); resolve(); };
          u.onerror = () => { clearTimeout(guard); resolve(); };
          synth.speak(u);
        });
      }
    },
    stop() { stopped = true; synth.cancel(); },
  };
}

let ctx: AudioContext | null = null;
/** A short synthesised gavel knock (two strikes). */
export function gavelSound(strikes = 2) {
  try {
    ctx = ctx || new AudioContext();
    const now = ctx.currentTime;
    for (let i = 0; i < strikes; i++) {
      const t = now + i * 0.32;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(190, t);
      osc.frequency.exponentialRampToValueAtTime(70, t + 0.12);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.7, t + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t); osc.stop(t + 0.2);
      const buf = ctx.createBuffer(1, ctx.sampleRate * 0.05, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let j = 0; j < data.length; j++) data[j] = (Math.random() * 2 - 1) * Math.exp(-j / (data.length / 6));
      const noise = ctx.createBufferSource();
      const ng = ctx.createGain();
      ng.gain.value = 0.35;
      noise.buffer = buf;
      noise.connect(ng).connect(ctx.destination);
      noise.start(t);
    }
  } catch { /* audio unavailable */ }
}

/** A small chime for the debate chair (the courtroom uses the gavel). */
export function bellSound(rings = 1) {
  try {
    ctx = ctx || new AudioContext();
    const now = ctx.currentTime;
    for (let i = 0; i < rings; i++) {
      const t = now + i * 0.45;
      for (const [f, g] of [[1320, 0.25], [2640, 0.08]] as const) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, t);
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(g, t + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t); osc.stop(t + 1.25);
      }
    }
  } catch { /* audio unavailable */ }
}
