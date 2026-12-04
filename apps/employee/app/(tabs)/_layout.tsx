import React from 'react';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Logo, useI18n, useIsWideWeb, useTheme } from '@statewide/shared';
import { View } from 'react-native';

export default function TabsLayout() {
  const { t } = useI18n();
  const { theme } = useTheme();
  const wide = useIsWideWeb(); // desktop browser → sidebar navigation
  const icon = (name: React.ComponentProps<typeof Ionicons>['name']) =>
    ({ color, size }: { color: string; size: number }) => <Ionicons name={name} color={color} size={size} />;
  return (
    <Tabs screenOptions={{
      headerShown: false,
      tabBarPosition: wide ? 'left' : 'bottom',
      tabBarVariant: wide ? 'material' : 'uikit',
      tabBarLabelPosition: wide ? 'beside-icon' : undefined,
      ...(wide ? { tabBarHeader: () => <View style={{ padding: 16, paddingBottom: 24 }}><Logo size={30} /></View> } : {}),
      tabBarActiveTintColor: theme.primary,
      tabBarInactiveTintColor: theme.textMuted,
      tabBarStyle: { backgroundColor: theme.card, borderTopColor: theme.border, borderRightColor: theme.border, ...(wide ? { width: 240 } : {}) },
      tabBarLabelStyle: { fontWeight: '600' },
    }}>
      <Tabs.Screen name="index" options={{ title: t('tab.clock'), tabBarIcon: icon('time') }} />
      <Tabs.Screen name="history" options={{ title: t('tab.history'), tabBarIcon: icon('calendar') }} />
      <Tabs.Screen name="requests" options={{ title: t('tab.requests'), tabBarIcon: icon('create') }} />
      <Tabs.Screen name="profile" options={{ title: t('tab.profile'), tabBarIcon: icon('person-circle') }} />
    </Tabs>
  );
}

/** A crash shows an error screen with a reload button instead of a blank page. */
export { AppErrorBoundary as ErrorBoundary } from '@statewide/shared';
