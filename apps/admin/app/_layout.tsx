import React, { useEffect } from 'react';
import { Stack, router, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  AuthProvider, ChangePasswordScreen, I18nProvider, Loading, ThemeProvider,
  registerForPush, useAuth, useI18n, useTheme,
} from '@statewide/shared';
import PendingCompany from '../src/PendingCompany';

/**
 * Routes:
 *  (public)/*      ONOOBI landing page, company registration, sign in   — no session
 *  (tabs)/*        Company Admin (branded with the selected company)    — staff of a company
 *  platform/*      ONOOBI Super Admin                                   — platform admins only
 */
function Gate() {
  const { session, profile, loading, company, isPlatformAdmin, memberships } = useAuth();
  const { t } = useI18n();
  const { theme } = useTheme();
  const segments = useSegments() as string[];
  const inPublic = segments[0] === '(public)';
  const inPlatform = segments[0] === 'platform';
  const authed = !!session && !!profile;

  useEffect(() => { if (profile) registerForPush(); }, [profile?.id]);

  useEffect(() => {
    if (loading) return;
    if (!authed && !inPublic) router.replace('/welcome');
    else if (authed && inPublic && segments[1] !== 'signup' && segments[1] !== 'setup') router.replace(memberships.length ? '/' : '/platform');
    else if (authed && inPlatform && !isPlatformAdmin) router.replace('/');
    else if (authed && !inPlatform && !memberships.length && isPlatformAdmin) router.replace('/platform');
  }, [loading, authed, inPublic, inPlatform, isPlatformAdmin, memberships.length]);

  if (loading) return <Loading />;
  if (authed && profile!.must_change_password) return <ChangePasswordScreen />;
  if (authed && !inPlatform && !inPublic && company?.status === 'pending') return <PendingCompany />;

  return (
    <Stack screenOptions={{
      headerStyle: { backgroundColor: theme.card }, headerTintColor: theme.text, headerShadowVisible: false,
      headerTitleStyle: { fontWeight: '700' }, contentStyle: { backgroundColor: theme.bg }, headerBackTitle: t('common.back'),
    }}>
      <Stack.Screen name="(public)" options={{ headerShown: false }} />
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="platform" options={{ headerShown: false }} />
      <Stack.Screen name="employee/[id]" options={{ title: t('employees.title') }} />
      <Stack.Screen name="access" options={{ title: t('access.title'), presentation: 'modal' }} />
      <Stack.Screen name="site/[id]" options={{ title: t('sites.title') }} />
      <Stack.Screen name="shift/[id]" options={{ title: t('shift.title') }} />
      <Stack.Screen name="notifications" options={{ title: t('notif.title') }} />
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
          <AuthProvider app="admin">
            <Themed />
          </AuthProvider>
        </I18nProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

/** A crash shows an error screen with a reload button instead of a blank page. */
export { AppErrorBoundary as ErrorBoundary } from '@statewide/shared';
