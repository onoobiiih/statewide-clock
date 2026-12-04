import React, { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import {
  Banner, Body, Button, Card, Chip, CompanyLogo, Field, Label, ListItem, Row, Screen, confirmAsk, errorText, formatDateTime,
  supabase, useAuth, useI18n, useTheme, spacing,
} from '@statewide/shared';
import type { Company, CompanyStatus, Plan } from '@statewide/shared';
import { StatusBadge } from '../../../src/platform';

interface Session { id: string; reason: string; expires_at: string; ended_at: string | null; created_at: string; admin_id: string }

/** Super Admin view of one company: details, status, plan, and justified time-limited support access. */
export default function PlatformCompany() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, lang } = useI18n();
  const { theme } = useTheme();
  const { session } = useAuth();
  const [c, setC] = useState<Company | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [reason, setReason] = useState('');
  const [statusReason, setStatusReason] = useState('');
  const [minutes, setMinutes] = useState(60);
  const [support, setSupport] = useState<{ members: any[]; audit: any[] } | null>(null);
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [co, pl, ss] = await Promise.all([
      supabase.from('companies').select('*').eq('id', id).maybeSingle(),
      supabase.from('plans').select('*').order('sort'),
      supabase.from('support_sessions').select('*').eq('company_id', id).order('created_at', { ascending: false }).limit(20),
    ]);
    setC(co.data as Company); setPlans((pl.data ?? []) as Plan[]); setSessions((ss.data ?? []) as Session[]);
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const active = sessions.find((s) => !s.ended_at && new Date(s.expires_at) > new Date() && s.admin_id === session?.user.id);

  const loadSupportData = useCallback(async () => {
    if (!active) { setSupport(null); return; }
    const [m, a] = await Promise.all([
      supabase.from('memberships').select('id, role, status, username, job_title, profile:profiles(full_name, email)').eq('company_id', id).order('created_at'),
      supabase.from('audit_log').select('id, action, entity, created_at').eq('company_id', id).order('created_at', { ascending: false }).limit(25),
    ]);
    setSupport({ members: m.data ?? [], audit: a.data ?? [] });
  }, [active?.id, id]);
  useEffect(() => { loadSupportData(); }, [loadSupportData]);

  const run = async (key: string, fn: () => PromiseLike<{ data: any; error: any }>) => {
    setBusy(key); setMsg(null);
    const { data, error } = await fn();
    setBusy(null);
    const code = error?.message ?? (data && data.ok === false ? data.error : null);
    if (code) setMsg({ tone: 'danger', text: errorText(t, code) });
    else { setMsg({ tone: 'success', text: t('common.saved') }); load(); }
  };

  const setStatus = async (s: CompanyStatus) => {
    if (!c) return;
    if (!(await confirmAsk({ title: t(`platform.action_${s}` as any), message: `${c.trade_name} (${c.code})`, confirmText: t('common.confirm'), cancelText: t('common.cancel'), destructive: s === 'suspended' || s === 'rejected' }))) return;
    run('status', () => supabase.rpc('platform_set_company_status', { p_company: c.id, p_status: s, p_reason: statusReason.trim() || null }));
  };

  if (!c) return <Screen><Body muted>{t('common.loading')}</Body></Screen>;
  const info: [string, string | null | undefined][] = [
    [t('company.legal_name'), c.legal_name], [t('company.owner_name'), c.owner_name], [t('company.email'), c.email], [t('company.phone'), c.phone],
    [t('company.address'), [c.address, c.city, c.state, c.zip_code].filter(Boolean).join(', ')], [t('company.industry'), c.industry_other || c.industry],
    [t('company.employee_estimate'), c.employee_estimate?.toString()], [t('company.ein'), c.ein], [t('company.timezone'), c.timezone],
    [t('platform.created'), formatDateTime(c.created_at, lang, c.timezone)], [t('platform.trial_ends'), c.trial_ends_at ? formatDateTime(c.trial_ends_at, lang, c.timezone) : null],
  ];

  return (
    <Screen>
      <Card style={{ gap: spacing(3) }}>
        <Row gap={3}>
          <CompanyLogo name={c.trade_name} branding={c.branding} size={44} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 20, fontWeight: '800', color: theme.text }}>{c.trade_name}</Text>
            <Body muted>{c.code}</Body>
          </View>
          <StatusBadge status={c.status} />
        </Row>
        {c.status_reason ? <Banner tone="info" text={c.status_reason} /> : null}
        {info.filter(([, v]) => v).map(([k, v]) => (
          <Row key={k} style={{ justifyContent: 'space-between' }}><Body muted>{k}</Body><Body style={{ flexShrink: 1, textAlign: 'right' }}>{v}</Body></Row>
        ))}
      </Card>

      {msg && <Banner tone={msg.tone} text={msg.text} />}

      <Label>{t('platform.status')}</Label>
      <Card style={{ gap: spacing(3) }}>
        <Field label={t('platform.status_reason')} value={statusReason} onChangeText={setStatusReason} />
        <Row gap={2} style={{ flexWrap: 'wrap' }}>
          {c.status !== 'active' && <Button title={t('platform.action_active')} icon="checkmark" variant="success" loading={busy === 'status'} onPress={() => setStatus('active')} />}
          {c.status !== 'trial' && c.status !== 'active' && <Button title={t('platform.action_trial')} variant="secondary" onPress={() => setStatus('trial')} />}
          {(c.status === 'active' || c.status === 'trial') && <Button title={t('platform.action_suspended')} icon="pause" variant="danger" onPress={() => setStatus('suspended')} />}
          {c.status === 'pending' && <Button title={t('platform.action_rejected')} variant="danger" onPress={() => setStatus('rejected')} />}
        </Row>
      </Card>

      <Label>{t('platform.plan')}</Label>
      <Card style={{ gap: spacing(3) }}>
        <Row gap={2} style={{ flexWrap: 'wrap' }}>
          {plans.map((p) => (
            <Chip key={p.id} label={p.name} selected={c.plan_id === p.id}
              onPress={() => run('plan', () => supabase.rpc('platform_set_company_plan', { p_company: c.id, p_plan: p.id, p_trial_days: null }))} />
          ))}
        </Row>
        {c.status === 'trial' && (
          <Row gap={2} style={{ flexWrap: 'wrap' }}>
            <Body muted>{t('platform.extend_trial')}</Body>
            {[7, 14, 30].map((d) => (
              <Chip key={d} label={`+${d}d`} onPress={() => run('plan', () => supabase.rpc('platform_set_company_plan', { p_company: c.id, p_plan: c.plan_id, p_trial_days: d }))} />
            ))}
          </Row>
        )}
      </Card>

      <Label>{t('platform.support')}</Label>
      <Card style={{ gap: spacing(3) }}>
        {active ? (
          <>
            <Banner tone="warning" icon="eye-outline" text={t('platform.support_active', { time: formatDateTime(active.expires_at, lang, c.timezone) })} />
            <Button title={t('platform.support_end')} variant="secondary" onPress={() => run('end', () => supabase.rpc('end_support_session', { p_id: active.id }))} />
            {support && (
              <View style={{ gap: spacing(2) }}>
                <Label>{t('nav.employees')} ({support.members.length})</Label>
                {support.members.map((m) => (
                  <ListItem key={m.id} title={m.profile?.full_name ?? m.username ?? '—'} subtitle={[t(`role.${m.role}` as any), m.status, m.job_title].filter(Boolean).join(' · ')} />
                ))}
                <Label>{t('audit.title')}</Label>
                {support.audit.map((a) => <ListItem key={a.id} title={a.action} subtitle={`${a.entity ?? ''} · ${formatDateTime(a.created_at, lang, c.timezone)}`} />)}
              </View>
            )}
          </>
        ) : (
          <>
            <Body muted>{t('platform.support_hint')}</Body>
            <Field label={t('platform.support_reason')} value={reason} onChangeText={setReason} multiline />
            <Row gap={2}>{[30, 60, 120].map((m) => <Chip key={m} label={`${m} min`} selected={minutes === m} onPress={() => setMinutes(m)} />)}</Row>
            <Button title={t('platform.support_start')} icon="key-outline" loading={busy === 'support'} disabled={reason.trim().length < 10}
              onPress={() => run('support', () => supabase.rpc('start_support_session', { p_company: c.id, p_reason: reason, p_minutes: minutes }))} />
          </>
        )}
        {sessions.length > 0 && <Label>{t('platform.support_history')}</Label>}
        {sessions.map((s) => <ListItem key={s.id} title={s.reason} subtitle={`${formatDateTime(s.created_at, lang, c.timezone)} → ${formatDateTime(s.ended_at ?? s.expires_at, lang, c.timezone)}`} />)}
      </Card>
    </Screen>
  );
}
