import React from 'react';
import { Stack } from 'expo-router';
import { useTheme } from '@statewide/shared';

export default function PublicLayout() {
  const { theme } = useTheme();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.bg } }} />;
}
