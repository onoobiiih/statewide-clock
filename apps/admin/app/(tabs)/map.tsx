import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Avatar, Body, Button, Chip, Row, StatusPill, formatClock, formatDistance, formatTime, haversine,
  useI18n, useNow, useTheme, radius, spacing,
} from '@statewide/shared';
import { useLiveTeam, LiveMember } from '../../src/useLiveTeam';
import { LiveMap, MapLegend, memberColor } from '../../src/LiveMap';

type Filter = 'all' | 'working' | 'break' | 'outside' | 'gps';

export default function MapScreen() {
  const { t, lang } = useI18n();
  const { theme } = useTheme();
  const team = useLiveTeam();
  const now = useNow(1000);
  const [filter, setFilter] = useState<Filter>('all');
  const [sel, setSel] = useState<LiveMember | null>(null);

  const visible = team.members.filter((m) => {
    if (!m.shift) return false;
    switch (filter) {
      case 'working': return m.state === 'working';
      case 'break': return m.state === 'break';
      case 'outside': return m.state === 'outside';
      case 'gps': return m.stale && m.state !== 'closed';
      default: return true;
    }
  });
  const selected = sel ? team.members.find((m) => m.profile.id === sel.profile.id) ?? sel : null;
  const site = selected?.shift?.current_site_id ? team.sites.find((s) => s.id === selected.shift!.current_site_id) : undefined;

  return (
    <View style={{ flex: 1, backgroundColor: theme.bg }}>
      <LiveMap members={visible} sites={team.sites} onSelect={setSel} />
      <SafeAreaView edges={['top']} style={{ position: 'absolute', top: 0, left: 0, right: 0 }}>
        <View style={{ margin: spacing(3), padding: spacing(3), borderRadius: radius.lg, backgroundColor: theme.card + 'F2', gap: 8 }}>
          <Row gap={2} style={{ flexWrap: 'wrap' }}>
            {(['all', 'working', 'break', 'outside', 'gps'] as Filter[]).map((f) => (
              <Chip key={f} label={t(`map.filter_${f}`)} selected={filter === f} onPress={() => setFilter(f)} />
            ))}
          </Row>
          <MapLegend />
        </View>
      </SafeAreaView>

      {selected?.shift && (
        <View style={{ position: 'absolute', left: spacing(3), right: spacing(3), bottom: spacing(3), backgroundColor: theme.card,
          borderRadius: radius.lg, padding: spacing(4), gap: 8, borderWidth: 1, borderColor: theme.border, elevation: 6,
          shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 10 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Row gap={3} style={{ flex: 1 }}>
              <Avatar path={selected.profile.avatar_path} name={selected.profile.full_name} size={48} ring={memberColor(theme, selected)} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 17, fontWeight: '800', color: theme.text }} numberOfLines={1}>{selected.profile.full_name}</Text>
                <StatusPill status={selected.stale && selected.state !== 'closed' ? 'unknown' : selected.shift.status}
                  outside={selected.state === 'outside'} label={t(`legend.${selected.stale && selected.state !== 'closed' ? 'unknown' : selected.state === 'outside' ? 'outside' : selected.shift.status}`)} />
              </View>
            </Row>
            <Pressable onPress={() => setSel(null)} hitSlop={10}><Ionicons name="close" size={22} color={theme.textMuted} /></Pressable>
          </Row>
          <Body>{t('map.site')}: <Body bold>{site?.name ?? (selected.shift.status === 'traveling' ? t('status.traveling') : '—')}</Body></Body>
          <Body muted>
            {t('map.clock_in')}: {formatTime(selected.shift.clock_in_at, lang, team.tz)}
            {'  ·  '}{t('map.elapsed')}: {formatClock((selected.shift.clock_out_at ? new Date(selected.shift.clock_out_at) : now).getTime() - new Date(selected.shift.clock_in_at).getTime())}
          </Body>
          <Body muted>
            {t('map.last_gps')}: {selected.shift.last_seen_at ? formatTime(selected.shift.last_seen_at, lang, team.tz) : '—'}
            {selected.shift.last_accuracy_m != null ? ` (±${Math.round(selected.shift.last_accuracy_m)} m)` : ''}
            {site && selected.shift.last_lat != null ? ` · ${formatDistance(haversine(selected.shift.last_lat, selected.shift.last_lng!, site.latitude, site.longitude))}` : ''}
          </Body>
          <Button title={t('map.view_route')} icon="trail-sign-outline" variant="secondary" onPress={() => router.push(`/shift/${selected.shift!.id}`)} />
        </View>
      )}
    </View>
  );
}
