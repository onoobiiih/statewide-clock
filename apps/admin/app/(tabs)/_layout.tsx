import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { Tabs, router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { CompanyLogo, useAuth, useI18n, useIsWideWeb, useTheme } from '@statewide/shared';
import type { Permission } from '@statewide/shared';

type Icon = React.ComponentProps<typeof Ionicons>['name'];

/** Company Admin navigation: sidebar on desktop browsers, 5 bottom tabs (+ More) on phones. */
export default function TabsLayout() {
  const { t } = useI18n();
  const { theme } = useTheme();
  const { company, can, isPlatformAdmin, memberships } = useAuth();
  const wide = useIsWideWeb();
  const icon = (name: Icon) => ({ color, size }: { color: string; size: number }) => <Ionicons name={name} color={color} size={size - 2} />;
  // hide = not shown in the bar (still reachable via "More" on phones)
  const item = (name: string, title: string, ic: Icon, opts: { mobile?: boolean; perm?: Permission } = {}) => {
    const allowed = !opts.perm || can(opts.perm);
    const visible = allowed && (wide || !!opts.mobile);
    return (
      <Tabs.Screen key={name} name={name} options={{
        title, tabBarIcon: icon(ic),
        href: allowed ? undefined : null,
        tabBarItemStyle: visible ? undefined : { display: 'none' },
      }} />
    );
  };

  return (
    <Tabs screenOptions={{
      headerShown: false,
      tabBarPosition: wide ? 'left' : 'bottom',
      tabBarVariant: wide ? 'material' : 'uikit',
      tabBarLabelPosition: wide ? 'beside-icon' : undefined,
      tabBarActiveTintColor: theme.primaryText,
      tabBarInactiveTintColor: theme.textMuted,
      tabBarActiveBackgroundColor: wide ? theme.primarySoft : undefined,
      tabBarStyle: { backgroundColor: theme.card, borderTopColor: theme.border, borderRightColor: theme.border, ...(wide ? { width: 248 } : {}) },
      tabBarLabelStyle: { fontWeight: '600' },
      ...(wide ? {
        tabBarHeader: () => (
          <View style={{ padding: 16, paddingBottom: 20, gap: 10 }}>
            {company && <CompanyLogo name={company.trade_name} branding={company.branding} size={34} />}
            <Text style={{ color: theme.text, fontWeight: '800', fontSize: 15 }} numberOfLines={1}>{company?.branding?.display_name || company?.trade_name}</Text>
            <Text style={{ color: theme.textMuted, fontSize: 12 }}>{company?.code}</Text>
            {(memberships.length > 1 || isPlatformAdmin) && (
              <Pressable onPress={() => router.push('/more')}><Text style={{ color: theme.primaryText, fontSize: 12, fontWeight: '700' }}>{t('nav.switch')}</Text></Pressable>
            )}
          </View>
        ),
      } : {}),
    }}>
      {item('index', t('nav.overview'), 'grid-outline', { mobile: true })}
      {item('map', t('nav.live_map'), 'map-outline', { mobile: true, perm: 'map.view' })}
      {item('employees', t('nav.employees'), 'people-outline', { mobile: true })}
      {item('sites', t('nav.job_sites'), 'business-outline', { mobile: true })}
      {item('timesheets', t('nav.timesheets'), 'time-outline', { perm: 'timesheets.approve' })}
      {item('reports', t('nav.reports'), 'stats-chart-outline', { perm: 'reports.view' })}
      {item('branding', t('nav.branding'), 'color-palette-outline', { perm: 'branding.manage' })}
      {item('subscription', t('nav.subscription'), 'card-outline')}
      {item('settings', t('nav.settings'), 'settings-outline', { perm: 'settings.manage' })}
      <Tabs.Screen name="more" options={{ title: t('tab.more'), tabBarIcon: icon('menu-outline'), tabBarItemStyle: wide ? { display: 'none' } : undefined }} />
    </Tabs>
  );
}


/** A crash shows an error screen with a reload button instead of a blank page. */
export { AppErrorBoundary as ErrorBoundary } from '@statewide/shared';
