import React, { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Pressable, Text, View } from 'react-native';
import { Banner, Body, Button, Card, Chip, Field, Label, Row, Screen, Segmented, Toggle } from './ui';
import { Logo, Signature } from './Logo';
import { useTheme, spacing, ThemePref, ONOOBI } from '../theme';
export { DateTimeField } from './DateTimeField';
import { useI18n, LANGS, errorText } from '../i18n';
import { useAuth, LAST_CODE } from '../auth';
import { supabase, COMPANY_CODE_RE, normalizeCompanyCode } from '../supabase';
import type { Lang } from '../types';

export function LoginScreen({ subtitle, askCompanyCode = true, onForgot, footer }: {
  subtitle: string;
  askCompanyCode?: boolean;                 // employees: Company ID + username; admins usually use e-mail
  onForgot?: (code: string, identifier: string) => Promise<void>;
  footer?: React.ReactNode;
}) {
  const { t, lang, setLang } = useI18n();
  const { theme } = useTheme();
  const { signIn } = useAuth();
  const [code, setCode] = useState('');
  const [id, setId] = useState('');
  const [pw, setPw] = useState('');
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const isEmail = id.includes('@');

  useEffect(() => { AsyncStorage.getItem(LAST_CODE).then((v) => v && setCode(v)).catch(() => {}); }, []);

  const submit = async () => {
    setErr(null); setInfo(null);
    if (!id.trim() || !pw) { setErr(t('error.fill_required')); return; }
    if (!isEmail && !COMPANY_CODE_RE.test(normalizeCompanyCode(code))) { setErr(t('error.company_code_required')); return; }
    setBusy(true);
    const r = await signIn(id, pw, isEmail ? null : code, remember);
    setBusy(false);
    if (r.error) setErr(errorText(t, r.error));
  };

  return (
    <Screen>
      <View style={{ maxWidth: 440, width: '100%', alignSelf: 'center', gap: spacing(5), paddingTop: spacing(8) }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Logo size={34} subtitle={subtitle} />
        </Row>
        <View style={{ gap: 6 }}>
          <Text style={{ fontSize: 28, fontWeight: '800', color: theme.text, letterSpacing: -0.6 }}>{t('auth.welcome')}</Text>
          <Body muted>{ONOOBI.slogan}</Body>
        </View>
        <View style={{ gap: spacing(3) }}>
          {askCompanyCode && !isEmail && (
            <Field label={t('auth.company_id')} value={code} onChangeText={(v) => setCode(v.toUpperCase())} autoCapitalize="characters"
              autoCorrect={false} placeholder="SW-10482" maxLength={9} />
          )}
          <Field label={askCompanyCode ? t('auth.username_or_email') : t('auth.email')} value={id} onChangeText={setId}
            autoCapitalize="none" autoCorrect={false} keyboardType="email-address" textContentType="username" autoComplete="username" />
          <Field label={t('auth.password')} value={pw} onChangeText={setPw} secureTextEntry textContentType="password"
            autoComplete="password" onSubmitEditing={submit} returnKeyType="go" />
          <Toggle label={t('auth.remember')} value={remember} onChange={setRemember} />
          {err ? <Banner tone="danger" text={err} /> : null}
          {info ? <Banner tone="success" text={info} /> : null}
          <Button title={t('auth.sign_in')} onPress={submit} loading={busy} big />
          {onForgot ? (
            <Pressable onPress={async () => {
              if (!id.trim() || (!isEmail && !code.trim())) { setErr(t('auth.forgot_enter_login')); return; }
              await onForgot(normalizeCompanyCode(code), id.trim());
              setErr(null); setInfo(t('auth.forgot_sent'));
            }}>
              <Text style={{ color: theme.primaryText, textAlign: 'center', fontWeight: '600' }}>{t('auth.forgot')}</Text>
            </Pressable>
          ) : null}
        </View>
        <Row gap={2} style={{ justifyContent: 'center', flexWrap: 'wrap' }}>
          {LANGS.map((l) => <Chip key={l.code} label={l.label} selected={lang === l.code} onPress={() => setLang(l.code)} />)}
        </Row>
        {footer}
        <Signature />
      </View>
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
