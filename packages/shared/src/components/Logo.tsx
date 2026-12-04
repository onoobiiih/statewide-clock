import React from 'react';
import { Image, Text, View } from 'react-native';
import { ONUBI, useTheme } from '../theme';
import { supabase } from '../supabase';

const LOGO_COLOR = require('../../assets/onubi-logo.png');
const LOGO_WHITE = require('../../assets/onubi-logo-white.png');
const LOGO_RATIO = 900 / 488;

/** ONUBI Solutions logo: full color on light backgrounds, all white on dark backgrounds. */
export function OnubiLogo({ height = 40, variant }: { height?: number; variant?: 'color' | 'white' }) {
  const { theme } = useTheme();
  const white = variant ? variant === 'white' : theme.mode === 'dark';
  return (
    <Image source={white ? LOGO_WHITE : LOGO_COLOR} resizeMode="contain" accessibilityLabel="ONUBI Solutions"
      style={{ height, width: height * LOGO_RATIO }} />
  );
}

/** Small mark (kept for older screens): the logo at icon size. */
export function OnoobiMark({ size = 40 }: { size?: number; color?: string; color2?: string }) {
  return <OnubiLogo height={size} />;
}

/** Platform header: ONUBI Solutions logo + optional subtitle (e.g. "Timesheet · Admin"). */
export function Logo({ size = 36, subtitle }: { size?: number; subtitle?: string; color?: string }) {
  const { theme } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <OnubiLogo height={size * 1.35} />
      <View>
        <Text style={{ fontSize: size * 0.42, fontWeight: '700', color: theme.text, letterSpacing: -0.2 }}>Timesheet</Text>
        {subtitle ? <Text style={{ fontSize: 11, color: theme.textMuted, fontWeight: '600', letterSpacing: 1.2 }}>{subtitle.toUpperCase()}</Text> : null}
      </View>
    </View>
  );
}

/** "Powered by ONUBI Solutions" — discreet signature used inside company environments. */
export function Signature({ align = 'center' }: { align?: 'center' | 'left' }) {
  const { theme } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, justifyContent: align === 'center' ? 'center' : 'flex-start', opacity: 0.75, paddingVertical: 8 }}>
      <OnubiLogo height={22} />
      <Text style={{ fontSize: 11, color: theme.textMuted, letterSpacing: 0.3 }}>{ONUBI.signature}</Text>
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
