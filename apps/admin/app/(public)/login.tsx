import React from 'react';
import { Pressable, Text } from 'react-native';
import { router } from 'expo-router';
import { LoginScreen, useI18n, useTheme } from '@statewide/shared';

export default function Login() {
  const { t } = useI18n();
  const { theme } = useTheme();
  return (
    <LoginScreen
      subtitle={t('app.admin')}
      footer={
        <Pressable onPress={() => router.push('/signup')}>
          <Text style={{ textAlign: 'center', color: theme.textMuted }}>
            {t('login.no_company')} <Text style={{ color: theme.primaryText, fontWeight: '700' }}>{t('landing.cta_company')}</Text>
          </Text>
        </Pressable>
      }
    />
  );
}
