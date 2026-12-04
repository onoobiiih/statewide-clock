import React, { useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import {
  Banner, Body, Button, Chip, Field, Label, Logo, Row, Screen, Segmented, Signature, Toggle,
  errorText, supabase, uploadImage, useAuth, useI18n, useLoader, useTheme, spacing, radius, LANGS, tOr,
} from '@statewide/shared';
import type { Lang, Plan } from '@statewide/shared';
import { CURRENCIES, INDUSTRIES, TIMEZONES, US_STATES } from '../../src/industries';

type Step = 'company' | 'owner' | 'details' | 'done';

export default function Signup() {
  const { t, lang } = useI18n();
  const { theme } = useTheme();
  const { signIn } = useAuth();
  const params = useLocalSearchParams<{ plan?: string }>();
  const [step, setStep] = useState<Step>('company');
  const [f, setF] = useState<Record<string, any>>({
    trade_name: '', legal_name: '', industry: '', industry_other: '', employee_estimate: '', phone: '', website: '',
    address: '', city: '', state: 'MA', zip_code: '', country: 'US',
    owner_name: '', admin_contact_name: '', email: '', password: '', password2: '',
    language: lang, timezone: 'America/New_York', currency: 'USD', plan_code: params.plan ?? 'starter',
    ein: '', license_number: '', insurance_info: '', payment_preference: 'card', billing_email: '', billing_address: '',
    accept_terms: false, website_confirm: '',
  });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ code: string; status: string; company_id: string } | null>(null);
  const [logo, setLogo] = useState<string | null>(null);
  const set = (k: string, v: any) => setF((x) => ({ ...x, [k]: v }));

  const { data: plans } = useLoader(async () => {
    const { data } = await supabase.from('plans').select('*').eq('active', true).order('sort');
    return (data ?? []) as Plan[];
  }, []);

  const next = () => {
    setErr(null);
    if (step === 'company') {
      if (f.trade_name.trim().length < 2) return setErr(t('error.trade_name_required'));
      if (!f.industry) return setErr(t('error.industry_required'));
      if (f.industry === 'other' && !f.industry_other.trim()) return setErr(t('error.industry_required'));
      return setStep('owner');
    }
    if (step === 'owner') {
      if (f.owner_name.trim().length < 2) return setErr(t('error.full_name_required'));
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email.trim())) return setErr(t('error.invalid_email'));
      if (f.password.length < 8 || !/[A-Za-z]/.test(f.password) || !/\d/.test(f.password)) return setErr(t('error.password_too_weak'));
      if (f.password !== f.password2) return setErr(t('error.passwords_differ'));
      return setStep('details');
    }
  };

  const submit = async () => {
    setErr(null);
    if (!f.accept_terms) return setErr(t('error.terms_required'));
    setBusy(true);
    const body = {
      ...f, employee_estimate: f.employee_estimate || '',
      billing_info: { email: f.billing_email || f.email, address: f.billing_address || null },
    };
    const { data, error } = await supabase.functions.invoke('register-company', { body });
    let code = data?.error;
    if (error && !code) code = (await (error as any)?.context?.json?.().catch(() => null))?.error ?? error.message;
    if (code || !data?.ok) { setBusy(false); setErr(errorText(t, code)); return; }
    // sign the owner in right away (the company environment opens once approved)
    await signIn(f.email.trim(), f.password, null, true);
    setBusy(false);
    setResult({ code: data.code, status: data.status, company_id: data.company_id });
    setStep('done');
  };

  const pickLogo = async () => {
    if (!result) return;
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
    if (r.canceled || !r.assets[0]) return;
    try {
      const path = `${result.company_id}/logo-${Date.now()}.png`;
      await uploadImage('branding', path, r.assets[0].uri);
      const { data: c } = await supabase.from('companies').select('branding').eq('id', result.company_id).single();
      await supabase.from('companies').update({ branding: { ...(c?.branding ?? {}), logo_path: path } }).eq('id', result.company_id);
      setLogo(r.assets[0].uri);
    } catch (e: any) { setErr(e.message); }
  };

  const steps: Step[] = ['company', 'owner', 'details'];
  return (
    <Screen>
      <View style={{ maxWidth: 640, width: '100%', alignSelf: 'center', gap: spacing(5), paddingTop: spacing(4) }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Pressable onPress={() => router.replace('/welcome')}><Logo size={28} /></Pressable>
          <Button title={t('auth.sign_in')} variant="ghost" onPress={() => router.replace('/login')} />
        </Row>

        {step !== 'done' && (
          <>
            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 30, fontWeight: '800', color: theme.text, letterSpacing: -0.8 }}>{t('signup.title')}</Text>
              <Body muted>{t('signup.subtitle')}</Body>
            </View>
            <Row gap={2}>
              {steps.map((s, i) => (
                <View key={s} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: steps.indexOf(step) >= i ? theme.primary : theme.border }} />
              ))}
            </Row>
          </>
        )}

        {step === 'company' && (
          <View style={{ gap: spacing(4) }}>
            <Field label={t('signup.trade_name')} value={f.trade_name} onChangeText={(v) => set('trade_name', v)} placeholder="Prime Cleaning" />
            <Field label={t('signup.legal_name')} value={f.legal_name} onChangeText={(v) => set('legal_name', v)} placeholder="Prime Cleaning LLC" />
            <Label>{t('signup.industry')}</Label>
            <Row gap={2} style={{ flexWrap: 'wrap' }}>
              {INDUSTRIES.map((i) => <Chip key={i} label={t(`industry.${i}`)} selected={f.industry === i} onPress={() => set('industry', i)} />)}
            </Row>
            {f.industry === 'other' && <Field label={t('signup.industry_other')} value={f.industry_other} onChangeText={(v) => set('industry_other', v)} />}
            <Row gap={2}>
              <Field style={{ flex: 1 }} label={t('signup.employees')} value={f.employee_estimate} onChangeText={(v) => set('employee_estimate', v.replace(/\D/g, ''))} keyboardType="number-pad" />
              <Field style={{ flex: 1 }} label={t('employees.phone')} value={f.phone} onChangeText={(v) => set('phone', v)} keyboardType="phone-pad" />
            </Row>
            <Field label={t('signup.website')} value={f.website} onChangeText={(v) => set('website', v)} autoCapitalize="none" placeholder="https://" />
            <Field label={t('signup.address')} value={f.address} onChangeText={(v) => set('address', v)} />
            <Row gap={2}>
              <Field style={{ flex: 2 }} label={t('sites.city')} value={f.city} onChangeText={(v) => set('city', v)} />
              <Field style={{ flex: 1 }} label={t('sites.zip')} value={f.zip_code} onChangeText={(v) => set('zip_code', v)} keyboardType="number-pad" maxLength={10} />
            </Row>
            <Label>{t('sites.state')}</Label>
            <Row gap={1} style={{ flexWrap: 'wrap' }}>
              {US_STATES.map((s) => <Chip key={s} label={s} selected={f.state === s} onPress={() => set('state', s)} />)}
            </Row>
            {/* honeypot (hidden from people) */}
            <View style={{ height: 0, overflow: 'hidden' }}><Field value={f.website_confirm} onChangeText={(v) => set('website_confirm', v)} /></View>
            {err ? <Banner tone="danger" text={err} /> : null}
            <Button title={t('common.continue')} big onPress={next} />
          </View>
        )}

        {step === 'owner' && (
          <View style={{ gap: spacing(4) }}>
            <Field label={t('signup.owner_name')} value={f.owner_name} onChangeText={(v) => set('owner_name', v)} />
            <Field label={t('signup.admin_contact')} value={f.admin_contact_name} onChangeText={(v) => set('admin_contact_name', v)} />
            <Field label={t('signup.email')} value={f.email} onChangeText={(v) => set('email', v)} autoCapitalize="none" keyboardType="email-address" />
            <Field label={t('auth.password')} value={f.password} onChangeText={(v) => set('password', v)} secureTextEntry />
            <Field label={t('auth.confirm_password')} value={f.password2} onChangeText={(v) => set('password2', v)} secureTextEntry />
            <Body muted style={{ fontSize: 12 }}>{t('employees.password_rule_owner')}</Body>
            {err ? <Banner tone="danger" text={err} /> : null}
            <Row gap={2}>
              <Button style={{ flex: 1 }} title={t('common.back')} variant="secondary" onPress={() => setStep('company')} />
              <Button style={{ flex: 2 }} title={t('common.continue')} onPress={next} />
            </Row>
          </View>
        )}

        {step === 'details' && (
          <View style={{ gap: spacing(4) }}>
            <Label>{t('signup.plan')}</Label>
            <View style={{ gap: spacing(2) }}>
              {plans?.map((p) => (
                <Pressable key={p.id} onPress={() => set('plan_code', p.code)} style={{
                  padding: spacing(4), borderRadius: radius.md, borderWidth: 1.5,
                  borderColor: f.plan_code === p.code ? theme.primary : theme.border, backgroundColor: theme.card,
                }}>
                  <Text style={{ fontWeight: '700', color: theme.text }}>{p.name}</Text>
                  <Text style={{ color: theme.textMuted, fontSize: 13 }}>{tOr(t, `plan.${p.code}`, p.description ?? '')}</Text>
                </Pressable>
              ))}
            </View>
            <Label>{t('settings.language')}</Label>
            <Row gap={2}>{LANGS.map((l) => <Chip key={l.code} label={l.label} selected={f.language === l.code} onPress={() => set('language', l.code as Lang)} />)}</Row>
            <Label>{t('settings.timezone')}</Label>
            <Row gap={2} style={{ flexWrap: 'wrap' }}>
              {TIMEZONES.map((z) => <Chip key={z} label={z.split('/')[1]!.replace('_', ' ')} selected={f.timezone === z} onPress={() => set('timezone', z)} />)}
            </Row>
            <Label>{t('signup.currency')}</Label>
            <Segmented value={f.currency} onChange={(v) => set('currency', v)} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />

            <Label>{t('signup.optional_docs')}</Label>
            <Body muted style={{ fontSize: 12 }}>{t('signup.optional_docs_hint')}</Body>
            <Row gap={2}>
              <Field style={{ flex: 1 }} label="EIN" value={f.ein} onChangeText={(v) => set('ein', v)} placeholder="12-3456789" />
              <Field style={{ flex: 1 }} label={t('signup.license')} value={f.license_number} onChangeText={(v) => set('license_number', v)} />
            </Row>
            <Field label={t('signup.insurance')} value={f.insurance_info} onChangeText={(v) => set('insurance_info', v)} />
            <Label>{t('signup.payment')}</Label>
            <Segmented value={f.payment_preference} onChange={(v) => set('payment_preference', v)} options={[
              { value: 'card', label: t('signup.pay_card') }, { value: 'ach', label: 'ACH' }, { value: 'invoice', label: t('signup.pay_invoice') },
            ]} />
            <Field label={t('signup.billing_email')} value={f.billing_email} onChangeText={(v) => set('billing_email', v)} autoCapitalize="none" placeholder={f.email} />
            <Field label={t('signup.billing_address')} value={f.billing_address} onChangeText={(v) => set('billing_address', v)} />
            <Toggle label={t('signup.accept')} value={f.accept_terms} onChange={(v) => set('accept_terms', v)} hint={t('signup.accept_hint')} />
            {err ? <Banner tone="danger" text={err} /> : null}
            <Row gap={2}>
              <Button style={{ flex: 1 }} title={t('common.back')} variant="secondary" onPress={() => setStep('owner')} />
              <Button style={{ flex: 2 }} title={t('signup.create')} loading={busy} onPress={submit} />
            </Row>
          </View>
        )}

        {step === 'done' && result && (
          <View style={{ gap: spacing(5) }}>
            <Text style={{ fontSize: 30, fontWeight: '800', color: theme.text, letterSpacing: -0.8 }}>{t('signup.done_title')}</Text>
            <View style={{ padding: spacing(5), borderRadius: radius.lg, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.card, gap: 6 }}>
              <Label>{t('auth.company_id')}</Label>
              <Text selectable style={{ fontSize: 34, fontWeight: '800', color: theme.primaryText, letterSpacing: 1 }}>{result.code}</Text>
              <Body muted>{t('signup.code_hint')}</Body>
            </View>
            <Banner tone={result.status === 'pending' ? 'info' : 'success'} text={result.status === 'pending' ? t('signup.pending') : t('signup.trial')} />
            <Label>{t('branding.logo')}</Label>
            <Pressable onPress={pickLogo} style={{ height: 120, borderRadius: radius.md, borderWidth: 1.5, borderStyle: 'dashed', borderColor: theme.border, alignItems: 'center', justifyContent: 'center' }}>
              {logo ? <Image source={{ uri: logo }} style={{ width: 200, height: 90 }} resizeMode="contain" /> : <Text style={{ color: theme.primaryText, fontWeight: '700' }}>{t('signup.add_logo')}</Text>}
            </Pressable>
            {err ? <Banner tone="danger" text={err} /> : null}
            <Button title={t('signup.go_panel')} big onPress={() => router.replace('/')} />
          </View>
        )}
        <Signature />
      </View>
    </Screen>
  );
}
