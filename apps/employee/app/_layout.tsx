import '../src/tracking'; // registers the background location task at startup
import React, { useEffect } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  AuthProvider, ChangePasswordScreen, I18nProvider, Loading, LoginScreen, ThemeProvider,
  registerForPush, supabase, useAuth, useI18n, useTheme,
} from '@statewide/shared';
import PrivacyConsent from '../src/PrivacyConsent';
import { stopTracking, isTracking } from '../src/tracking';

function Gate() {
  const { session, profile, loading } = useAuth();
  const { t } = useI18n();
  const { theme } = useTheme();

  useEffect(() => { if (profile) registerForPush(); }, [profile?.id]);

  // Never keep tracking without an open shift (after sign-out or a shift closed by an admin)
  useEffect(() => {
    (async () => {
      if (!(await isTracking())) return;
      if (!profile) return stopTracking();
      const { data } = await supabase.from('shifts').select('id').eq('employee_id', profile.id).neq('status', 'closed').maybeSingle();
      if (!data) await stopTracking();
    })();
  }, [profile?.id]);

  if (loading) return <Loading />;
  if (!session || !profile) {
    return (
      <LoginScreen
        subtitle={t('app.employee')}
        onForgot={async (code, username) => { await supabase.rpc('request_password_reset', { p_company_code: code, p_username: username }); }}
      />
    );
  }
  // first access (temporary password or activation link): the person defines a personal password
  if (profile.must_change_password) return <ChangePasswordScreen />;
  if (!profile.privacy_ack_at) return <PrivacyConsent />;

  return (
    <Stack screenOptions={{
      headerStyle: { backgroundColor: theme.card }, headerTintColor: theme.text, headerShadowVisible: false,
      contentStyle: { backgroundColor: theme.bg },
    }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="privacy" options={{ title: t('privacy.title'), presentation: 'modal' }} />
      <Stack.Screen name="activate" options={{ headerShown: false }} />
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
          <AuthProvider app="employee">
            <Themed />
          </AuthProvider>
        </I18nProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

/** A crash shows an error screen with a reload button instead of a blank page. */
export { AppErrorBoundary as ErrorBoundary } from '@statewide/shared';
