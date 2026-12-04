import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import {
  Banner, Body, Button, Card, Chip, Empty, Field, Label, ListItem, Row, Screen, Signature, StatTile, Title,
  confirmAsk, errorText, supabase, useAuth, useI18n, useTheme, spacing, LANGS,
} from '@statewide/shared';
import type { CompanyStatus } from '@statewide/shared';
import { StatusBadge, money, type PlatformCompany } from '../../src/platform';

const FILTERS: (CompanyStatus | 'all')[] = ['all', 'pending', 'trial', 'active', 'suspended', 'rejected'];

export default function PlatformHome() {
  const { t, lang, setLang } = useI18n();
  const { theme } = useTheme();
  const { signOut } = useAuth();
  const [stats, setStats] = useState<any>(null);
  const [rows, setRows] = useState<PlatformCompany[]>([]);
  const [filter, setFilter] = useState<CompanyStatus | 'all'>('all');
  const [q, setQ] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [s, c] = await Promise.all([supabase.rpc('platform_stats'), supabase.rpc('platform_companies')]);
    setLoading(false);
    if (s.error || c.error) { setErr(errorText(t, (s.error ?? c.error)!.message)); return; }
    setErr(null); setStats(s.data); setRows((c.data ?? []) as PlatformCompany[]);
  }, [t]);
  useEffect(() => { load(); }, [load]);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows.filter((r) => (filter === 'all' || r.status === filter)
      && (!needle || [r.trade_name, r.code, r.owner_name, r.email, r.city].some((v) => v?.toLowerCase().includes(needle))));
  }, [rows, filter, q]);

  const quick = async (c: PlatformCompany, status: CompanyStatus) => {
    const ok = await confirmAsk({ title: t(`platform.action_${status}` as any), message: `${c.trade_name} (${c.code})`, confirmText: t('common.confirm'), cancelText: t('common.cancel'), destructive: status !== 'active' });
    if (!ok) return;
    const { error } = await supabase.rpc('platform_set_company_status', { p_company: c.id, p_status: status, p_reason: null });
    if (error) setErr(errorText(t, error.message)); else load();
  };

  return (
    <Screen refreshing={loading} onRefresh={load}>
      <Title sub={t('platform.subtitle')}>ONOOBI Super Admin</Title>
      {err && <Banner tone="danger" text={err} />}
      {stats && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing(3) }}>
          <StatTile label={t('platform.companies')} value={stats.companies_total} icon="business-outline" />
          <StatTile label={t('company.status_active')} value={stats.companies_active} icon="checkmark-circle-outline" color={theme.success} onPress={() => setFilter('active')} />
          <StatTile label={t('company.status_trial')} value={stats.companies_trial} icon="hourglass-outline" color={theme.accent} onPress={() => setFilter('trial')} />
          <StatTile label={t('company.status_pending')} value={stats.companies_pending} icon="time-outline" color={theme.warning} onPress={() => setFilter('pending')} />
          <StatTile label={t('company.status_suspended')} value={stats.companies_suspended} icon="pause-circle-outline" color={theme.danger} onPress={() => setFilter('suspended')} />
          <StatTile label={t('platform.employees')} value={stats.employees_total} icon="people-outline" />
          <StatTile label={t('platform.active_7d')} value={stats.users_active_7d} icon="pulse-outline" />
          <StatTile label={t('platform.open_shifts')} value={stats.shifts_open} icon="timer-outline" />
          <StatTile label={t('platform.mrr')} value={money(stats.mrr_cents) ?? '$0'} icon="cash-outline" />
          <StatTile label={t('platform.new_30d')} value={stats.new_companies_30d} icon="trending-up-outline" />
          <StatTile label={t('platform.storage')} value={`${(stats.storage_bytes / 1048576).toFixed(1)} MB`} icon="server-outline" />
        </View>
      )}

      <Row gap={2} style={{ flexWrap: 'wrap' }}>
        <Button title={t('platform.plans')} icon="pricetags-outline" variant="secondary" onPress={() => router.push('/platform/plans')} />
        <Button title={t('platform.settings')} icon="settings-outline" variant="secondary" onPress={() => router.push('/platform/settings')} />
      </Row>

      <Label>{t('platform.companies')}</Label>
      <Field value={q} onChangeText={setQ} placeholder={t('common.search')} />
      <Row gap={2} style={{ flexWrap: 'wrap' }}>
        {FILTERS.map((f) => <Chip key={f} label={f === 'all' ? t('common.all') : t(`company.status_${f}` as any)} selected={filter === f} onPress={() => setFilter(f)} />)}
      </Row>
      {list.length === 0 ? <Empty text={t('platform.no_companies')} /> : list.map((c) => (
        <Card key={c.id} style={{ gap: spacing(2) }} onPress={() => router.push({ pathname: '/platform/company/[id]', params: { id: c.id } })}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '800', fontSize: 16, color: theme.text }}>{c.trade_name}</Text>
              <Body muted>{[c.code, c.plan_name, `${c.employees} ${t('platform.employees').toLowerCase()}`, [c.city, c.state].filter(Boolean).join(', ')].filter(Boolean).join(' · ')}</Body>
            </View>
            <StatusBadge status={c.status} />
          </Row>
          {c.status === 'pending' && (
            <Row gap={2}>
              <Button title={t('platform.approve')} icon="checkmark" onPress={() => quick(c, 'active')} style={{ flex: 1 }} />
              <Button title={t('platform.trial')} variant="secondary" onPress={() => quick(c, 'trial')} style={{ flex: 1 }} />
              <Button title={t('common.reject')} variant="danger" onPress={() => quick(c, 'rejected')} style={{ flex: 1 }} />
            </Row>
          )}
        </Card>
      ))}

      <Card style={{ gap: spacing(3) }}>
        <Row gap={2} style={{ flexWrap: 'wrap' }}>
          {LANGS.map((l) => <Chip key={l.code} label={l.label} selected={lang === l.code} onPress={() => setLang(l.code)} />)}
        </Row>
        <ListItem title={t('auth.sign_out')} icon="log-out-outline" onPress={signOut} />
      </Card>
      <Signature />
    </Screen>
  );
}

