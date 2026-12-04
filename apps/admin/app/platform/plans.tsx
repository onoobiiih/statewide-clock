import React, { useCallback, useEffect, useState } from 'react';
import { Text } from 'react-native';
import { Banner, Body, Button, Card, Field, Row, Screen, Toggle, errorText, supabase, useI18n, useTheme, spacing } from '@statewide/shared';
import type { Plan } from '@statewide/shared';

type Draft = { name: string; description: string; price_monthly: string; price_yearly: string; max_employees: string; max_admins: string; trial_days: string; active: boolean };

const toDraft = (p: Plan): Draft => ({
  name: p.name, description: p.description ?? '',
  price_monthly: p.price_monthly_cents == null ? '' : String(p.price_monthly_cents / 100),
  price_yearly: p.price_yearly_cents == null ? '' : String(p.price_yearly_cents / 100),
  max_employees: p.max_employees == null ? '' : String(p.max_employees),
  max_admins: p.max_admins == null ? '' : String(p.max_admins),
  trial_days: String(p.trial_days), active: p.active,
});

/** Plans are fully configurable by the platform: prices, limits, trial. Empty = not set / unlimited. */
export default function Plans() {
  const { t } = useI18n();
  const { theme } = useTheme();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [msg, setMsg] = useState<Record<string, { tone: 'success' | 'danger'; text: string }>>({});

  const load = useCallback(async () => {
    const { data } = await supabase.from('plans').select('*').order('sort');
    const ps = (data ?? []) as Plan[];
    setPlans(ps); setDrafts(Object.fromEntries(ps.map((p) => [p.id, toDraft(p)])));
  }, []);
  useEffect(() => { load(); }, [load]);

  const save = async (p: Plan) => {
    const d = drafts[p.id];
    const num = (v: string, mult = 1) => {
      if (!v.trim()) return null;
      const n = Number(v.replace(',', '.'));
      if (!Number.isFinite(n) || n < 0) throw new Error('invalid');
      return Math.round(n * mult);
    };
    let patch;
    try {
      patch = {
        name: d.name.trim() || p.name, description: d.description.trim() || null,
        price_monthly_cents: num(d.price_monthly, 100), price_yearly_cents: num(d.price_yearly, 100),
        max_employees: num(d.max_employees), max_admins: num(d.max_admins), trial_days: num(d.trial_days) ?? 0, active: d.active,
      };
    } catch { setMsg({ ...msg, [p.id]: { tone: 'danger', text: t('settings.invalid') } }); return; }
    const { error } = await supabase.from('plans').update(patch).eq('id', p.id);
    setMsg({ ...msg, [p.id]: error ? { tone: 'danger', text: errorText(t, error.message) } : { tone: 'success', text: t('common.saved') } });
    if (!error) load();
  };

  return (
    <Screen>
      <Body muted>{t('platform.plans_hint')}</Body>
      {plans.map((p) => {
        const d = drafts[p.id]; if (!d) return null;
        const set = (k: keyof Draft, v: any) => setDrafts({ ...drafts, [p.id]: { ...d, [k]: v } });
        return (
          <Card key={p.id} style={{ gap: spacing(3) }}>
            <Text style={{ fontSize: 18, fontWeight: '800', color: theme.text }}>{p.name} <Text style={{ color: theme.textMuted, fontSize: 13 }}>({p.code})</Text></Text>
            <Field label={t('platform.plan_name')} value={d.name} onChangeText={(v) => set('name', v)} />
            <Field label={t('platform.plan_description')} value={d.description} onChangeText={(v) => set('description', v)} multiline />
            <Row gap={2}>
              <Field style={{ flex: 1 }} label={t('platform.price_monthly')} value={d.price_monthly} onChangeText={(v) => set('price_monthly', v)} keyboardType="decimal-pad" placeholder="—" />
              <Field style={{ flex: 1 }} label={t('platform.price_yearly')} value={d.price_yearly} onChangeText={(v) => set('price_yearly', v)} keyboardType="decimal-pad" placeholder="—" />
            </Row>
            <Row gap={2}>
              <Field style={{ flex: 1 }} label={t('platform.max_employees')} value={d.max_employees} onChangeText={(v) => set('max_employees', v)} keyboardType="number-pad" placeholder="∞" />
              <Field style={{ flex: 1 }} label={t('platform.max_admins')} value={d.max_admins} onChangeText={(v) => set('max_admins', v)} keyboardType="number-pad" placeholder="∞" />
              <Field style={{ flex: 1 }} label={t('platform.trial_days')} value={d.trial_days} onChangeText={(v) => set('trial_days', v)} keyboardType="number-pad" />
            </Row>
            <Toggle label={t('platform.plan_active')} value={d.active} onChange={(v) => set('active', v)} />
            {msg[p.id] && <Banner tone={msg[p.id].tone} text={msg[p.id].text} />}
            <Button title={t('common.save')} icon="checkmark" onPress={() => save(p)} />
          </Card>
        );
      })}
    </Screen>
  );
}
