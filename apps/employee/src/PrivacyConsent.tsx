import React, { useState } from 'react';
import { Body, Button, Card, Label, Logo, Screen, supabase, useAuth, useI18n, spacing } from '@statewide/shared';

export function PrivacyText() {
  const { t } = useI18n();
  const items = ['privacy.p1', 'privacy.p2', 'privacy.p3', 'privacy.p4', 'privacy.p5', 'privacy.p6'] as const;
  return (
    <Card style={{ gap: spacing(3) }}>
      <Label>{t('privacy.title')}</Label>
      {items.map((k) => <Body key={k}>• {t(k)}</Body>)}
    </Card>
  );
}

export default function PrivacyConsent() {
  const { t } = useI18n();
  const { refreshProfile, signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  return (
    <Screen>
      <Logo size={36} />
      <Body bold style={{ fontSize: 22 }}>{t('privacy.consent_title')}</Body>
      <Body muted>{t('privacy.consent_intro')}</Body>
      <PrivacyText />
      <Button title={t('privacy.accept')} big loading={busy} onPress={async () => {
        setBusy(true);
        await supabase.rpc('ack_privacy');
        await refreshProfile();
        setBusy(false);
      }} />
      <Button title={t('auth.sign_out')} variant="ghost" onPress={signOut} />
    </Screen>
  );
}
