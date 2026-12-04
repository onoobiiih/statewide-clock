// Web: browsers have no keychain. The session lives in localStorage of this origin (served over HTTPS),
// which is the standard for Supabase web apps; offline records are kept the same way.
const mem = new Map<string, string>();
const ls = (): Storage | null => { try { return typeof window !== 'undefined' ? window.localStorage : null; } catch { return null; } };

export const secureStorage = {
  async getItem(key: string) { return ls()?.getItem(key) ?? mem.get(key) ?? null; },
  async setItem(key: string, value: string) { try { ls()?.setItem(key, value); } catch { /* quota / private mode */ } mem.set(key, value); },
  async removeItem(key: string) { ls()?.removeItem(key); mem.delete(key); },
};
