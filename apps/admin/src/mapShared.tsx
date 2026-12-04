import React from 'react';
import { Text, View } from 'react-native';
import { statusColor, useI18n, useTheme } from '@statewide/shared';
import type { LiveMember } from './useLiveTeam';

export const DEFAULT_REGION = { latitude: 42.36, longitude: -71.06, latitudeDelta: 0.4, longitudeDelta: 0.4 }; // Boston area

export function memberColor(theme: ReturnType<typeof useTheme>['theme'], m: LiveMember) {
  if (m.state === 'closed') return statusColor(theme, 'closed');
  if (m.stale || m.state === 'unknown') return statusColor(theme, 'unknown');
  return statusColor(theme, m.state as any);
}

export const initialsOf = (name: string) => name.split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();

export function MapLegend() {
  const { theme } = useTheme();
  const { t } = useI18n();
  const items = ['working', 'break', 'traveling', 'outside', 'closed', 'unknown'] as const;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 4 }}>
      {items.map((k) => (
        <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: statusColor(theme, k) }} />
          <Text style={{ color: theme.textMuted, fontSize: 12, fontWeight: '600' }}>{t(`legend.${k}`)}</Text>
        </View>
      ))}
    </View>
  );
}
