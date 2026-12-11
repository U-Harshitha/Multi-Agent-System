// Per-visitor conveniences (pace, last case, custom cases). Storage can be blocked or
// cleared, so every access is guarded and the app works without it.
const PREFIX = 'mootcourt:';

export function load<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    return raw == null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function save(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch { /* storage unavailable or full */ }
}
