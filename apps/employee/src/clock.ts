// Clock actions: GPS fix → (online) server RPC, or (offline) encrypted local queue.
import * as Location from 'expo-location';
import * as ImagePicker from 'expo-image-picker';
import NetInfo from '@react-native-community/netinfo';
import { supabase, secureStorage, newUuid, uploadImage, localDate, DEFAULT_TZ } from '@statewide/shared';
import type { ClockResult, EventType } from '@statewide/shared';

export interface Fix { lat: number; lng: number; accuracy: number | null; mocked: boolean; timestamp: number }

export interface QueuedEvent {
  client_uuid: string;
  company_id: string;
  type: EventType;
  site_id: string | null;
  lat: number | null; lng: number | null; accuracy: number | null; mocked: boolean;
  client_time: string;
  selfie_uri?: string | null;
}

export interface FailedEvent extends QueuedEvent { error: string }

const QUEUE = 'sw.queue.events';
const FAILED = 'sw.queue.failed';

async function read<T>(k: string): Promise<T[]> {
  try { return JSON.parse((await secureStorage.getItem(k)) ?? '[]'); } catch { return []; }
}
async function write(k: string, v: unknown[]) {
  if (!v.length) await secureStorage.removeItem(k);
  else await secureStorage.setItem(k, JSON.stringify(v));
}

export const getQueue = () => read<QueuedEvent>(QUEUE);
export const getFailed = () => read<FailedEvent>(FAILED);
export const clearFailed = () => write(FAILED, []);

export async function ensureLocationPermission() {
  const { status } = await Location.requestForegroundPermissionsAsync();
  return status === 'granted';
}

/** Best available fix within ~15 s. Tries to reach the requested accuracy. */
export async function getFix(targetAccuracy = 30): Promise<Fix> {
  const read = async (accuracy: Location.Accuracy) => {
    const timeout = new Promise<never>((_, rej) => setTimeout(() => rej(new Error('gps_timeout')), 15000));
    return Promise.race([Location.getCurrentPositionAsync({ accuracy }), timeout]);
  };
  let loc = await read(Location.Accuracy.High);
  if ((loc.coords.accuracy ?? 999) > targetAccuracy) {
    try { loc = await read(Location.Accuracy.BestForNavigation); } catch { /* keep first */ }
  }
  return {
    lat: loc.coords.latitude, lng: loc.coords.longitude, accuracy: loc.coords.accuracy ?? null,
    mocked: !!(loc as any).mocked, timestamp: loc.timestamp,
  };
}

export async function takeSelfie(): Promise<string | null> {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) return null;
  const r = await ImagePicker.launchCameraAsync({
    cameraType: ImagePicker.CameraType.front, quality: 0.5, allowsEditing: false, exif: false,
  });
  return r.canceled ? null : r.assets[0]?.uri ?? null;
}

function isNetworkError(e: any) {
  const m = String(e?.message ?? e ?? '').toLowerCase();
  return m.includes('network') || m.includes('fetch') || m.includes('timeout') || m.includes('failed to');
}

async function sendOnline(ev: QueuedEvent, uid: string, offline: boolean): Promise<ClockResult> {
  let selfiePath: string | null = null;
  if (ev.selfie_uri) {
    selfiePath = `${ev.company_id}/${uid}/${ev.client_uuid}.jpg`;
    await uploadImage('selfies', selfiePath, ev.selfie_uri);
  }
  const { data, error } = await supabase.rpc('clock_event', {
    p_company_id: ev.company_id,
    p_type: ev.type,
    p_site_id: ev.site_id,
    p_lat: ev.lat, p_lng: ev.lng, p_accuracy: ev.accuracy,
    p_is_mocked: ev.mocked,
    p_client_uuid: ev.client_uuid,
    p_client_time: ev.client_time,
    p_offline: offline,
    p_selfie_path: selfiePath,
  });
  if (error) throw error;
  return data as ClockResult;
}

/**
 * Performs a clock action. Returns the server result, or {ok:true, queued:true} when stored offline.
 */
export async function clockAction(opts: {
  uid: string; companyId: string; type: EventType; siteId: string | null; fix: Fix | null; selfieUri?: string | null;
}): Promise<ClockResult & { queued?: boolean }> {
  const ev: QueuedEvent = {
    client_uuid: newUuid(),
    company_id: opts.companyId,
    type: opts.type,
    site_id: opts.siteId,
    lat: opts.fix?.lat ?? null, lng: opts.fix?.lng ?? null, accuracy: opts.fix?.accuracy ?? null,
    mocked: opts.fix?.mocked ?? false,
    client_time: new Date().toISOString(),
    selfie_uri: opts.selfieUri ?? null,
  };

  const net = await NetInfo.fetch();
  const queue = await getQueue();
  // If anything is already queued, keep order: queue this one too and try to flush.
  if (net.isConnected === false || queue.length > 0) {
    await write(QUEUE, [...queue, ev]);
    if (net.isConnected !== false) await flushQueue(opts.uid);
    return { ok: true, queued: true };
  }
  try {
    return await sendOnline(ev, opts.uid, false);
  } catch (e) {
    if (isNetworkError(e)) {
      await write(QUEUE, [...(await getQueue()), ev]);
      return { ok: true, queued: true };
    }
    return { ok: false, error: (e as any)?.message ?? 'generic' };
  }
}

let flushing = false;
/**
 * Sends queued offline records in order. Records the server refuses are NOT discarded:
 * they are kept in a "failed" list and an automatic correction request is filed so the
 * hours are reviewed by an admin instead of being lost.
 */
export async function flushQueue(uid: string, tz: string = DEFAULT_TZ): Promise<{ sent: number; failed: number }> {
  if (flushing) return { sent: 0, failed: 0 };
  flushing = true;
  let sent = 0, failed = 0;
  try {
    let queue = await getQueue();
    while (queue.length) {
      const ev = queue[0]!;
      let r: ClockResult;
      try { r = await sendOnline(ev, uid, true); }
      catch (e) { if (isNetworkError(e)) break; r = { ok: false, error: (e as any)?.message ?? 'generic' }; }
      if (r.ok) sent++;
      else {
        failed++;
        await write(FAILED, [...(await getFailed()), { ...ev, error: r.error ?? 'generic' }]);
        await supabase.from('correction_requests').insert({
          company_id: ev.company_id,
          employee_id: uid,
          work_date: localDate(new Date(ev.client_time), tz),
          event_type: ev.type,
          requested_time: ev.client_time,
          site_id: ev.site_id,
          reason: `Offline record not accepted (${r.error}). Recorded on device at ${ev.client_time}.`,
          notes: ev.lat != null ? `GPS ${ev.lat.toFixed(6)}, ${ev.lng!.toFixed(6)} ±${Math.round(ev.accuracy ?? 0)}m` : 'No GPS fix',
        });
      }
      queue = queue.slice(1);
      await write(QUEUE, queue);
    }
  } finally { flushing = false; }
  return { sent, failed };
}
