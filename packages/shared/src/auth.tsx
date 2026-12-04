import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session } from '@supabase/supabase-js';
import { supabase, loginToEmail } from './supabase';
import { useTheme } from './theme';
import { useI18n } from './i18n';
import type { Company, MemberRole, Membership, Permission, Profile } from './types';

export type AppKind = 'admin' | 'employee';
export type CompanyMembership = Membership & { company: Company };

const DEFAULT_PERMS: Record<MemberRole, Partial<Record<Permission, boolean>>> = {
  owner: { 'employees.manage': true, 'sites.manage': true, 'timesheets.approve': true, 'reports.view': true, 'payroll.view': true, 'map.view': true, 'branding.manage': true, 'settings.manage': true, 'billing.manage': true },
  admin: { 'employees.manage': true, 'sites.manage': true, 'timesheets.approve': true, 'reports.view': true, 'payroll.view': true, 'map.view': true, 'branding.manage': true, 'settings.manage': true },
  manager: { 'employees.manage': true, 'sites.manage': true, 'timesheets.approve': true, 'reports.view': true, 'payroll.view': true, 'map.view': true },
  supervisor: { 'timesheets.approve': true, 'reports.view': true, 'map.view': true },
  employee: {},
};
export const STAFF_ROLES: MemberRole[] = ['owner', 'admin', 'manager', 'supervisor'];
export const ALL_PERMISSIONS: Permission[] = ['employees.manage', 'sites.manage', 'timesheets.approve', 'reports.view',
  'payroll.view', 'map.view', 'branding.manage', 'settings.manage', 'billing.manage'];

/** Client mirror of the server rule (the database enforces it; this only shapes the UI). */
export function hasPermission(m: Pick<Membership, 'role' | 'permissions'> | null | undefined, perm: Permission) {
  if (!m) return false;
  if ((m.role === 'owner') || (m.role === 'admin' && perm !== 'billing.manage')) return true;
  return m.permissions?.[perm] ?? DEFAULT_PERMS[m.role]?.[perm] ?? false;
}
export const defaultPermissions = (role: MemberRole) => DEFAULT_PERMS[role];

interface AuthCtx {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  memberships: CompanyMembership[];
  membership: CompanyMembership | null;
  company: Company | null;
  companyId: string | null;
  isPlatformAdmin: boolean;
  isStaff: boolean;
  can: (perm: Permission) => boolean;
  switchCompany: (companyId: string | null) => void;
  signIn: (identifier: string, password: string, companyCode?: string | null, remember?: boolean) => Promise<{ error?: string }>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
  changePassword: (pw: string) => Promise<{ error?: string }>;
}

const Ctx = createContext<AuthCtx>(null as any);
const CURRENT = 'onoobi.company';
const REMEMBER = 'onoobi.remember';
export const LAST_CODE = 'onoobi.lastCompanyCode';

/**
 * Loads the person, their memberships (one per company) and the selected company.
 * - Employee app: any active membership.
 * - Admin app: owner/admin/manager/supervisor membership, or ONOOBI platform admin.
 * The selected company's branding is applied to the whole UI immediately.
 */
