import React, { useState } from 'react';
import { Image, View } from 'react-native';
import { router } from 'expo-router';
import {
  Body, Button, Card, Empty, FadeIn, Field, Row, Screen, Segmented, StatusPill, Title,
  formatDate, siteAddress, signedUrl, supabase, useAuth, useCompanySettings, useI18n, useLoader, useRealtime, useTheme, localDate,
} from '@statewide/shared';
import type { WorkSite } from '@statewide/shared';

export default function Sites() {
  const { t, lang } = useI18n();
  const { tz } = useCompanySettings();
  const { companyId, can } = useAuth();
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<'active' | 'inactive'>('active');

  const { data, loading, reload } = useLoader(async () => {
    const [s, a, open] = await Promise.all([
      supabase.from('work_sites').select('*').eq('company_id', companyId!).is('deleted_at', null).order('name'),
      supabase.from('site_assignments').select('site_id').eq('company_id', companyId!),
      supabase.from('shifts').select('current_site_id').eq('company_id', companyId!).neq('status', 'closed'),
    ]);
    const counts = new Map<string, number>();
    for (const r of (a.data ?? []) as { site_id: string }[]) counts.set(r.site_id, (counts.get(r.site_id) ?? 0) + 1);
    const here = new Map<string, number>();
    for (const r of (open.data ?? []) as { current_site_id: string | null }[]) if (r.current_site_id) here.set(r.current_site_id, (here.get(r.current_site_id) ?? 0) + 1);
    return { sites: (s.data ?? []) as WorkSite[], counts, here };
  }, [companyId]);
  useRealtime('sites-' + companyId, [['work_sites', `company_id=eq.${companyId}`], ['site_assignments', `company_id=eq.${companyId}`]], reload, !!companyId);

  const today = localDate(new Date(), tz);
  const list = (data?.sites ?? []).filter((s) => {
    const isActive = s.active && (!s.end_date || s.end_date >= today);
    if ((tab === 'active') !== isActive) return false;
    const k = q.trim().toLowerCase();
    return !k || [s.name, s.project_code, s.job_site_code, s.client_name, s.city, s.street, s.zip_code].some((v) => v?.toLowerCase().includes(k));
  });

  return (
    <Screen refreshing={loading} onRefresh={reload}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Title sub={t('sites.count', { n: data?.sites.length ?? 0 })}>{t('nav.job_sites')}</Title>
        {can('sites.manage') && <Button title={t('common.add')} icon="add-circle-outline" onPress={() => router.push('/site/new')} />}
      </Row>
      <Field placeholder={t('common.search')} value={q} onChangeText={setQ} />
      <Segmented value={tab} onChange={setTab} options={[{ value: 'active', label: t('sites.active') }, { value: 'inactive', label: t('sites.inactive') }]} />
      {!loading && list.length === 0 && <Empty icon="business-outline" text={t('sites.empty')} />}
      {list.map((s, i) => (
        <FadeIn key={s.id} delay={Math.min(i, 8) * 30}>
          <Card onPress={() => router.push(`/site/${s.id}`)} style={{ flexDirection: 'row', gap: 12 }}>
            <SiteThumb path={s.photo_path} />
            <View style={{ flex: 1, gap: 3 }}>
              <Body bold numberOfLines={1}>{s.name}</Body>
              {s.job_site_code || s.project_code || s.client_name ? <Body muted>{[s.job_site_code && `#${s.job_site_code}`, s.client_name].filter(Boolean).join(' · ')}</Body> : null}
              <Body muted numberOfLines={2}>{siteAddress(s) || `${s.latitude.toFixed(5)}, ${s.longitude.toFixed(5)}`}</Body>
              <Body muted style={{ fontSize: 12 }}>
                {t('sites.radius_short', { r: s.radius_m })} · {t('sites.assigned_n', { n: data?.counts.get(s.id) ?? 0 })}
                {s.end_date ? ` · ${t('sites.until', { d: formatDate(s.end_date, lang, tz) })}` : ''}
              </Body>
              {(data?.here.get(s.id) ?? 0) > 0 && <StatusPill status="working" label={t('sites.on_site_now', { n: data!.here.get(s.id)! })} />}
            </View>
          </Card>
        </FadeIn>
      ))}
    </Screen>
  );
}

function SiteThumb({ path }: { path: string | null }) {
  const { theme } = useTheme();
  const [uri, setUri] = React.useState<string | null>(null);
  React.useEffect(() => { signedUrl('site-photos', path).then(setUri); }, [path]);
  return uri
    ? <Image source={{ uri }} style={{ width: 64, height: 64, borderRadius: 12 }} />
    : <View style={{ width: 64, height: 64, borderRadius: 12, backgroundColor: theme.primarySoft }} />;
}
