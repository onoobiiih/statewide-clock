import React from 'react';
import { View, Text } from 'react-native';
import Svg, { Path, Circle, Line } from 'react-native-svg';
import { useTheme, brand } from '../theme';

/** Symbol: a GPS map pin whose head is a clock face. */
export function LogoMark({ size = 48, color = brand.red, face = '#FFFFFF' }: { size?: number; color?: string; face?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64">
      <Path d="M32 2C19.3 2 9 12.3 9 25c0 16.2 19.6 34.6 21.1 36a2.8 2.8 0 0 0 3.8 0C35.4 59.6 55 41.2 55 25 55 12.3 44.7 2 32 2z" fill={color} />
      <Circle cx={32} cy={25} r={15} fill={face} />
      <Circle cx={32} cy={25} r={15} fill="none" stroke={color} strokeOpacity={0.15} strokeWidth={1} />
      {[0, 90, 180, 270].map((a) => {
        const r = (a * Math.PI) / 180;
        return <Line key={a} x1={32 + Math.sin(r) * 11.5} y1={25 - Math.cos(r) * 11.5} x2={32 + Math.sin(r) * 13.5} y2={25 - Math.cos(r) * 13.5} stroke={color} strokeWidth={2} strokeLinecap="round" />;
      })}
      <Line x1={32} y1={25} x2={32} y2={15.5} stroke={color} strokeWidth={3} strokeLinecap="round" />
      <Line x1={32} y1={25} x2={39} y2={29} stroke={color} strokeWidth={3} strokeLinecap="round" />
      <Circle cx={32} cy={25} r={2.4} fill={color} />
    </Svg>
  );
}

export function Logo({ size = 40, subtitle }: { size?: number; subtitle?: string }) {
  const { theme } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <LogoMark size={size} color={theme.primary} face={theme.mode === 'dark' ? theme.card : '#FFFFFF'} />
      <View>
        <Text style={{ fontSize: size * 0.5, fontWeight: '800', color: theme.text, letterSpacing: -0.5 }}>
          StateWide <Text style={{ color: theme.primary }}>Clock</Text>
        </Text>
        {subtitle ? <Text style={{ fontSize: 12, color: theme.textMuted, fontWeight: '600', letterSpacing: 1.2 }}>{subtitle.toUpperCase()}</Text> : null}
      </View>
    </View>
  );
}
