import React from 'react';
import { Text, View } from 'react-native';
import { Banner, Body, Button, CompanyLogo, Label, Logo, Screen, Signature, useAuth, useI18n, useTheme, spacing, radius } from '@statewide/shared';

/** Shown to the owner of a company that is waiting for ONOOBI approval. */
export default function PendingCompany() {
  const { t } = useI18n();
  const { theme } = useTheme();
  const { company, signOut, refresh } = useAuth();
  if (!company) return null;
  return (
    <Screen>
      <View style={{ maxWidth: 560, width: '100%', alignSelf: 'center', gap: spacing(5), paddingTop: spacing(8) }}>
        <Logo size={30} />
        <View style={{ padding: spacing(6), borderRadius: radius.lg, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.card, gap: spacing(3), alignItems: 'flex-start' }}>
          <CompanyLogo name={company.trade_name} branding={company.branding} size={44} />
          <Text style={{ fontSize: 24, fontWeight: '800', color: theme.text }}>{company.trade_name}</Text>
          <Label>{t('auth.company_id')}</Label>
          <Text selectable style={{ fontSize: 28, fontWeight: '800', color: theme.primaryText, letterSpacing: 1 }}>{company.code}</Text>
        </View>
        <Banner tone="info" text={t('signup.pending')} />
        <Body muted>{t('pending.body')}</Body>
        <Button title={t('pending.check')} icon="refresh" variant="secondary" onPress={refresh} />
        <Button title={t('auth.sign_out')} variant="ghost" onPress={signOut} />
        <Signature />
      </View>
    </Screen>
  );
}
