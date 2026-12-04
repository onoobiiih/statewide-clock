import React, { useState } from 'react';
import { Text } from 'react-native';
import { router } from 'expo-router';
import {
  Avatar, Button, Card, Empty, Field, ListItem, Row, Screen, Segmented, StatusPill, Title,
  formatUSD, useAuth, useI18n, useTheme,
} from '@statewide/shared';
import { useLiveTeam } from '../../src/useLiveTeam';
import { memberColor } from '../../src/LiveMap';

export default function Employees() {
  const { t } = useI18n();
  const { theme } = useTheme();
  const { can } = useAuth();
  const team = useLiveTeam();
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<'active' | 'staff' | 'inactive'>('active');

  const list = team.members.filter((m) => {
    const ms = m.membership;
    if (tab === 'inactive' ? ms.status === 'active' : ms.status !== 'active') return false;
    if (tab === 'staff' && ms.role === 'employee') return false;
    const s = q.trim().toLowerCase();
    return !s || [m.profile.full_name, ms.username, ms.employee_number, ms.job_title, ms.department, m.profile.phone]
      .some((v) => v?.toLowerCase().includes(s));
  });

  return (
    <Screen refreshing={team.loading} onRefresh={team.reload}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Title sub={t('employees.count', { n: team.members.length })}>{t('nav.employees')}</Title>
        {can('employees.manage') && <Button title={t('common.add')} icon="person-add-outline" onPress={() => router.push('/employee/new')} />}
      </Row>
      <Field placeholder={t('common.search')} value={q} onChangeText={setQ} autoCapitalize="none" />
      <Segmented value={tab} onChange={setTab} options={[
        { value: 'active', label: t('employees.active') },
        { value: 'staff', label: t('employees.staff') },
        { value: 'inactive', label: t('employees.inactive') },
      ]} />
      <Card>
        {list.length === 0 && <Empty icon="people-outline" text={t('employees.empty')} />}
        {list.map((m) => {
          const ms = m.membership;
          const open = m.shift && m.shift.status !== 'closed';
          return (
            <ListItem key={ms.id}
              left={<Avatar path={m.profile.avatar_path} name={m.profile.full_name} size={42} ring={open ? memberColor(theme, m) : undefined} />}
              title={m.profile.full_name}
              subtitle={[ms.job_title, ms.employee_number && `#${ms.employee_number}`, can('payroll.view') && Number(ms.hourly_rate) > 0 ? `${formatUSD(ms.hourly_rate)}/h` : null].filter(Boolean).join(' · ')}
              right={ms.status !== 'active' ? <StatusPill status="closed" label={t(`member_status.${ms.status}`)} />
                : ms.role !== 'employee' ? <Text style={{ color: theme.textMuted, fontWeight: '700', fontSize: 12 }}>{t(`role.${ms.role}`)}</Text>
                  : open ? <StatusPill status={m.shift!.status} outside={m.state === 'outside'} label={t(`status.${m.shift!.status}`)} /> : undefined}
              onPress={() => router.push(`/employee/${ms.user_id}`)} />
          );
        })}
      </Card>
    </Screen>
  );
}
