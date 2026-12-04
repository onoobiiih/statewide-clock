import React from 'react';
import { router } from 'expo-router';
import {
  Avatar, Body, Button, Card, ListItem, PreferencesCard, Row, Screen, Title,
  supabase, useAuth, useI18n, useLoader, useRealtime,
} from '@statewide/shared';

export default function More() {
  const { t } = useI18n();
  const { profile, signOut } = useAuth();
  const { data: counts, reload } = useLoader(async () => {
    const [c, e, n] = await Promise.all([
      supabase.from('correction_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      supabase.from('time_events').select('id', { count: 'exact', head: true }).eq('validation_status', 'pending'),
      supabase.from('notifications').select('id', { count: 'exact', head: true }).is('recipient_id', null).is('read_at', null),
    ]);
    return { review: (c.count ?? 0) + (e.count ?? 0), unread: n.count ?? 0 };
  }, []);
  useRealtime('more', [['correction_requests'], ['notifications']], reload);
  const badge = (n?: number) => (n ? ` (${n})` : '');

  return (
    <Screen>
      <Title>{t('tab.more')}</Title>
      <Card>
        <Row gap={3}>
          <Avatar path={profile?.avatar_path} name={profile?.full_name} size={48} />
          <Body bold>{profile?.full_name}</Body>
        </Row>
      </Card>
      <Card>
        <ListItem icon="stats-chart" title={t('reports.title')} subtitle={t('more.reports_sub')} onPress={() => router.push('/reports')} />
        <ListItem icon="create" title={t('corrections.title') + badge(counts?.review)} subtitle={t('more.corrections_sub')} onPress={() => router.push('/corrections')} />
        <ListItem icon="notifications" title={t('notif.title') + badge(counts?.unread)} onPress={() => router.push('/notifications')} />
        <ListItem icon="settings" title={t('settings.title')} subtitle={t('more.settings_sub')} onPress={() => router.push('/settings')} />
        <ListItem icon="document-lock" title={t('audit.title')} subtitle={t('more.audit_sub')} onPress={() => router.push('/audit')} />
      </Card>
      <PreferencesCard />
      <Button title={t('auth.sign_out')} variant="ghost" icon="log-out-outline" onPress={signOut} />
      <Body muted style={{ textAlign: 'center', fontSize: 12 }}>StateWide Clock Admin v1.0.0</Body>
    </Screen>
  );
}
