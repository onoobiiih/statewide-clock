import React from 'react';
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme';
import { useI18n } from '../i18n';
import { formatDistance, formatTime } from '../format';
import type { TimeEvent } from '../types';
import type { IconName } from './ui';

const ICON: Record<TimeEvent['type'], IconName> = {
  clock_in: 'play-circle', start_break: 'cafe', end_break: 'refresh-circle',
  site_depart: 'car', site_arrive: 'flag', clock_out: 'stop-circle',
};

/** Read-only timeline of time records. Superseded originals stay visible (struck through). */
export function EventTimeline({ events, siteName, tz }: { events: TimeEvent[]; siteName: (id: string | null) => string; tz: string }) {
  const { theme } = useTheme();
  const { t, lang } = useI18n();
  const sorted = [...events].sort((a, b) => a.event_time.localeCompare(b.event_time) || (a.superseded_by ? -1 : 1));
  return (
    <View style={{ gap: 0 }}>
      {sorted.map((e, i) => {
        const old = !!e.superseded_by || e.validation_status === 'rejected';
        const color = e.type === 'clock_in' ? theme.success : e.type === 'clock_out' ? theme.primary
          : e.type === 'start_break' ? theme.warning : '#3B82F6';
        return (
          <View key={e.id} style={{ flexDirection: 'row', gap: 12, opacity: old ? 0.5 : 1 }}>
            <View style={{ alignItems: 'center', width: 26 }}>
              <Ionicons name={ICON[e.type]} size={24} color={color} />
              {i < sorted.length - 1 ? <View style={{ width: 2, flex: 1, backgroundColor: theme.border, marginVertical: 2 }} /> : null}
            </View>
            <View style={{ flex: 1, paddingBottom: 14 }}>
              <Text style={{ color: theme.text, fontWeight: '700', textDecorationLine: old ? 'line-through' : 'none' }}>
                {formatTime(e.event_time, lang, tz)} · {t(('event.' + e.type) as any)}
              </Text>
              <Text style={{ color: theme.textMuted, fontSize: 13 }}>
                {e.type === 'site_depart' ? `${siteName(e.site_id)} → ${siteName(e.target_site_id)}` : siteName(e.site_id)}
                {e.distance_m != null ? ` · ${formatDistance(e.distance_m)}` : ''}
                {e.accuracy_m != null ? ` · ±${Math.round(e.accuracy_m)} m` : ''}
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                {e.validation_status === 'pending' && <Tag text={t('badge.pending')} color={theme.orange} />}
                {e.validation_status === 'rejected' && <Tag text={t('badge.rejected')} color={theme.danger} />}
                {e.superseded_by && <Tag text={t('badge.replaced')} color={theme.neutral} />}
                {e.source === 'correction' && <Tag text={t('badge.corrected')} color="#3B82F6" />}
                {e.source === 'manual_admin' && <Tag text={t('badge.admin')} color="#8B5CF6" />}
                {e.source === 'offline_sync' && <Tag text={t('badge.offline')} color={theme.neutral} />}
                {e.is_mocked && <Tag text={t('badge.mocked')} color={theme.danger} />}
              </View>
              {e.note ? <Text style={{ color: theme.textMuted, fontSize: 12, marginTop: 2 }}>“{e.note}”</Text> : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

function Tag({ text, color }: { text: string; color: string }) {
  return (
    <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: color + '22' }}>
      <Text style={{ color, fontSize: 11, fontWeight: '700' }}>{text}</Text>
    </View>
  );
}
