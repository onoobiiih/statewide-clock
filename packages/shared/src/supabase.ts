import 'react-native-url-polyfill/auto';
import { AppState } from 'react-native';
import * as Crypto from 'expo-crypto';
import { createClient } from '@supabase/supabase-js';
import { secureStorage } from './storage';

export { secureStorage };

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
if (!url || !anonKey) {
  console.warn('StateWide Clock: set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in .env');
}

export const supabase = createClient(url ?? 'http://localhost', anonKey ?? 'missing', {
  auth: {
    storage: secureStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

AppState.addEventListener('change', (state) => {
  if (state === 'active') supabase.auth.startAutoRefresh();
  else supabase.auth.stopAutoRefresh();
});

export const LOGIN_DOMAIN = process.env.EXPO_PUBLIC_EMPLOYEE_LOGIN_DOMAIN || 'employees.statewideclock.app';

/** Usernames become a synthetic e-mail; admins may sign in with their real e-mail. */
export function loginToEmail(identifier: string) {
  const id = identifier.trim().toLowerCase();
  return id.includes('@') ? id : `${id}@${LOGIN_DOMAIN}`;
}

/** Signed URL for a private storage object (avatars, site photos, selfies). */
const urlCache = new Map<string, { url: string; exp: number }>();
export async function signedUrl(bucket: string, path: string | null | undefined) {
  if (!path) return null;
  const k = bucket + '/' + path;
  const c = urlCache.get(k);
  if (c && c.exp > Date.now()) return c.url;
  const { data } = await supabase.storage.from(bucket).createSignedUrl(path, 3600);
  if (data?.signedUrl) urlCache.set(k, { url: data.signedUrl, exp: Date.now() + 50 * 60 * 1000 });
  return data?.signedUrl ?? null;
}

/** Upload a local file URI (from image picker / camera) to a storage bucket. */
export async function uploadImage(bucket: string, path: string, uri: string) {
  const res = await fetch(uri);
  const buf = await res.arrayBuffer();
  const { error } = await supabase.storage.from(bucket).upload(path, buf, { contentType: 'image/jpeg', upsert: true });
  if (error) throw error;
  return path;
}

export function newUuid() {
  return Crypto.randomUUID();
}
