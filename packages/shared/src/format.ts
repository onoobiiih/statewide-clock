import type { Lang } from './types';

const LOCALE: Record<Lang, string> = { en: 'en-US', pt: 'pt-BR', es: 'es-US' };
export const DEFAULT_TZ = 'America/New_York';

export function formatTime(iso: string | Date | null | undefined, lang: Lang, tz = DEFAULT_TZ) {
  if (!iso) return '—';
  return new Intl.DateTimeFormat(LOCALE[lang], { hour: 'numeric', minute: '2-digit', timeZone: tz }).format(new Date(iso));
}

export function formatDate(iso: string | Date | null | undefined, lang: Lang, tz = DEFAULT_TZ, withWeekday = false) {
  if (!iso) return '—';
  const d = typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(iso + 'T12:00:00Z') : new Date(iso);
  return new Intl.DateTimeFormat(LOCALE[lang], {
    weekday: withWeekday ? 'short' : undefined, month: 'short', day: 'numeric', year: 'numeric',
    timeZone: typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? 'UTC' : tz,
  }).format(d);
}

export function formatDateTime(iso: string | Date | null | undefined, lang: Lang, tz = DEFAULT_TZ) {
  if (!iso) return '—';
  return `${formatDate(iso, lang, tz)} ${formatTime(iso, lang, tz)}`;
}

/** YYYY-MM-DD of an instant in a time zone */
export function localDate(d: Date = new Date(), tz = DEFAULT_TZ) {
  return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: tz }).format(d);
}

export function addDays(date: string, n: number) {
  const d = new Date(date + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function startOfMonth(date: string) { return date.slice(0, 8) + '01'; }

/** "7h 05m" */
export function formatMinutes(minutes: number) {
  const m = Math.max(0, Math.round(minutes));
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

/** "07:05:09" for running timers */
export function formatClock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

export function formatHours(h: number) { return `${(Math.round(h * 100) / 100).toFixed(2)} h`; }

export function formatUSD(v: number) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(v || 0);
}

export function formatDistance(m: number | null | undefined) {
  if (m == null) return '—';
  if (m < 1000) return `${Math.round(m)} m`;
  return `${(m / 1000).toFixed(1)} km (${(m / 1609.344).toFixed(1)} mi)`;
}

/** Combines a local date (YYYY-MM-DD) and time (HH:MM) in a time zone into an ISO instant. */
export function zonedToIso(date: string, time: string, tz = DEFAULT_TZ) {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  // offset of tz at that instant
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(new Date(guess));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
  const offset = asUtc - guess;
  return new Date(guess - offset).toISOString();
}

export function haversine(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371008.8;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function siteAddress(s: { house_number?: string | null; street?: string | null; city?: string | null; state?: string | null; zip_code?: string | null }) {
  const line1 = [s.house_number, s.street].filter(Boolean).join(' ');
  const line2 = [s.city, [s.state, s.zip_code].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return [line1, line2].filter(Boolean).join(', ');
}
