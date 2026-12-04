import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase, loginToEmail } from './supabase';
import type { Profile, Role } from './types';

interface AuthCtx {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  signIn: (identifier: string, password: string) => Promise<{ error?: string }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  changePassword: (pw: string) => Promise<{ error?: string }>;
}

const Ctx = createContext<AuthCtx>(null as any);

/**
 * Each app passes the role it accepts. An employee cannot open the Admin app and vice-versa,
 * and inactive/blocked accounts are signed out immediately.
 */
export function AuthProvider({ role, children }: { role: Role; children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  const loadProfile = useCallback(async (s: Session | null): Promise<string | undefined> => {
    if (!s) { setProfile(null); return; }
    const { data, error } = await supabase.from('profiles').select('*').eq('id', s.user.id).single();
    if (error || !data) { await supabase.auth.signOut(); setProfile(null); return 'profile_missing'; }
    if (data.role !== role) { await supabase.auth.signOut(); setProfile(null); return 'wrong_app'; }
    if (!data.active || data.blocked) { await supabase.auth.signOut(); setProfile(null); return 'account_disabled'; }
    setProfile(data as Profile);
  }, [role]);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session);
      await loadProfile(data.session);
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'SIGNED_OUT') setProfile(null);
    });
    return () => sub.subscription.unsubscribe();
  }, [loadProfile]);

  // live updates to my own profile (e.g. admin blocks the account)
  useEffect(() => {
    if (!session) return;
    const ch = supabase.channel('me-' + session.user.id)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${session.user.id}` },
        () => { loadProfile(session); })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [session, loadProfile]);

  const signIn = async (identifier: string, password: string) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email: loginToEmail(identifier), password });
    if (error) return { error: error.message.toLowerCase().includes('invalid') ? 'invalid_credentials' : error.message };
    const err = await loadProfile(data.session);
    if (err) return { error: err };
    setSession(data.session);
    return {};
  };

  const signOut = async () => { await supabase.auth.signOut(); setProfile(null); setSession(null); };

  const changePassword = async (pw: string) => {
    if (pw.length < 8 || !/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return { error: 'password_too_weak' };
    const { error } = await supabase.auth.updateUser({ password: pw });
    if (error) return { error: error.message };
    await supabase.rpc('password_changed');
    await loadProfile(session);
    return {};
  };

  return (
    <Ctx.Provider value={{ session, profile, loading, signIn, signOut, changePassword, refreshProfile: () => loadProfile(session).then(() => {}) }}>
      {children}
    </Ctx.Provider>
  );
}

export const useAuth = () => useContext(Ctx);
