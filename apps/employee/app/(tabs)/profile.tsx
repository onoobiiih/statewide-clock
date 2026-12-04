import React from 'react';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import {
  Avatar, Body, Button, Card, Empty, Label, ListItem, PreferencesCard, Screen, Title,
  formatDateTime, formatUSD, notificationTitle, supabase, useAuth, useCompanySettings, useI18n, useLoader,
  useRealtime, useTheme, spacing,
} from '@statewide/shared';
import type { AppNotification } from '@statewide/shared';
import { stopTracking } from '../../src/tracking';

export default function Profile() {
  const { t, lang } = useI18n();
  const { theme } = useTheme();
  const { profile, signOut } = useAuth();
  const { tz } = useCompanySettings();

  const { data: notifs, reload } = useLoader(async () => {
    const { data } = await supabase.from('notifications').select('*').eq('recipient_id', profile!.id)
      .order('created_at', { ascending: false }).limit(30);
    return (data ?? []) as AppNotification[];
  }, [profile?.id]);
  useRealtime('mynotifs', [['notifications', `recipient_id=eq.${profile?.id}`]], reload, !!profile);

  if (!profile) return null;
  const unread = (notifs ?? []).filter((n) => !n.read_at).map((n) => n.id);

  return (
    <Screen>
      <Title>{t('tab.profile')}</Title>
      <Card style={{ alignItems: 'center', gap: spacing(2) }}>
        <Avatar path={profile.avatar_path} name={profile.full_name} size={84} />
        <Text style={{ fontSize: 20, fontWeight: '800', color: theme.text }}>{profile.full_name}</Text>
        <Body muted>{[profile.job_title, profile.employee_number && `#${profile.employee_number}`].filter(Boolean).join(' · ')}</Body>
      </Card>
      <Card>
        <ListItem icon="person-outline" title={t('profile.username')} subtitle={profile.username} />
        <ListItem icon="call-outline" title={t('profile.phone')} subtitle={profile.phone ?? '—'} />
        <ListItem icon="cash-outline" title={t('profile.rate')} subtitle={`${formatUSD(profile.hourly_rate)}/h`} />
        <ListItem icon="shield-checkmark-outline" title={t('privacy.title')} onPress={() => router.push('/privacy')} />
      </Card>

      <Card style={{ gap: 4 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Label>{t('notif.title')}</Label>
          {unread.length > 0 && (
            <Text style={{ color: theme.primary, fontWeight: '700' }} onPress={async () => {
              await supabase.from('notifications').update({ read_at: new Date().toISOString() }).in('id', unread);
              reload();
            }}>{t('notif.mark_all')}</Text>
          )}
        </View>
        {!notifs?.length && <Empty icon="notifications-off-outline" text={t('notif.empty')} />}
        {notifs?.map((n) => (
          <ListItem key={n.id} icon={n.read_at ? 'notifications-outline' : 'notifications'}
            title={notificationTitle(t, n.type, n.title)} subtitle={`${n.body}\n${formatDateTime(n.created_at, lang, tz)}`} />
        ))}
      </Card>

      <PreferencesCard />
      <Button title={t('auth.sign_out')} variant="ghost" icon="log-out-outline" onPress={async () => {
        await stopTracking();
        await signOut();
      }} />
      <Body muted style={{ textAlign: 'center', fontSize: 12 }}>StateWide Clock Employee v1.0.0</Body>
    </Screen>
  );
}
