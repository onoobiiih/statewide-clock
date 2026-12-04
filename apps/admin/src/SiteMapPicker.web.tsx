import React, { useEffect } from 'react';
import { View } from 'react-native';
import { APIProvider, AdvancedMarker, Map, useMap } from '@vis.gl/react-google-maps';
import { useTheme } from '@statewide/shared';
import { DEFAULT_REGION } from './mapShared';
import { GCircle, MAPS_KEY, MAP_ID } from './LiveMap.web';

function Recenter({ lat, lng, placed }: { lat: number; lng: number; placed: boolean }) {
  const map = useMap();
  useEffect(() => { if (map && placed) { map.panTo({ lat, lng }); if ((map.getZoom() ?? 0) < 16) map.setZoom(17); } }, [map, lat, lng, placed]);
  return null;
}

/** Web: click on the map or drag the pin to place the job site. */
export function SiteMapPicker({ lat, lng, placed, radius, onMove, height = 360 }: {
  lat: number; lng: number; placed: boolean; radius: number; onMove: (lat: number, lng: number) => void; height?: number;
}) {
  const { theme } = useTheme();
  return (
    <View style={{ height }}>
      <APIProvider apiKey={MAPS_KEY}>
        <Map mapId={MAP_ID} style={{ width: '100%', height: '100%' }} gestureHandling="greedy"
          defaultCenter={{ lat: DEFAULT_REGION.latitude, lng: DEFAULT_REGION.longitude }} defaultZoom={10}
          colorScheme={theme.mode === 'dark' ? 'DARK' : 'LIGHT'}
          onClick={(e: any) => { const p = e.detail?.latLng; if (p) onMove(p.lat, p.lng); }}>
          <Recenter lat={lat} lng={lng} placed={placed} />
          {placed && <GCircle center={{ lat, lng }} radius={radius || 1} color={theme.primary} />}
          {placed && <AdvancedMarker position={{ lat, lng }} gmpDraggable
            onDragEnd={(e: any) => { const p = e.latLng; if (p) onMove(p.lat(), p.lng()); }} />}
        </Map>
      </APIProvider>
    </View>
  );
}
