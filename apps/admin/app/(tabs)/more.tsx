import React from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import {
  Body, Card, Chip, CompanyLogo, Label, ListItem, Row, Screen, Segmented, Signature, LANGS, ONOOBI,
  confirmAsk, useAuth, useI18n, useTheme, spacing,
} from '@statewide/shared';
import type { Permission } from '@statewide/shared';

type Icon = React.ComponentProps<typeof ListItem>['icon'];

/** Phones: everything that does not fit in the bottom bar. Desktop: company switch + preferences. */
export default function More() {
  const { t, lang, setLang } = useI18n();
  const { pref, setPref } = useTheme();
  const { company, companyId, memberships, isPlatformAdmin, can, switchCompany, signOut, profile } = useAuth();

  const links: { href: string; title: string; icon: Icon; perm?: Permission }[] = [
    { href: '/timesheets', title: t('nav.timesheets'), icon: 'time-outline', perm: 'timesheets.approve' },
    { href: '/reports', title: t('nav.reports'), icon: 'stats-chart-outline', perm: 'reports.view' },
    { href: '/branding', title: t('nav.branding'), icon: 'color-palette-outline', perm: 'branding.manage' },
    { href: '/subscription', title: t('nav.subscription'), icon: 'card-outline' },
    { href: '/settings', title: t('nav.settings'), icon: 'settings-outline', perm: 'settings.manage' },
    { href: '/notifications', title: t('notif.title'), icon: 'notifications-outline' },
    { href: '/audit', title: t('audit.title'), icon: 'document-text-outline', perm: 'settings.manage' },
  ];

  return (
    <Screen>
      {company && (
        <Card style={{ gap: spacing(2) }}>
          <Row gap={3}>
            <CompanyLogo name={company.trade_name} branding={company.branding} size={40} />
            <View style={{ flex: 1 }}>
              <Body bold>{company.branding?.display_name || company.trade_name}</Body>
              <Body muted>{`${t('company.id')}: ${company.code} · ${profile?.full_name ?? ''}`}</Body>
            </View>
          </Row>
        </Card>
      )}

      <Card style={{ paddingVertical: 0 }}>
        {links.filter((l) => !l.perm || can(l.perm)).map((l) => (
          <ListItem key={l.href} title={l.title} icon={l.icon} onPress={() => router.push(l.href as any)} />
        ))}
      </Card>

      {(memberships.length > 1 || isPlatformAdmin) && (
        <>
          <Label>{t('nav.switch')}</Label>
          <Card style={{ paddingVertical: 0 }}>
            {memberships.map((m) => (
              <ListItem key={m.company_id} title={m.company.trade_name} subtitle={`${m.company.code} · ${t(`role.${m.role}` as any)}`}
                icon={m.company_id === companyId ? 'checkmark-circle' : 'business-outline'}
                onPress={() => { switchCompany(m.company_id); router.replace('/'); }} />
            ))}
            {isPlatformAdmin && <ListItem title="ONOOBI Super Admin" icon="planet-outline" onPress={() => router.push('/platform')} />}
          </Card>
        </>
      )}

      <Label>{t('settings.preferences')}</Label>
      <Card style={{ gap: spacing(3) }}>
        <Row gap={2} style={{ flexWrap: 'wrap' }}>
          {LANGS.map((l) => <Chip key={l.code} label={l.label} selected={lang === l.code} onPress={() => setLang(l.code)} />)}
        </Row>
        <Segmented value={pref} onChange={setPref} options={[
          { value: 'system', label: t('settings.theme_system') }, { value: 'light', label: t('settings.theme_light') }, { value: 'dark', label: t('settings.theme_dark') },
        ]} />
      </Card>

      <Card style={{ paddingVertical: 0 }}>
        <ListItem title={t('auth.sign_out')} icon="log-out-outline" onPress={async () => {
          if (await confirmAsk({ title: t('auth.sign_out'), message: t('auth.sign_out_confirm'), confirmText: t('auth.sign_out'), cancelText: t('common.cancel'), destructive: true })) signOut();
        }} />
      </Card>
      <Signature />
      <Label>{`${ONOOBI.name} ${ONOOBI.version}`}</Label>
    </Screen>
  );
}
