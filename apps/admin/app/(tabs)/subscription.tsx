import React, { useCallback, useEffect, useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  Banner, Body, Button, Card, Label, Row, Screen, Signature, Title, supabase, useAuth, useI18n, useTheme, spacing, radius,
} from '@statewide/shared';
import type { Plan } from '@statewide/shared';
import { money } from '../../src/platform';

const SUPPORT_EMAIL = 'support@onoobi.app';

/** Current plan, limits, usage and trial. Online payment (Stripe) is not connected yet — shown honestly. */
export default function Subscription() {
  const { t } = useI18n();
  const { theme } = useTheme();
  const { company, companyId } = useAuth();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [usage, setUsage] = useState<{ employees: number; admins: number; sites: number } | null>(null);

  const load = useCallback(async () => {
    if (!companyId) return;
    const [p, m, a, s] = await Promise.all([
      supabase.from('plans').select('*').order('sort'),
      supabase.from('memberships').select('id', { count: 'exact', head: true }).eq('company_id', companyId).neq('status', 'terminated'),
      supabase.from('memberships').select('id', { count: 'exact', head: true }).eq('company_id', companyId).in('role', ['owner', 'admin']).neq('status', 'terminated'),
      supabase.from('work_sites').select('id', { count: 'exact', head: true }).eq('company_id', companyId),
    ]);
    setPlans((p.data ?? []) as Plan[]);
    setUsage({ employees: m.count ?? 0, admins: a.count ?? 0, sites: s.count ?? 0 });
  }, [companyId]);
  useEffect(() => { load(); }, [load]);

  if (!company) return null;
  const plan = plans.find((p) => p.id === company.plan_id);
  const trialDays = company.trial_ends_at ? Math.ceil((new Date(company.trial_ends_at).getTime() - Date.now()) / 86400000) : null;
  const request = (p: Plan) => Linking.openURL(
    `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`Plan change — ${company.code}`)}&body=${encodeURIComponent(
      `Company: ${company.trade_name} (${company.code})\nCurrent plan: ${plan?.name ?? '-'}\nRequested plan: ${p.name}\nBilling: ${company.billing_cycle}`)}`);

  return (
    <Screen refreshing={false} onRefresh={load}>
      <Title sub={t('sub.subtitle')}>{t('nav.subscription')}</Title>

      <Card style={{ gap: spacing(3) }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <View>
            <Label>{t('sub.current')}</Label>
            <Text style={{ fontSize: 24, fontWeight: '800', color: theme.text }}>{plan?.name ?? t('sub.no_plan')}</Text>
          </View>
          <View style={{ backgroundColor: theme.primarySoft, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 6 }}>
            <Text style={{ color: theme.primaryText, fontWeight: '700' }}>{t(`company.status_${company.status}` as any)}</Text>
          </View>
        </Row>
        {company.status === 'trial' && trialDays != null && (
          <Banner tone={trialDays <= 3 ? 'warning' : 'info'} text={trialDays > 0 ? t('sub.trial_left', { n: trialDays }) : t('sub.trial_over')} />
        )}
        {usage && plan && (
          <View style={{ gap: spacing(3) }}>
            <Meter label={t('sub.employees')} used={usage.employees} max={plan.max_employees} />
            <Meter label={t('sub.admins')} used={usage.admins} max={plan.max_admins} />
            <Row gap={2}><Ionicons name="business-outline" size={16} color={theme.textMuted} /><Body muted>{t('sub.sites_count', { n: usage.sites })}</Body></Row>
          </View>
        )}
      </Card>

      <Banner tone="info" icon="card-outline" text={t('sub.payments_soon')} />

      <Label>{t('sub.plans')}</Label>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing(3) }}>
        {plans.map((p) => {
          const current = p.id === company.plan_id;
          const price = money(p.price_monthly_cents, p.currency);
          return (
            <Card key={p.id} style={{ flexBasis: 240, flexGrow: 1, gap: spacing(2), borderColor: current ? theme.primary : theme.border, borderWidth: current ? 2 : 1 }}>
              <Text style={{ fontSize: 18, fontWeight: '800', color: theme.text }}>{p.name}</Text>
              <Text style={{ fontSize: 15, fontWeight: '700', color: theme.primaryText }}>{price ? `${price}${t('sub.per_month')}` : t('sub.contact_price')}</Text>
              {p.description ? <Body muted>{p.description}</Body> : null}
              <Body>{p.max_employees ? t('sub.up_to', { n: p.max_employees }) : t('sub.unlimited')}</Body>
              {current ? <Body bold style={{ color: theme.success }}>{t('sub.your_plan')}</Body>
                : <Button title={t('sub.request')} variant="secondary" icon="mail-outline" onPress={() => request(p)} />}
            </Card>
          );
        })}
      </View>
      <Signature />
    </Screen>
  );
}

function Meter({ label, used, max }: { label: string; used: number; max: number | null }) {
  const { theme } = useTheme();
  const { t } = useI18n();
  const pct = max ? Math.min(1, used / max) : 0;
  return (
    <View style={{ gap: 6 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Body>{label}</Body>
        <Body bold>{max ? `${used} / ${max}` : `${used} · ${t('sub.unlimited')}`}</Body>
      </Row>
      {max ? (
        <View style={{ height: 8, borderRadius: 4, backgroundColor: theme.cardAlt, overflow: 'hidden' }}>
          <View style={{ width: `${pct * 100}%`, height: '100%', backgroundColor: pct >= 0.9 ? theme.danger : theme.primary }} />
        </View>
      ) : null}
    </View>
  );
}
