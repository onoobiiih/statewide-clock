import React from 'react';
import { router } from 'expo-router';
import {
  Button, Card, Empty, ListItem, Screen,
  formatDateTime, notificationTitle, supabase, useAuth, useCompanySettings, useI18n, useLoader, useRealtime,
} from '@statewide/shared';
import type { AppNotification } from '@statewide/shared';

const ICONS: Record<string, any> = {
  clock_in: 'play-circle', clock_out: 'stop-circle', late: 'alarm', left_area: 'walk', forgot_clock_out: 'help-circle',
  correction_request: 'create', gps_lost: 'cloud-offline', shift_limit: 'hourglass', mock_location: 'warning',
  password_reset_request: 'key', site_assigned: 'business',
};

export default function Notifications() {
  const { t, lang } = useI18n();
  const { tz } = useCompanySettings();
  const { companyId } = useAuth();
  const { data, loading, reload } = useLoader(async () => {
    const { data } = await supabase.from('notifications').select('*').eq('company_id', companyId!).is('recipient_id', null)
      .order('created_at', { ascending: false }).limit(200);
    return (data ?? []) as AppNotification[];
  }, [companyId]);
  useRealtime('notifs-' + companyId, [['notifications', `company_id=eq.${companyId}`]], reload, !!companyId);

  const unread = (data ?? []).filter((n) => !n.read_at).map((n) => n.id);
  const open = async (n: AppNotification) => {
    if (!n.read_at) await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', n.id);
    if (n.type === 'correction_request') router.push('/timesheets');
    else if (n.data?.shift_id) router.push(`/shift/${n.data.shift_id}`);
    else if (n.data?.employee_id) router.push(`/employee/${n.data.employee_id}`);
    reload();
  };

  return (
    <Screen edges={['bottom']} refreshing={loading} onRefresh={reload}>
      {unread.length > 0 && (
        <Button title={t('notif.mark_all')} variant="secondary" icon="checkmark-done" onPress={async () => {
          await supabase.from('notifications').update({ read_at: new Date().toISOString() }).in('id', unread);
          reload();
        }} />
      )}
      <Card>
        {!data?.length && <Empty icon="notifications-off-outline" text={t('notif.empty')} />}
        {data?.map((n) => (
          <ListItem key={n.id} icon={ICONS[n.type] ?? 'notifications'} onPress={() => open(n)}
            title={(n.read_at ? '' : '● ') + notificationTitle(t, n.type, n.title)}
            subtitle={`${n.body}\n${formatDateTime(n.created_at, lang, tz)}`} />
        ))}
      </Card>
    </Screen>
  );
}
