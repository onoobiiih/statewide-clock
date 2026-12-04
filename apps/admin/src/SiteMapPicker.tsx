import React, { useEffect, useRef } from 'react';
import MapView, { Circle, Marker, PROVIDER_GOOGLE } from 'react-native-maps';
import { useTheme } from '@statewide/shared';
import { DEFAULT_REGION } from './mapShared';

/** Map to place a job site: long-press or drag the pin. Re-centers when the coordinates change. */
export function SiteMapPicker({ lat, lng, placed, radius, onMove, height = 300 }: {
  lat: number; lng: number; placed: boolean; radius: number; onMove: (lat: number, lng: number) => void; height?: number;
}) {
  const { theme } = useTheme();
  const map = useRef<MapView>(null);
  useEffect(() => {
    if (!placed) return;
    const id = setTimeout(() => map.current?.animateToRegion({ latitude: lat, longitude: lng, latitudeDelta: 0.006, longitudeDelta: 0.006 }), 250);
    return () => clearTimeout(id);
  }, [lat, lng, placed]);
  return (
    <MapView ref={map} provider={PROVIDER_GOOGLE} style={{ height }} initialRegion={DEFAULT_REGION}
      onLongPress={(e: any) => onMove(e.nativeEvent.coordinate.latitude, e.nativeEvent.coordinate.longitude)}>
      {placed && <Circle center={{ latitude: lat, longitude: lng }} radius={radius || 1} strokeColor={theme.primary} fillColor={theme.primary + '30'} strokeWidth={2} />}
      {placed && <Marker draggable coordinate={{ latitude: lat, longitude: lng }} pinColor={theme.primary}
        onDragEnd={(e: any) => onMove(e.nativeEvent.coordinate.latitude, e.nativeEvent.coordinate.longitude)} />}
    </MapView>
  );
}