export function AuthProvider({ app, children }: { app: AppKind; children: React.ReactNode }) {
  const { setBrand } = useTheme();
  const { setLang } = useI18n();
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [memberships, setMemberships] = useState<CompanyMembership[]>([]);
  const [isPlatformAdmin, setPlatformAdmin] = useState(false);
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (s: Session | null): Promise<string | undefined> => {
    if (!s) { setProfile(null); setMemberships([]); setPlatformAdmin(false); return; }
    const [p, m, pa] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', s.user.id).maybeSingle(),
      supabase.from('memberships').select('*, company:companies(*)').eq('user_id', s.user.id),
      supabase.from('platform_admins').select('user_id').eq('user_id', s.user.id).maybeSingle(),
    ]);
    if (!p.data) { await supabase.auth.signOut(); return 'profile_missing'; }
    const all = ((m.data ?? []) as CompanyMembership[]).filter((x) => x.company);
    const platform = !!pa.data;
    const usable = all.filter((x) => x.status === 'active' && x.company.status !== 'rejected'
      && (app === 'employee' ? x.company.status !== 'pending' : STAFF_ROLES.includes(x.role)));
    if (!usable.length && !(app === 'admin' && platform)) {
      await supabase.auth.signOut();
      setProfile(null); setMemberships([]);
      if (all.some((x) => x.status !== 'active')) return 'account_disabled';
      if (all.some((x) => x.company.status === 'pending') && app === 'employee') return 'company_pending';
      return app === 'admin' ? 'wrong_app' : 'no_company_access';
    }
    setProfile(p.data as Profile);
    if (p.data.language) setLang(p.data.language);  // the person's saved language follows them to any device
    setMemberships(usable);
    setPlatformAdmin(platform);
    const saved = await AsyncStorage.getItem(CURRENT).catch(() => null);
    setCompanyId((cur) => {
      const want = cur ?? saved;
      return usable.find((x) => x.company_id === want)?.company_id ?? usable[0]?.company_id ?? null;
    });
  }, [app, setLang]);

  useEffect(() => {
    (async () => {
      const remember = await AsyncStorage.getItem(REMEMBER).catch(() => null);
      let { data } = await supabase.auth.getSession();
      if (remember === '0' && data.session) { await supabase.auth.signOut(); data = { session: null } as any; }
      setSession(data.session);
      await load(data.session);
      setLoading(false);
    })();
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'SIGNED_OUT') { setProfile(null); setMemberships([]); setPlatformAdmin(false); }
      if (event === 'SIGNED_IN' && s) load(s);  // activation links (web) sign in through the URL
    });
    return () => sub.subscription.unsubscribe();
  }, [load]);

  // Live: membership/role/status changes and company branding updates reach every user at once
  // keyed by the user id (not the session object, which changes on every token refresh / tab refocus);
  // a unique channel name avoids re-using a channel that is still closing
  const uid = session?.user.id;
  useEffect(() => {
    if (!session || !uid) return;
    const ch = supabase.channel(`me-${uid}-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes' as any, { event: '*', schema: 'public', table: 'memberships', filter: `user_id=eq.${session.user.id}` }, () => load(session))
      .on('postgres_changes' as any, { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${session.user.id}` }, () => load(session))
      .on('postgres_changes' as any, { event: 'UPDATE', schema: 'public', table: 'companies' }, () => load(session))
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [uid, load]);

  const membership = memberships.find((m) => m.company_id === companyId) ?? null;
  const company = membership?.company ?? null;

  useEffect(() => { setBrand(company?.branding ?? null); }, [company?.id, JSON.stringify(company?.branding ?? {})]);

  const switchCompany = (id: string | null) => {
    setCompanyId(id);
    if (id) AsyncStorage.setItem(CURRENT, id).catch(() => {}); else AsyncStorage.removeItem(CURRENT).catch(() => {});
  };

  const signIn = async (identifier: string, password: string, companyCode?: string | null, remember = true) => {
    const email = loginToEmail(identifier, companyCode);
    if (!email) return { error: 'company_code_required' };
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return { error: error.message.toLowerCase().includes('invalid') ? 'invalid_credentials' : error.message };
    const err = await load(data.session);
    if (err) return { error: err };
    setSession(data.session);
    await AsyncStorage.setItem(REMEMBER, remember ? '1' : '0').catch(() => {});
    if (companyCode) await AsyncStorage.setItem(LAST_CODE, companyCode.trim().toUpperCase()).catch(() => {});
    return {};
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    setProfile(null); setSession(null); setMemberships([]); setPlatformAdmin(false); setBrand(null);
  };

  const changePassword = async (pw: string) => {
    if (pw.length < 8 || !/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return { error: 'password_too_weak' };
    const { error } = await supabase.auth.updateUser({ password: pw });
    if (error) return { error: error.message };
    await supabase.rpc('password_changed');
    await load(session);
    return {};
  };

  const value = useMemo<AuthCtx>(() => ({
    session, profile, loading, memberships, membership, company, companyId, isPlatformAdmin,
    isStaff: !!membership && STAFF_ROLES.includes(membership.role),
    can: (perm) => hasPermission(membership, perm),
    switchCompany, signIn, signOut, changePassword, refresh: () => load(session).then(() => {}),
  }), [session, profile, loading, memberships, membership, company, companyId, isPlatformAdmin]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
