import React from 'react';
import { Platform, Pressable, ScrollView, Text, View } from 'react-native';

/**
 * Shown instead of a blank white page when a screen crashes (expo-router ErrorBoundary).
 * Works without theme/i18n providers, since it can replace them.
 */
export function AppErrorBoundary({ error, retry }: { error: Error; retry: () => Promise<void> }) {
  const reload = () => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') window.location.replace('/');
    else retry();
  };
  return (
    <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24, gap: 16, backgroundColor: '#0F1115' }}>
      <Text style={{ color: '#fff', fontSize: 22, fontWeight: '800' }}>Ops — algo deu errado / Something went wrong</Text>
      <Text style={{ color: '#9095A3' }}>Toque em "Recarregar". Se continuar, envie um print desta tela para o suporte.</Text>
      <View style={{ backgroundColor: '#1A1D24', borderRadius: 12, padding: 12 }}>
        <Text selectable style={{ color: '#F87171', fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', fontSize: 12 }}>
          {String(error?.message ?? error)}
          {'\n\n'}
          {String(error?.stack ?? '').split('\n').slice(0, 6).join('\n')}
        </Text>
      </View>
      <Pressable onPress={reload} style={{ backgroundColor: '#4F46E5', borderRadius: 12, padding: 16, alignItems: 'center' }}>
        <Text style={{ color: '#fff', fontWeight: '800', fontSize: 16 }}>Recarregar / Reload</Text>
      </Pressable>
      <Pressable onPress={() => retry()} style={{ padding: 12, alignItems: 'center' }}>
        <Text style={{ color: '#A5B4FC', fontWeight: '700' }}>Tentar de novo / Try again</Text>
      </Pressable>
    </ScrollView>
  );
}
