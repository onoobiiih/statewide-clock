import React, { useEffect } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  AuthProvider, ChangePasswordScreen, I18nProvider, Loading, LoginScreen, ThemeProvider,
  registerForPush, useAuth, useI18n, useTheme,
} from '@statewide/shared';

function Gate() {
  const { session, profile, loading } = useAuth();
  const { t } = useI18n();
  const { theme } = useTheme();
  useEffect(() => { if (profile) registerForPush(); }, [profile?.id]);

  if (loading) return <Loading />;
  if (!session || !profile) return <LoginScreen subtitle={t('app.admin')} identifierLabel={t('auth.email_or_username')} />;
  if (profile.must_change_password) return <ChangePasswordScreen />;

  return (
    <Stack screenOptions={{
      headerStyle: { backgroundColor: theme.card }, headerTintColor: theme.text, headerShadowVisible: false,
      headerTitleStyle: { fontWeight: '800' }, contentStyle: { backgroundColor: theme.bg }, headerBackTitle: t('common.back'),
    }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="employee/[id]" options={{ title: t('employees.title') }} />
      <Stack.Screen name="site/[id]" options={{ title: t('sites.title') }} />
      <Stack.Screen name="shift/[id]" options={{ title: t('shift.title') }} />
      <Stack.Screen name="reports" options={{ title: t('reports.title') }} />
      <Stack.Screen name="corrections" options={{ title: t('corrections.title') }} />
      <Stack.Screen name="notifications" options={{ title: t('notif.title') }} />
      <Stack.Screen name="settings" options={{ title: t('settings.title') }} />
      <Stack.Screen name="audit" options={{ title: t('audit.title') }} />
    </Stack>
  );
}

function Themed() {
  const { theme } = useTheme();
  return (<><StatusBar style={theme.mode === 'dark' ? 'light' : 'dark'} /><Gate /></>);
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <I18nProvider>
          <AuthProvider role="admin">
            <Themed />
          </AuthProvider>
        </I18nProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
