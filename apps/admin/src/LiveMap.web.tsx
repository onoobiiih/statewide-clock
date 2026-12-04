// Web version of the live map — Google Maps JavaScript API (same key, "Maps JavaScript API" enabled).
import React, { useEffect, useMemo } from 'react';
import { View } from 'react-native';
import { APIProvider, AdvancedMarker, Map, useMap } from '@vis.gl/react-google-maps';
import { useTheme } from '@statewide/shared';
import type { WorkSite } from '@statewide/shared';
import type { LiveMember } from './useLiveTeam';
import { DEFAULT_REGION, MapLegend, initialsOf, memberColor } from './mapShared';

export { DEFAULT_REGION, memberColor, MapLegend };

declare const google: any;
export const MAPS_KEY = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY ?? '';
export const MAP_ID = process.env.EXPO_PUBLIC_GOOGLE_MAPS_MAP_ID || 'DEMO_MAP_ID';
type LatLng = { lat: number; lng: number };

export function GCircle({ center, radius, color }: { center: LatLng; radius: number; color: string }) {
  const map = useMap();
  useEffect(() => {
    if (!map || typeof google === 'undefined') return;
    const c = new google.maps.Circle({ map, center, radius, strokeColor: color, strokeWeight: 2, fillColor: color, fillOpacity: 0.14, clickable: false });
    return () => c.setMap(null);
  }, [map, center.lat, center.lng, radius, color]);
  return null;
}

function GPolyline({ path, color }: { path: LatLng[]; color: string }) {
  const map = useMap();
  useEffect(() => {
    if (!map || typeof google === 'undefined' || path.length < 2) return;
    const l = new google.maps.Polyline({ map, path, strokeColor: color, strokeWeight: 4, strokeOpacity: 0.9 });
    return () => l.setMap(null);
  }, [map, path.length, path[path.length - 1]?.lat, color]);
  return null;
}

function FitBounds({ points }: { points: LatLng[] }) {
  const map = useMap();
  useEffect(() => {
    if (!map || typeof google === 'undefined' || !points.length) return;
    if (points.length === 1) { map.setCenter(points[0]); map.setZoom(16); return; }
    const b = new google.maps.LatLngBounds();
    points.forEach((p) => b.extend(p));
    map.fitBounds(b, 60);
  }, [map, points.length]);
  return null;
}

export function LiveMap({ members, sites, onSelect, height, trail, interactive = true, satellite = false }: {
  members: LiveMember[]; sites: WorkSite[]; onSelect?: (m: LiveMember) => void; height?: number;
  trail?: { latitude: number; longitude: number }[]; interactive?: boolean; satellite?: boolean;
}) {
  const { theme } = useTheme();
  const located = members.filter((m) => m.shift?.last_lat != null);
  const activeSites = sites.filter((s) => s.active);
  const path = useMemo(() => (trail ?? []).map((p) => ({ lat: p.latitude, lng: p.longitude })), [trail?.length]);
  const points = useMemo(() => [
    ...located.map((m) => ({ lat: m.shift!.last_lat!, lng: m.shift!.last_lng! })),
    ...activeSites.map((s) => ({ lat: s.latitude, lng: s.longitude })),
    ...path,
  ], [located.length, activeSites.length, path.length]);

  return (
    <View style={{ width: '100%', height: height ?? '100%' as any, minHeight: 240 }}>
      <APIProvider apiKey={MAPS_KEY}>
        <Map
          mapId={MAP_ID}
          style={{ width: '100%', height: '100%' }}
          defaultCenter={{ lat: DEFAULT_REGION.latitude, lng: DEFAULT_REGION.longitude }}
          defaultZoom={10}
          gestureHandling={interactive ? 'greedy' : 'none'}
          disableDefaultUI={!interactive}
          colorScheme={theme.mode === 'dark' ? 'DARK' : 'LIGHT'}
          mapTypeId={satellite ? 'hybrid' : 'roadmap'}
        >
          <FitBounds points={points} />
          {activeSites.map((s) => (
            <React.Fragment key={s.id}>
              <GCircle center={{ lat: s.latitude, lng: s.longitude }} radius={s.radius_m} color={theme.primary} />
              <AdvancedMarker position={{ lat: s.latitude, lng: s.longitude }} title={`${s.name} · ${s.radius_m} m`}>
                <div style={{ background: '#fff', border: `2px solid ${theme.primary}`, borderRadius: 6, padding: '2px 5px',
                  color: theme.primary, fontSize: 11, fontWeight: 800, fontFamily: 'system-ui, sans-serif' }}>{s.project_code || s.name.slice(0, 14)}</div>
              </AdvancedMarker>
            </React.Fragment>
          ))}
          <GPolyline path={path} color="#3B82F6" />
          {located.map((m) => (
            <AdvancedMarker key={m.profile.id} position={{ lat: m.shift!.last_lat!, lng: m.shift!.last_lng! }}
              title={m.profile.full_name} onClick={() => onSelect?.(m)}>
              <div style={{ width: 36, height: 36, borderRadius: 18, background: memberColor(theme, m), border: '3px solid #fff',
                display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontWeight: 900, fontSize: 12,
                boxShadow: '0 2px 6px rgba(0,0,0,.35)', cursor: 'pointer', fontFamily: 'system-ui, sans-serif' }}>
                {initialsOf(m.profile.full_name)}
              </div>
            </AdvancedMarker>
          ))}
        </Map>
      </APIProvider>
    </View>
  );
}
