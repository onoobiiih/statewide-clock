import React, { useEffect, useState } from 'react';
import {
  Banner, Body, Button, Card, Chip, Field, Label, Row, Screen, Toggle,
  errorText, supabase, useCompanySettings, useI18n, spacing,
} from '@statewide/shared';
import type { CompanySettings } from '@statewide/shared';

const TIMEZONES = ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Phoenix', 'America/Los_Angeles', 'America/Anchorage', 'Pacific/Honolulu'];
type NumKey = { [K in keyof CompanySettings]: CompanySettings[K] extends number | null ? K : never }[keyof CompanySettings];

export default function Settings() {
  const { t } = useI18n();
  const { settings, reload } = useCompanySettings();
  const [s, setS] = useState<CompanySettings | null>(null);
  const [txt, setTxt] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setS(settings);
    const n: Record<string, string> = {};
    for (const [k, v] of Object.entries(settings)) if ((typeof v === 'number' || v === null) && k !== 'id' && k !== 'week_start_dow') n[k] = v == null ? '' : String(v);
    setTxt(n);
  }, [settings]);

  if (!s) return <Screen><Body muted>{t('common.loading')}</Body></Screen>;
  const set = <K extends keyof CompanySettings>(k: K, v: CompanySettings[K]) => setS({ ...s, [k]: v });
  const num = (k: NumKey, label: string, hint?: string, allowEmpty = false) => (
    <Field label={label} value={txt[k] ?? ''} keyboardType="decimal-pad" placeholder={allowEmpty ? t('settings.disabled') : undefined}
      onChangeText={(v) => setTxt({ ...txt, [k]: v })} />
  );

  const save = async () => {
    setMsg(null);
    const patch: Record<string, unknown> = {
      company_name: s.company_name, timezone: s.timezone, week_start_dow: s.week_start_dow, travel_pay_mode: s.travel_pay_mode,
      block_mocked_location: s.block_mocked_location, require_selfie: s.require_selfie,
    };
    for (const [k, v] of Object.entries(txt)) {
      if (k === 'id') continue;
      if (v.trim() === '') { if (k === 'ot_daily_threshold_h') patch[k] = null; else { setMsg({ tone: 'danger', text: t('settings.invalid') }); return; } continue; }
      const n = Number(v.replace(',', '.'));
      if (!Number.isFinite(n) || n < 0) { setMsg({ tone: 'danger', text: t('settings.invalid') }); return; }
      patch[k] = n;
    }
    setBusy(true);
    const { error } = await supabase.from('company_settings').update(patch).eq('id', 1);
    setBusy(false);
    if (error) setMsg({ tone: 'danger', text: errorText(t, error.message) });
    else { setMsg({ tone: 'success', text: t('common.saved') }); reload(); }
  };

  return (
    <Screen edges={['bottom']}>
      <Card style={{ gap: spacing(3) }}>
        <Label>{t('settings.company')}</Label>
        <Field label={t('settings.company_name')} value={s.company_name} onChangeText={(v) => set('company_name', v)} />
        <Label>{t('settings.timezone')}</Label>
        <Row gap={2} style={{ flexWrap: 'wrap' }}>
          {TIMEZONES.map((z) => <Chip key={z} label={z.replace('America/', '').replace('Pacific/', '').replace('_', ' ')} selected={s.timezone === z} onPress={() => set('timezone', z)} />)}
        </Row>
        <Label>{t('settings.week_start')}</Label>
        <Row gap={2} style={{ flexWrap: 'wrap' }}>
          {[0, 1].map((d) => <Chip key={d} label={t(`dow.${d}` as any)} selected={s.week_start_dow === d} onPress={() => set('week_start_dow', d)} />)}
        </Row>
      </Card>

      <Card style={{ gap: spacing(3) }}>
        <Label>{t('settings.pay_rules')}</Label>
        {num('ot_weekly_threshold_h', t('settings.ot_weekly'))}
        {num('ot_daily_threshold_h', t('settings.ot_daily'), undefined, true)}
        {num('ot_multiplier', t('settings.ot_multiplier'))}
        {num('paid_break_max_minutes', t('settings.paid_break'))}
        <Label>{t('settings.travel_mode')}</Label>
        <Row gap={2}>
          <Chip label={t('reports.travel_paid')} selected={s.travel_pay_mode === 'paid'} onPress={() => set('travel_pay_mode', 'paid')} />
          <Chip label={t('reports.travel_unpaid')} selected={s.travel_pay_mode === 'unpaid'} onPress={() => set('travel_pay_mode', 'unpaid')} />
        </Row>
        <Body muted style={{ fontSize: 12 }}>{t('settings.legal_hint')}</Body>
      </Card>

      <Card style={{ gap: spacing(3) }}>
        <Label>{t('settings.gps_security')}</Label>
        {num('max_gps_accuracy_m', t('settings.max_accuracy'))}
        <Toggle label={t('settings.block_mock')} value={s.block_mocked_location} onChange={(v) => set('block_mocked_location', v)} hint={t('settings.block_mock_hint')} />
        <Toggle label={t('settings.require_selfie')} value={s.require_selfie} onChange={(v) => set('require_selfie', v)} />
        {num('location_ping_seconds', t('settings.ping'))}
      </Card>

      <Card style={{ gap: spacing(3) }}>
        <Label>{t('settings.alerts')}</Label>
        {num('late_grace_minutes', t('settings.late_grace'))}
        {num('forgot_clockout_minutes', t('settings.forgot'))}
        {num('max_shift_hours', t('settings.max_shift'))}
        {num('gps_lost_minutes', t('settings.gps_lost'))}
      </Card>

      <Card style={{ gap: spacing(3) }}>
        <Label>{t('settings.data')}</Label>
        {num('offline_max_age_hours', t('settings.offline_age'))}
        {num('location_retention_days', t('settings.retention'))}
        <Body muted style={{ fontSize: 12 }}>{t('settings.retention_hint')}</Body>
      </Card>

      {msg && <Banner tone={msg.tone} text={msg.text} />}
      <Button title={t('common.save')} big icon="checkmark" loading={busy} onPress={save} />
    </Screen>
  );
}
