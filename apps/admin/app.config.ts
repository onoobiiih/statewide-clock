import type { ExpoConfig } from 'expo/config';

const RED = '#D7262E';
const mapsKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY;

const config: ExpoConfig = {
  name: 'StateWide Clock Admin',
  slug: 'statewide-clock-admin',
  scheme: 'statewideclockadmin',
  version: '1.0.0',
  orientation: 'default',
  icon: './assets/icon.png',
  userInterfaceStyle: 'automatic',
  splash: { image: './assets/splash.png', resizeMode: 'contain', backgroundColor: '#FFFFFF' },
  ios: {
    bundleIdentifier: 'com.statewide.clock.admin',
    supportsTablet: true,
    config: { googleMapsApiKey: mapsKey },
    infoPlist: {
      NSLocationWhenInUseUsageDescription: 'Used to center the map and to set a job site at your current position.',
      NSPhotoLibraryUsageDescription: 'Used to choose employee and job site photos.',
      NSCameraUsageDescription: 'Used to take employee and job site photos.',
    },
  },
  android: {
    package: 'com.statewide.clock.admin',
    adaptiveIcon: { foregroundImage: './assets/adaptive-icon.png', backgroundColor: '#FFFFFF' },
    config: { googleMaps: { apiKey: mapsKey } },
    permissions: ['ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION', 'CAMERA', 'POST_NOTIFICATIONS'],
  },
  web: {
    bundler: 'metro',
    output: 'single',          // single-page app: deploy dist/ to any static host
    favicon: './assets/favicon.png',
    name: 'StateWide Clock Admin',
    shortName: 'StateWide',
    themeColor: RED,
    backgroundColor: '#FFFFFF',
  },
  plugins: [
    'expo-router',
    'expo-secure-store',
    'expo-localization',
    ['expo-location', { locationWhenInUsePermission: 'Used to center the map and to set a job site at your current position.' }],
    ['expo-image-picker', { photosPermission: 'Used to choose employee and job site photos.', cameraPermission: 'Used to take photos.' }],
    ['expo-notifications', { color: RED }],
  ],
  extra: { eas: { projectId: process.env.EAS_PROJECT_ID } },
};

export default config;
