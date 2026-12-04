import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Banner, Body, Button, Card, Chip, Field, Label, Row, Screen, Segmented } from './ui';
import { Logo } from './Logo';
import { useTheme, spacing, ThemePref } from '../theme';
export { DateTimeField } from './DateTimeField';
import { useI18n, LANGS, errorText } from '../i18n';
import { useAuth } from '../auth';
import { supabase } from '../supabase';
import type { Lang } from '../types';

export function LoginScreen({ subtitle, identifierLabel, onForgot }: { subtitle: string; identifierLabel: string; onForgot?: (identifier: string) => Promise<void> }) {
  const { t } = useI18n();
  const { theme } = useTheme();
  const { signIn } = useAuth();
  const [id, setId] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const submit = async () => {
    setErr(null); setInfo(null);
    if (!id.trim() || !pw) { setErr(t('error.fill_required')); return; }
    setBusy(true);
    const r = await signIn(id, pw);
    setBusy(false);
    if (r.error) setErr(errorText(t, r.error));
  };

  return (
    <Screen>
      <View style={{ height: 40 }} />
      <Logo size={48} subtitle={subtitle} />
      <View style={{ height: 12 }} />
      <Card style={{ gap: spacing(4) }}>
        <Text style={{ fontSize: 22, fontWeight: '800', color: theme.text }}>{t('auth.welcome')}</Text>
        <Field label={identifierLabel} value={id} onChangeText={setId} autoCapitalize="none" autoCorrect={false}
          keyboardType="email-address" textContentType="username" autoComplete="username" />
        <Field label={t('auth.password')} value={pw} onChangeText={setPw} secureTextEntry textContentType="password"
          autoComplete="password" onSubmitEditing={submit} returnKeyType="go" />
        {err ? <Banner tone="danger" text={err} /> : null}
        {info ? <Banner tone="success" text={info} /> : null}
        <Button title={t('auth.sign_in')} onPress={submit} loading={busy} big icon="log-in-outline" />
        {onForgot ? (
          <Pressable onPress={async () => {
            if (!id.trim()) { setErr(t('auth.forgot_enter_login')); return; }
            await onForgot(id.trim());
            setErr(null); setInfo(t('auth.forgot_sent'));
          }}>
            <Text style={{ color: theme.primary, textAlign: 'center', fontWeight: '600' }}>{t('auth.forgot')}</Text>
          </Pressable>
        ) : null}
      </Card>
      <PreferencesCard compact />
      <Body muted style={{ textAlign: 'center', fontSize: 12 }}>StateWide Clock — Every Hour. Every Location. Under Control.</Body>
    </Screen>
  );
}

export function ChangePasswordScreen() {
  const { t } = useI18n();
  const { changePassword, signOut } = useAuth();
  const [a, setA] = useState(''); const [b, setB] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Screen>
      <Logo size={36} />
      <Card style={{ gap: spacing(3) }}>
        <Body bold style={{ fontSize: 20 }}>{t('auth.new_password_title')}</Body>
        <Body muted>{t('auth.new_password_hint')}</Body>
        <Field label={t('auth.new_password')} value={a} onChangeText={setA} secureTextEntry />
        <Field label={t('auth.confirm_password')} value={b} onChangeText={setB} secureTextEntry />
        {err ? <Banner tone="danger" text={err} /> : null}
        <Button title={t('common.save')} loading={busy} onPress={async () => {
          if (a !== b) { setErr(t('error.passwords_differ')); return; }
          setBusy(true); const r = await changePassword(a); setBusy(false);
          if (r.error) setErr(errorText(t, r.error));
        }} />
        <Button title={t('auth.sign_out')} variant="ghost" onPress={signOut} />
      </Card>
    </Screen>
  );
}

export function PreferencesCard({ compact }: { compact?: boolean }) {
  const { t, lang, setLang } = useI18n();
  const { pref, setPref } = useTheme();
  const { profile } = useAuth() ?? {};
  const changeLang = (l: Lang) => {
    setLang(l);
    if (profile) supabase.rpc('set_my_preferences', { p_language: l }).then(() => {});
  };
  return (
    <Card style={{ gap: spacing(3) }}>
      {!compact && <Label>{t('settings.preferences')}</Label>}
      <Row gap={2} style={{ flexWrap: 'wrap' }}>
        {LANGS.map((l) => <Chip key={l.code} label={l.label} selected={lang === l.code} onPress={() => changeLang(l.code)} />)}
      </Row>
      <Segmented<ThemePref> value={pref} onChange={setPref} options={[
        { value: 'system', label: t('settings.theme_system') },
        { value: 'light', label: t('settings.theme_light') },
        { value: 'dark', label: t('settings.theme_dark') },
      ]} />
    </Card>
  );
}
