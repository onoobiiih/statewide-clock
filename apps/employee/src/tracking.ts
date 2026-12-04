// Background location while clocked in — and ONLY while clocked in.
// The OS shows a persistent indicator/notification so the employee always knows tracking is on.
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { supabase, secureStorage } from '@statewide/shared';

export const LOCATION_TASK = 'statewide-location-task';
const PING_BUFFER = 'sw.queue.pings';

type Point = { lat: number; lng: number; accuracy: number | null; mocked: boolean; t: string };

async function readBuffer(): Promise<Point[]> {
  try { return JSON.parse((await secureStorage.getItem(PING_BUFFER)) ?? '[]'); } catch { return []; }
}
async function writeBuffer(points: Point[]) {
  // keep at most ~12h of 1-minute pings
  await secureStorage.setItem(PING_BUFFER, JSON.stringify(points.slice(-720)));
}

export async function sendPoints(points: Point[]) {
  const buffered = await readBuffer();
  const all = [...buffered, ...points];
  if (!all.length) return;
  const { data, error } = await supabase.rpc('report_locations', { p_points: all });
  if (error) { await writeBuffer(all); return; }   // offline → keep for later
  await secureStorage.removeItem(PING_BUFFER);
  if (data?.stop_tracking) await stopTracking();   // shift closed on the server
}

TaskManager.defineTask(LOCATION_TASK, async ({ data, error }: any) => {
  if (error || !data) return;
  const locations = (data.locations ?? []) as Location.LocationObject[];
  const points: Point[] = locations.map((l) => ({
    lat: l.coords.latitude,
    lng: l.coords.longitude,
    accuracy: l.coords.accuracy ?? null,
    mocked: !!(l as any).mocked,
    t: new Date(l.timestamp).toISOString(),
  }));
  try { await sendPoints(points); } catch { await writeBuffer([...(await readBuffer()), ...points]); }
});

export async function startTracking(intervalSeconds: number, notifTitle: string, notifBody: string) {
  const fg = await Location.getForegroundPermissionsAsync();
  if (fg.status !== 'granted') return false;
  let bg = await Location.getBackgroundPermissionsAsync();
  if (bg.status !== 'granted') bg = await Location.requestBackgroundPermissionsAsync();
  if (bg.status !== 'granted') return false; // foreground updates from the Home screen still work
  if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false)) return true;
  await Location.startLocationUpdatesAsync(LOCATION_TASK, {
    accuracy: Location.Accuracy.High,
    timeInterval: Math.max(15, intervalSeconds) * 1000,
    distanceInterval: 20,
    deferredUpdatesInterval: Math.max(15, intervalSeconds) * 1000,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
    activityType: Location.ActivityType.Other,
    foregroundService: { notificationTitle: notifTitle, notificationBody: notifBody, notificationColor: '#D7262E', killServiceOnDestroy: false },
  });
  return true;
}

export async function stopTracking() {
  try {
    if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK)) await Location.stopLocationUpdatesAsync(LOCATION_TASK);
  } catch { /* not running */ }
}

export async function isTracking() {
  return Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false);
}
