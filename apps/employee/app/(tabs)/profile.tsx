import React from 'react';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import {
  Avatar, Body, Button, Card, CompanyLogo, Empty, Label, ListItem, PreferencesCard, Screen, Signature, Title,
  formatDateTime, formatUSD, notificationTitle, supabase, useAuth, useCompanySettings, useI18n, useLoader,
  useRealtime, useTheme, spacing,
} from '@statewide/shared';
import type { AppNotification } from '@statewide/shared';
import { stopTracking } from '../../src/tracking';

export default function Profile() {
  const { t, lang } = useI18n();
  const { theme } = useTheme();
  const { profile, membership, company, memberships, switchCompany, companyId, signOut } = useAuth();
  const { tz } = useCompanySettings();

  const { data: notifs, reload } = useLoader(async () => {
    const { data } = await supabase.from('notifications').select('*').eq('recipient_id', profile!.id)
      .eq('company_id', companyId!).order('created_at', { ascending: false }).limit(30);
    return (data ?? []) as AppNotification[];
  }, [profile?.id, companyId]);
  useRealtime('mynotifs', [['notifications', `recipient_id=eq.${profile?.id}`]], reload, !!profile);

  if (!profile || !membership || !company) return null;
  const unread = (notifs ?? []).filter((n) => !n.read_at).map((n) => n.id);

  return (
    <Screen>
      <Title>{t('tab.profile')}</Title>
      <View style={{ alignItems: 'center', gap: spacing(2), paddingVertical: spacing(2) }}>
        <Avatar path={profile.avatar_path} name={profile.full_name} size={84} />
        <Text style={{ fontSize: 20, fontWeight: '800', color: theme.text }}>{profile.full_name}</Text>
        <Body muted>{[membership.job_title, membership.employee_number && `#${membership.employee_number}`].filter(Boolean).join(' · ')}</Body>
      </View>

      <Card>
        <ListItem left={<CompanyLogo name={company.trade_name} branding={company.branding} size={32} />}
          title={company.branding?.display_name || company.trade_name} subtitle={`${t('auth.company_id')}: ${company.code}`} />
        <ListItem icon="person-outline" title={t('profile.username')} subtitle={membership.username} />
        {membership.department ? <ListItem icon="people-outline" title={t('employees.department')} subtitle={membership.department} /> : null}
        <ListItem icon="call-outline" title={t('profile.phone')} subtitle={profile.phone ?? '—'} />
        {Number(membership.hourly_rate) > 0 && <ListItem icon="cash-outline" title={t('profile.rate')} subtitle={`${formatUSD(membership.hourly_rate)}/h`} />}
        <ListItem icon="shield-checkmark-outline" title={t('privacy.title')} onPress={() => router.push('/privacy')} />
        {company.branding?.contact_phone || company.branding?.contact_email ? (
          <ListItem icon="help-buoy-outline" title={t('profile.company_contact')}
            subtitle={[company.branding?.contact_phone, company.branding?.contact_email].filter(Boolean).join(' · ')} />
        ) : null}
      </Card>

      {memberships.length > 1 && (
        <Card style={{ gap: 4 }}>
          <Label>{t('profile.switch_company')}</Label>
          {memberships.map((m) => (
            <ListItem key={m.company_id} left={<CompanyLogo name={m.company.trade_name} branding={m.company.branding} size={28} />}
              title={m.company.branding?.display_name || m.company.trade_name} subtitle={m.company.code}
              right={m.company_id === companyId ? <Text style={{ color: theme.primaryText, fontWeight: '700' }}>✓</Text> : undefined}
              onPress={() => switchCompany(m.company_id)} />
          ))}
        </Card>
      )}

      <Card style={{ gap: 4 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Label>{t('notif.title')}</Label>
          {unread.length > 0 && (
            <Text style={{ color: theme.primaryText, fontWeight: '700' }} onPress={async () => {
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
      <Button title={t('auth.sign_out')} variant="ghost" icon="log-out-outline" onPress={async () => { await stopTracking(); await signOut(); }} />
      <Signature />
    </Screen>
  );
}
