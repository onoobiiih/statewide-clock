// Web version: browsers cannot track in the background. While the employee is clocked in
// AND this page is open, the browser GPS is sent at the configured interval. If the tab is
// closed, the server raises the "GPS unavailable" alert after the configured minutes.
import { supabase, secureStorage } from '@statewide/shared';

export const LOCATION_TASK = 'statewide-location-web';
const PING_BUFFER = 'sw.queue.pings';

type Point = { lat: number; lng: number; accuracy: number | null; mocked: boolean; t: string };

let watchId: number | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let pending: Point[] = [];

async function readBuffer(): Promise<Point[]> {
  try { return JSON.parse((await secureStorage.getItem(PING_BUFFER)) ?? '[]'); } catch { return []; }
}

export async function sendPoints(points: Point[]) {
  const all = [...(await readBuffer()), ...points];
  if (!all.length) return;
  const { data, error } = await supabase.rpc('report_locations', { p_points: all });
  if (error) { await secureStorage.setItem(PING_BUFFER, JSON.stringify(all.slice(-720))); return; }
  await secureStorage.removeItem(PING_BUFFER);
  if (data?.stop_tracking) await stopTracking();
}

export async function startTracking(intervalSeconds: number, _title?: string, _body?: string) {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return false;
  if (watchId != null) return true;
  watchId = navigator.geolocation.watchPosition(
    (p) => {
      pending.push({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy ?? null, mocked: false, t: new Date(p.timestamp).toISOString() });
      if (pending.length > 30) pending = pending.slice(-30);
    },
    () => { /* permission denied or unavailable: server raises GPS alert */ },
    { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 },
  );
  timer = setInterval(() => {
    const last = pending[pending.length - 1];
    pending = [];
    if (last) sendPoints([last]).catch(() => {});
  }, Math.max(15, intervalSeconds) * 1000);
  return true;
}

export async function stopTracking() {
  if (watchId != null && typeof navigator !== 'undefined') navigator.geolocation.clearWatch(watchId);
  if (timer) clearInterval(timer);
  watchId = null; timer = null; pending = [];
}

export async function isTracking() { return watchId != null; }
