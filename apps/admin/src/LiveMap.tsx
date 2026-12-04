import React, { useEffect, useMemo, useRef } from 'react';
import { Text, View } from 'react-native';
import MapView, { Circle, Marker, PROVIDER_GOOGLE, Polyline } from 'react-native-maps';
import { useTheme } from '@statewide/shared';
import { DEFAULT_REGION, memberColor, MapLegend, initialsOf } from './mapShared';
import type { WorkSite } from '@statewide/shared';
import type { LiveMember } from './useLiveTeam';

export { DEFAULT_REGION, memberColor, MapLegend };

export function LiveMap({ members, sites, onSelect, height, trail, interactive = true, satellite = false }: {
  members: LiveMember[]; sites: WorkSite[]; onSelect?: (m: LiveMember) => void; height?: number;
  trail?: { latitude: number; longitude: number }[]; interactive?: boolean; satellite?: boolean;
}) {
  const { theme } = useTheme();
  const ref = useRef<MapView>(null);
  const located = members.filter((m) => m.shift?.last_lat != null);

  const points = useMemo(() => [
    ...located.map((m) => ({ latitude: m.shift!.last_lat!, longitude: m.shift!.last_lng! })),
    ...sites.filter((s) => s.active).map((s) => ({ latitude: s.latitude, longitude: s.longitude })),
    ...(trail ?? []),
  ], [located.length, sites.length, trail?.length]);

  useEffect(() => {
    if (points.length && ref.current) {
      const id = setTimeout(() => ref.current?.fitToCoordinates(points, {
        edgePadding: { top: 60, right: 60, bottom: 60, left: 60 }, animated: true,
      }), 400);
      return () => clearTimeout(id);
    }
  }, [points.length]);

  return (
    <MapView
      ref={ref}
      provider={PROVIDER_GOOGLE}
      style={{ width: '100%', height: height ?? '100%' as any }}
      initialRegion={DEFAULT_REGION}
      userInterfaceStyle={theme.mode === 'dark' ? 'dark' : 'light'}
      scrollEnabled={interactive} zoomEnabled={interactive} rotateEnabled={false} pitchEnabled={false}
      showsCompass={false} toolbarEnabled={false} mapType={satellite ? 'hybrid' : 'standard'}
    >
      {sites.filter((s) => s.active).map((s) => (
        <React.Fragment key={s.id}>
          <Circle center={{ latitude: s.latitude, longitude: s.longitude }} radius={s.radius_m}
            strokeColor={theme.primary} fillColor={theme.primary + '22'} strokeWidth={2} />
          <Marker coordinate={{ latitude: s.latitude, longitude: s.longitude }} title={s.name}
            description={`${s.radius_m} m`} pinColor={theme.primary} tracksViewChanges={false} anchor={{ x: 0.5, y: 0.5 }}>
            <View style={{ backgroundColor: '#fff', borderRadius: 6, padding: 3, borderWidth: 2, borderColor: theme.primary }}>
              <Text style={{ fontSize: 10, fontWeight: '800', color: theme.primary }}>{s.project_code || '■'}</Text>
            </View>
          </Marker>
        </React.Fragment>
      ))}
      {trail && trail.length > 1 && <Polyline coordinates={trail} strokeColor="#3B82F6" strokeWidth={4} />}
      {located.map((m) => {
        const c = memberColor(theme, m);
        const initials = initialsOf(m.profile.full_name);
        return (
          <Marker key={m.profile.id} coordinate={{ latitude: m.shift!.last_lat!, longitude: m.shift!.last_lng! }}
            onPress={() => onSelect?.(m)} tracksViewChanges={false} anchor={{ x: 0.5, y: 0.5 }}>
            <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: c, borderWidth: 3, borderColor: '#fff',
              alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 3, elevation: 4 }}>
              <Text style={{ color: '#fff', fontWeight: '900', fontSize: 12 }}>{initials}</Text>
            </View>
          </Marker>
        );
      })}
    </MapView>
  );
}

