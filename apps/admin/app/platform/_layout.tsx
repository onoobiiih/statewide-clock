import React from 'react';
import { Pressable } from 'react-native';
import { Stack, router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, useI18n, useTheme } from '@statewide/shared';

/** ONOOBI Super Admin — platform-level area (guarded in the root layout). */
export default function PlatformLayout() {
  const { theme } = useTheme();
  const { t } = useI18n();
  const { memberships } = useAuth();
  return (
    <Stack screenOptions={{
      headerStyle: { backgroundColor: theme.card }, headerTintColor: theme.text, headerShadowVisible: false,
      headerTitleStyle: { fontWeight: '700' }, contentStyle: { backgroundColor: theme.bg }, headerBackTitle: t('common.back'),
    }}>
      <Stack.Screen name="index" options={{
        title: 'ONOOBI Super Admin',
        headerRight: () => memberships.length ? (
          <Pressable onPress={() => router.replace('/')} style={{ paddingHorizontal: 12 }}>
            <Ionicons name="business-outline" size={22} color={theme.primaryText} />
          </Pressable>
        ) : null,
      }} />
      <Stack.Screen name="company/[id]" options={{ title: t('platform.company') }} />
      <Stack.Screen name="plans" options={{ title: t('platform.plans') }} />
      <Stack.Screen name="settings" options={{ title: t('platform.settings') }} />
    </Stack>
  );
}
