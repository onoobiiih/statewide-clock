import React from 'react';
import { Text, View } from 'react-native';
import { useI18n, useTheme } from '@statewide/shared';
import type { CompanyStatus } from '@statewide/shared';

export interface PlatformCompany {
  id: string; code: string; trade_name: string; legal_name: string | null; status: CompanyStatus; status_reason: string | null;
  plan_id: string | null; plan_name: string | null; employees: number; owner_name: string | null; email: string | null; phone: string | null;
  industry: string | null; city: string | null; state: string | null; created_at: string; trial_ends_at: string | null; subscription_status: string | null;
}

export function money(cents: number | null | undefined, currency = 'USD') {
  if (cents == null) return null;
  return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
}

export function StatusBadge({ status }: { status: CompanyStatus }) {
  const { theme } = useTheme();
  const { t } = useI18n();
  const c = { active: theme.success, trial: theme.accent, pending: theme.warning, suspended: theme.danger, rejected: theme.neutral }[status];
  return (
    <View style={{ borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, backgroundColor: c + '22' }}>
      <Text style={{ color: c, fontWeight: '700', fontSize: 12 }}>{t(`company.status_${status}` as any)}</Text>
    </View>
  );
}
