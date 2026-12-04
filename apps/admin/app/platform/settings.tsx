import React, { useEffect, useState } from 'react';
import { Banner, Body, Button, Card, Field, Label, Screen, Segmented, Toggle, errorText, supabase, useI18n, spacing } from '@statewide/shared';

interface PS { company_approval_mode: 'auto' | 'manual'; default_trial_days: number; maintenance_mode: boolean; maintenance_message: string | null; announcement: string | null }

/** Platform-wide settings: how new companies are approved, default trial, maintenance mode, announcement. */
export default function PlatformSettings() {
  const { t } = useI18n();
  const [s, setS] = useState<PS | null>(null);
  const [trial, setTrial] = useState('');
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase.from('platform_settings').select('*').eq('id', 1).maybeSingle().then(({ data }) => {
      if (data) { setS(data as PS); setTrial(String(data.default_trial_days)); }
    });
  }, []);
  if (!s) return <Screen><Body muted>{t('common.loading')}</Body></Screen>;

  const save = async () => {
    const n = Number(trial);
    if (!Number.isInteger(n) || n < 0 || n > 365) { setMsg({ tone: 'danger', text: t('settings.invalid') }); return; }
    setBusy(true);
    const { error } = await supabase.from('platform_settings').update({
      company_approval_mode: s.company_approval_mode, default_trial_days: n, maintenance_mode: s.maintenance_mode,
      maintenance_message: s.maintenance_message?.trim() || null, announcement: s.announcement?.trim() || null,
      announcement_at: s.announcement?.trim() ? new Date().toISOString() : null, updated_at: new Date().toISOString(),
    }).eq('id', 1);
    setBusy(false);
    setMsg(error ? { tone: 'danger', text: errorText(t, error.message) } : { tone: 'success', text: t('common.saved') });
  };

  return (
    <Screen>
      <Card style={{ gap: spacing(3) }}>
        <Label>{t('platform.approval_mode')}</Label>
        <Segmented value={s.company_approval_mode} onChange={(v) => setS({ ...s, company_approval_mode: v })} options={[
          { value: 'manual', label: t('platform.approval_manual') }, { value: 'auto', label: t('platform.approval_auto') },
        ]} />
        <Body muted style={{ fontSize: 12 }}>{t('platform.approval_hint')}</Body>
        <Field label={t('platform.default_trial')} value={trial} onChangeText={setTrial} keyboardType="number-pad" />
      </Card>
      <Card style={{ gap: spacing(3) }}>
        <Toggle label={t('platform.maintenance')} value={s.maintenance_mode} onChange={(v) => setS({ ...s, maintenance_mode: v })} hint={t('platform.maintenance_hint')} />
        <Field label={t('platform.maintenance_message')} value={s.maintenance_message ?? ''} onChangeText={(v) => setS({ ...s, maintenance_message: v })} />
        <Field label={t('platform.announcement')} value={s.announcement ?? ''} onChangeText={(v) => setS({ ...s, announcement: v })} multiline />
      </Card>
      {msg && <Banner tone={msg.tone} text={msg.text} />}
      <Button title={t('common.save')} big icon="checkmark" loading={busy} onPress={save} />
    </Screen>
  );
}
