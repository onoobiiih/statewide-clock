import React, { useState } from 'react';
import { router } from 'expo-router';
import {
  Avatar, Button, Card, Empty, Field, ListItem, Row, Screen, Segmented, StatusPill, Title,
  formatUSD, useI18n, useTheme,
} from '@statewide/shared';
import { useLiveTeam } from '../../src/useLiveTeam';
import { memberColor } from '../../src/LiveMap';

export default function Employees() {
  const { t } = useI18n();
  const { theme } = useTheme();
  const team = useLiveTeam();
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<'active' | 'inactive'>('active');

  const list = team.members.filter((m) => {
    const p = m.profile;
    const isActive = p.active && !p.blocked;
    if ((tab === 'active') !== isActive) return false;
    const s = q.trim().toLowerCase();
    return !s || [p.full_name, p.username, p.employee_number, p.job_title, p.phone].some((v) => v?.toLowerCase().includes(s));
  });

  return (
    <Screen refreshing={team.loading} onRefresh={team.reload}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Title sub={t('employees.count', { n: team.members.length })}>{t('tab.employees')}</Title>
        <Button title={t('common.add')} icon="person-add" onPress={() => router.push('/employee/new')} />
      </Row>
      <Field placeholder={t('common.search')} value={q} onChangeText={setQ} autoCapitalize="none" />
      <Segmented value={tab} onChange={setTab} options={[
        { value: 'active', label: t('employees.active') },
        { value: 'inactive', label: t('employees.inactive') },
      ]} />
      <Card>
        {list.length === 0 && <Empty icon="people-outline" text={t('employees.empty')} />}
        {list.map((m) => (
          <ListItem key={m.profile.id}
            left={<Avatar path={m.profile.avatar_path} name={m.profile.full_name} size={44} ring={m.shift && m.shift.status !== 'closed' ? memberColor(theme, m) : undefined} />}
            title={m.profile.full_name}
            subtitle={[m.profile.job_title, m.profile.employee_number && `#${m.profile.employee_number}`, `${formatUSD(m.profile.hourly_rate)}/h`].filter(Boolean).join(' · ')}
            right={m.profile.blocked ? <StatusPill status="closed" label={t('employees.blocked')} />
              : m.shift && m.shift.status !== 'closed' ? <StatusPill status={m.shift.status} outside={m.state === 'outside'} label={t(`status.${m.shift.status}`)} /> : undefined}
            onPress={() => router.push(`/employee/${m.profile.id}`)} />
        ))}
      </Card>
    </Screen>
  );
}
