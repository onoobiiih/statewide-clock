import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { Banner, Body, Button, Card, Field, Logo, Screen, Signature, errorText, supabase, useAuth, useI18n, useTheme, spacing } from '@statewide/shared';

/** One-time creation of the first ONOOBI Super Admin (needs the setup code; closes itself afterwards). */
export default function Setup() {
  const { t, lang } = useI18n();
  const { theme } = useTheme();
  const { signIn } = useAuth();
  const [open, setOpen] = useState<boolean | null>(null);
  const [f, setF] = useState({ code: '', full_name: '', email: '', password: '', password2: '' });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));

  useEffect(() => {
    supabase.functions.invoke('platform-setup', { body: { check: true } }).then(({ data }) => setOpen(!!data?.open));
  }, []);

  const submit = async () => {
    setErr(null);
    if (f.password !== f.password2) return setErr(t('error.passwords_differ'));
    if (f.password.length < 10 || !/[A-Za-z]/.test(f.password) || !/\d/.test(f.password)) return setErr(t('setup.password_rule'));
    setBusy(true);
    const { data, error } = await supabase.functions.invoke('platform-setup', { body: { ...f, password2: undefined, language: lang } });
    let code = data?.error;
    if (error && !code) code = (await (error as any)?.context?.json?.().catch(() => null))?.error ?? error.message;
    if (code || !data?.ok) { setBusy(false); return setErr(errorText(t, code)); }
    const r = await signIn(f.email.trim(), f.password, null, true);
    setBusy(false);
    if (r.error) return setErr(errorText(t, r.error));
    router.replace('/platform');
  };

  return (
    <Screen>
      <View style={{ maxWidth: 480, width: '100%', alignSelf: 'center', gap: spacing(4), paddingTop: spacing(6) }}>
        <Logo size={30} />
        <Text style={{ fontSize: 26, fontWeight: '800', color: theme.text }}>ONOOBI Super Admin</Text>
        <Body muted>{t('setup.subtitle')}</Body>
        {open === false ? (
          <Banner tone="info" text={t('setup.closed')} />
        ) : (
          <Card style={{ gap: spacing(3) }}>
            <Field label={t('setup.code')} value={f.code} onChangeText={(v) => set('code', v.toUpperCase())} autoCapitalize="characters" autoCorrect={false} placeholder="XXXX-XXXX-XXXX" />
            <Field label={t('employees.full_name')} value={f.full_name} onChangeText={(v) => set('full_name', v)} />
            <Field label={t('auth.email')} value={f.email} onChangeText={(v) => set('email', v)} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
            <Field label={t('auth.new_password')} value={f.password} onChangeText={(v) => set('password', v)} secureTextEntry autoComplete="new-password" />
            <Field label={t('auth.confirm_password')} value={f.password2} onChangeText={(v) => set('password2', v)} secureTextEntry autoComplete="new-password" />
            <Body muted style={{ fontSize: 12 }}>{t('setup.password_rule')}</Body>
            {err && <Banner tone="danger" text={err} />}
            <Button title={t('setup.create')} big loading={busy} disabled={open !== true} onPress={submit} />
          </Card>
        )}
        <Button title={t('auth.sign_in')} variant="ghost" onPress={() => router.replace('/login')} />
        <Signature />
      </View>
    </Screen>
  );
}
