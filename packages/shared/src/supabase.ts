import 'react-native-url-polyfill/auto';
import { AppState, Platform } from 'react-native';
import * as Crypto from 'expo-crypto';
import { createClient } from '@supabase/supabase-js';
import { secureStorage } from './storage';

export { secureStorage };

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
if (!url || !anonKey) {
  console.warn('ONOOBI Timesheet: set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in .env');
}

export const supabase = createClient(url ?? 'http://localhost', anonKey ?? 'missing', {
  auth: {
    storage: secureStorage,
    autoRefreshToken: true,
    persistSession: true,
    // web: activation links (magic links) land on /activate with the session in the URL
    detectSessionInUrl: Platform.OS === 'web',
    flowType: 'implicit',
  },
});

AppState.addEventListener('change', (state) => {
  if (state === 'active') supabase.auth.startAutoRefresh();
  else supabase.auth.stopAutoRefresh();
});

export const LOGIN_DOMAIN = process.env.EXPO_PUBLIC_EMPLOYEE_LOGIN_DOMAIN || 'employees.onoobi.app';

export const COMPANY_CODE_RE = /^[A-Z]{2,3}-[0-9]{5}$/;
export const normalizeCompanyCode = (code: string) => code.trim().toUpperCase().replace(/\s+/g, '');

/**
 * Employees without e-mail sign in with Company ID + username (user@sw-10482.employees.onoobi.app).
 * Anyone with a real e-mail (owners, admins, employees given an e-mail) signs in with it directly.
 */
/** "MarceloSW" → marcelosw@employees.onoobi.app ; real e-mails pass through. No Company ID needed. */
export function loginToEmail(identifier: string, _companyCode?: string | null) {
  const id = identifier.trim().toLowerCase().replace(/\s+/g, '');
  if (!id) return null;
  if (id.includes('@')) return id;
  return `${id}@${LOGIN_DOMAIN}`;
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
  const blob = await res.blob();
  const buf = await new Response(blob).arrayBuffer();
  const { error } = await supabase.storage.from(bucket).upload(path, buf, { contentType: blob.type || 'image/jpeg', upsert: true });
  if (error) throw error;
  return path;
}

export function newUuid() {
  return Crypto.randomUUID();
}
