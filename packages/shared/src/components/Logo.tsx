import React from 'react';
import { Image, Text, View } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';
import { ONOOBI, useTheme } from '../theme';
import { supabase } from '../supabase';

/** ONOOBI mark: the double "O" of ONOOBI — two linked rings, the second one is a clock face. */
export function OnoobiMark({ size = 40, color = ONOOBI.primary, color2 }: { size?: number; color?: string; color2?: string }) {
  const c2 = color2 ?? color;
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64">
      <Circle cx={23} cy={32} r={15} stroke={c2} strokeOpacity={0.45} strokeWidth={6} fill="none" />
      <Circle cx={41} cy={32} r={15} stroke={color} strokeWidth={6} fill="none" />
      <Line x1={41} y1={32} x2={41} y2={23.5} stroke={color} strokeWidth={3.5} strokeLinecap="round" />
      <Line x1={41} y1={32} x2={47} y2={35.5} stroke={color} strokeWidth={3.5} strokeLinecap="round" />
    </Svg>
  );
}

/** Platform wordmark: ONOOBI Timesheet */
export function Logo({ size = 36, subtitle, color }: { size?: number; subtitle?: string; color?: string }) {
  const { theme } = useTheme();
  const c = color ?? (theme.mode === 'dark' ? '#818CF8' : ONOOBI.primary);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <OnoobiMark size={size} color={c} />
      <View>
        <Text style={{ fontSize: size * 0.5, fontWeight: '800', color: theme.text, letterSpacing: -0.4 }}>
          ONOOBI <Text style={{ fontWeight: '500', color: theme.textMuted }}>Timesheet</Text>
        </Text>
        {subtitle ? <Text style={{ fontSize: 11, color: theme.textMuted, fontWeight: '600', letterSpacing: 1.2 }}>{subtitle.toUpperCase()}</Text> : null}
      </View>
    </View>
  );
}

/** "Powered by ONOOBI Technologies" — discreet signature used inside company environments. */
export function Signature({ align = 'center' }: { align?: 'center' | 'left' }) {
  const { theme } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, justifyContent: align === 'center' ? 'center' : 'flex-start', opacity: 0.7, paddingVertical: 8 }}>
      <OnoobiMark size={14} color={theme.textMuted} />
      <Text style={{ fontSize: 11, color: theme.textMuted, letterSpacing: 0.3 }}>{ONOOBI.signature}</Text>
    </View>
  );
}

export function brandingUrl(path?: string | null) {
  if (!path) return null;
  return supabase.storage.from('branding').getPublicUrl(path).data.publicUrl;
}

/** Company logo (light/dark variant when available) or an initials badge in the brand color. */
export function CompanyLogo({ name, branding, size = 40 }: { name: string; branding?: Record<string, any> | null; size?: number }) {
  const { theme } = useTheme();
  const path = theme.mode === 'dark' ? branding?.logo_dark_path || branding?.logo_path : branding?.logo_light_path || branding?.logo_path;
  const uri = brandingUrl(path);
  if (uri) return <Image source={{ uri }} resizeMode="contain" style={{ width: size * 2.4, height: size }} accessibilityLabel={name} />;
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.28, backgroundColor: theme.primary, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: theme.onPrimary, fontWeight: '800', fontSize: size * 0.4 }}>{initials}</Text>
    </View>
  );
}

// kept for screens that still import the older name
export const LogoMark = OnoobiMark;
