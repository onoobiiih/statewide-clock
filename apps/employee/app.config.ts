import type { ExpoConfig } from 'expo/config';

const RED = '#D7262E';

const config: ExpoConfig = {
  name: 'StateWide Clock',
  slug: 'statewide-clock-employee',
  scheme: 'statewideclock',
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'automatic',
  splash: { image: './assets/splash.png', resizeMode: 'contain', backgroundColor: '#FFFFFF' },
  ios: {
    bundleIdentifier: 'com.statewide.clock.employee',
    supportsTablet: false,
    infoPlist: {
      NSLocationWhenInUseUsageDescription:
        'StateWide Clock checks that you are at an authorized job site when you clock in.',
      NSLocationAlwaysAndWhenInUseUsageDescription:
        'While you are clocked in, your location is shared with your employer so your team can be coordinated. Tracking stops when you clock out.',
      NSCameraUsageDescription: 'Used for the optional selfie verification when you clock in or out.',
      UIBackgroundModes: ['location', 'fetch', 'remote-notification'],
    },
  },
  android: {
    package: 'com.statewide.clock.employee',
    adaptiveIcon: { foregroundImage: './assets/adaptive-icon.png', backgroundColor: '#FFFFFF' },
    permissions: [
      'ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION', 'ACCESS_BACKGROUND_LOCATION',
      'FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_LOCATION', 'CAMERA', 'POST_NOTIFICATIONS',
    ],
  },
  web: {
    bundler: 'metro',
    output: 'single',          // single-page app: deploy dist/ to any static host
    favicon: './assets/favicon.png',
    name: 'StateWide Clock',
    shortName: 'StateWide',
    themeColor: RED,
    backgroundColor: '#FFFFFF',
  },
  plugins: [
    'expo-router',
    'expo-secure-store',
    'expo-localization',
    ['expo-location', {
      locationAlwaysAndWhenInUsePermission:
        'While you are clocked in, your location is shared with your employer. Tracking stops when you clock out.',
      isAndroidBackgroundLocationEnabled: true,
      isAndroidForegroundServiceEnabled: true,
    }],
    ['expo-image-picker', { cameraPermission: 'Used for the optional selfie verification when you clock in or out.' }],
    ['expo-notifications', { color: RED }],
  ],
  extra: { eas: { projectId: process.env.EAS_PROJECT_ID } },
};

export default config;
