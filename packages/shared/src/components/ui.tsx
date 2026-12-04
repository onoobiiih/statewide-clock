import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Animated, Image, KeyboardAvoidingView, Platform, Pressable, RefreshControl,
  ScrollView, StyleProp, Text, TextInput, TextInputProps, View, ViewStyle, Modal,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { radius, spacing, statusColor, useTheme } from '../theme';
import { signedUrl } from '../supabase';
import type { ShiftStatus } from '../types';

/** On the web, content is centered with a readable maximum width (desktop browsers). */
const WEB_WIDTH: ViewStyle | null = Platform.OS === 'web' ? { width: '100%', maxWidth: 1120, alignSelf: 'center' } : null;

export type IconName = React.ComponentProps<typeof Ionicons>['name'];

export function Screen({ children, scroll = true, refreshing, onRefresh, padded = true, edges }: {
  children: React.ReactNode; scroll?: boolean; refreshing?: boolean; onRefresh?: () => void; padded?: boolean;
  edges?: ('top' | 'bottom' | 'left' | 'right')[];
}) {
  const { theme } = useTheme();
  const pad = padded ? spacing(4) : 0;
  return (
    <SafeAreaView edges={edges ?? ['top', 'left', 'right']} style={{ flex: 1, backgroundColor: theme.bg }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {scroll ? (
          <ScrollView
            contentContainerStyle={[{ padding: pad, paddingBottom: pad + 24, gap: spacing(3) }, WEB_WIDTH]}
            keyboardShouldPersistTaps="handled"
            refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={theme.primary} /> : undefined}
          >
            {children}
          </ScrollView>
        ) : <View style={[{ flex: 1, padding: pad, gap: spacing(3) }, WEB_WIDTH]}>{children}</View>}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function FadeIn({ children, delay = 0, style }: { children: React.ReactNode; delay?: number; style?: StyleProp<ViewStyle> }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.timing(v, { toValue: 1, duration: 280, delay, useNativeDriver: true }).start(); }, []);
  return (
    <Animated.View style={[style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }]}>
      {children}
    </Animated.View>
  );
}

export function Card({ children, style, onPress }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  const { theme } = useTheme();
  const base: ViewStyle = {
    backgroundColor: theme.card, borderRadius: radius.lg, padding: spacing(4), borderWidth: 1, borderColor: theme.border,
    shadowColor: '#000', shadowOpacity: theme.mode === 'dark' ? 0 : 0.04, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 1,
  };
  if (onPress) return <Pressable onPress={onPress} style={({ pressed }) => [base, style, pressed && { opacity: 0.85 }]}>{children}</Pressable>;
  return <View style={[base, style]}>{children}</View>;
}

export function Title({ children, sub }: { children: React.ReactNode; sub?: string }) {
  const { theme } = useTheme();
  return (
    <View style={{ marginBottom: spacing(1) }}>
      <Text style={{ fontSize: 26, fontWeight: '800', color: theme.text, letterSpacing: -0.5 }}>{children}</Text>
      {sub ? <Text style={{ color: theme.textMuted, marginTop: 2 }}>{sub}</Text> : null}
    </View>
  );
}

export function Label({ children }: { children: React.ReactNode }) {
  const { theme } = useTheme();
  return <Text style={{ fontSize: 12, fontWeight: '700', color: theme.textMuted, letterSpacing: 0.8, textTransform: 'uppercase' }}>{children}</Text>;
}

export function Body({ children, muted, style, bold, numberOfLines, onPress }: { children: React.ReactNode; muted?: boolean; bold?: boolean; style?: any; numberOfLines?: number; onPress?: () => void }) {
  const { theme } = useTheme();
  return <Text onPress={onPress} numberOfLines={numberOfLines} style={[{ fontSize: 15, color: muted ? theme.textMuted : theme.text, fontWeight: bold ? '700' : '400' }, style]}>{children}</Text>;
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success' | 'warning';
export function Button({ title, onPress, variant = 'primary', icon, loading, disabled, big, style }: {
  title: string; onPress?: () => void; variant?: Variant; icon?: IconName; loading?: boolean; disabled?: boolean; big?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const { theme } = useTheme();
  const scale = useRef(new Animated.Value(1)).current;
  const bg = { primary: theme.primary, secondary: theme.cardAlt, ghost: 'transparent', danger: theme.danger, success: theme.success, warning: theme.warning }[variant];
  const fg = variant === 'secondary' || variant === 'ghost' ? theme.text : variant === 'warning' ? '#1F1600' : '#FFFFFF';
  const off = disabled || loading;
  return (
    <Animated.View style={[{ transform: [{ scale }] }, style]}>
      <Pressable
        accessibilityRole="button"
        disabled={off}
        onPress={onPress}
        onPressIn={() => Animated.spring(scale, { toValue: 0.97, useNativeDriver: true, speed: 40 }).start()}
        onPressOut={() => Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 40 }).start()}
        style={{
          backgroundColor: bg, opacity: off ? 0.45 : 1, borderRadius: big ? radius.lg : radius.md,
          paddingVertical: big ? spacing(5) : spacing(3), paddingHorizontal: spacing(4),
          flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
          borderWidth: variant === 'ghost' ? 1 : 0, borderColor: theme.border,
        }}
      >
        {loading ? <ActivityIndicator color={fg} /> : icon ? <Ionicons name={icon} size={big ? 24 : 18} color={fg} /> : null}
        <Text style={{ color: fg, fontWeight: '800', fontSize: big ? 17 : 15, letterSpacing: big ? 0.6 : 0 }}>{title}</Text>
      </Pressable>
    </Animated.View>
  );
}

export function Field({ label, error, style, ...props }: TextInputProps & { label?: string; error?: string | null; style?: StyleProp<ViewStyle> }) {
  const { theme } = useTheme();
  const [focus, setFocus] = useState(false);
  return (
    <View style={[{ gap: 6 }, style]}>
      {label ? <Label>{label}</Label> : null}
      <TextInput
        placeholderTextColor={theme.textMuted}
        {...props}
        onFocus={(e) => { setFocus(true); props.onFocus?.(e); }}
        onBlur={(e) => { setFocus(false); props.onBlur?.(e); }}
        style={{
          backgroundColor: theme.input, color: theme.text, borderRadius: radius.md, borderWidth: 1.5,
          borderColor: error ? theme.danger : focus ? theme.primary : theme.border,
          paddingHorizontal: spacing(3), paddingVertical: Platform.OS === 'ios' ? spacing(3) : spacing(2), fontSize: 16,
          minHeight: props.multiline ? 90 : undefined, textAlignVertical: props.multiline ? 'top' : 'center',
        }}
      />
      {error ? <Text style={{ color: theme.danger, fontSize: 13 }}>{error}</Text> : null}
    </View>
  );
}

export function Chip({ label, selected, onPress, color }: { label: string; selected?: boolean; onPress?: () => void; color?: string }) {
  const { theme } = useTheme();
  const c = color ?? theme.primary;
  return (
    <Pressable onPress={onPress} style={{
      paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.pill, borderWidth: 1.5,
      borderColor: selected ? c : theme.border, backgroundColor: selected ? c + '22' : theme.card,
    }}>
      <Text style={{ color: selected ? c : theme.text, fontWeight: '600', fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  const { theme } = useTheme();
  return (
    <View style={{ flexDirection: 'row', backgroundColor: theme.cardAlt, borderRadius: radius.md, padding: 3 }}>
      {options.map((o) => (
        <Pressable key={o.value} onPress={() => onChange(o.value)} style={{
          flex: 1, paddingVertical: 8, borderRadius: radius.sm, alignItems: 'center',
          backgroundColor: value === o.value ? theme.card : 'transparent',
        }}>
          <Text style={{ fontWeight: '700', fontSize: 13, color: value === o.value ? theme.primary : theme.textMuted }}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function StatTile({ label, value, icon, color, onPress }: { label: string; value: string | number; icon: IconName; color?: string; onPress?: () => void }) {
  const { theme } = useTheme();
  const c = color ?? theme.primary;
  return (
    <Card onPress={onPress} style={{ flexBasis: '47%', flexGrow: 1, padding: spacing(3), gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: c + '1F', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={icon} size={18} color={c} />
        </View>
      </View>
      <Text style={{ fontSize: 26, fontWeight: '800', color: theme.text }}>{value}</Text>
      <Text style={{ fontSize: 12, color: theme.textMuted, fontWeight: '600' }} numberOfLines={2}>{label}</Text>
    </Card>
  );
}

export function StatusPill({ status, label, outside }: { status: ShiftStatus | 'unknown'; label: string; outside?: boolean }) {
  const { theme } = useTheme();
  const c = statusColor(theme, outside ? 'outside' : status);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: c + '22', alignSelf: 'flex-start' }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c }} />
      <Text style={{ color: c, fontWeight: '700', fontSize: 12 }}>{label}</Text>
    </View>
  );
}

export function Avatar({ path, name, size = 44, ring }: { path?: string | null; name?: string; size?: number; ring?: string }) {
  const { theme } = useTheme();
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => { let alive = true; signedUrl('avatars', path).then((u) => alive && setUri(u)); return () => { alive = false; }; }, [path]);
  const initials = (name ?? '?').split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');
  const style = { width: size, height: size, borderRadius: size / 2, borderWidth: ring ? 2.5 : 0, borderColor: ring };
  if (uri) return <Image source={{ uri }} style={style} />;
  return (
    <View style={[style, { backgroundColor: theme.primarySoft, alignItems: 'center', justifyContent: 'center' }]}>
      <Text style={{ color: theme.primary, fontWeight: '800', fontSize: size * 0.38 }}>{initials}</Text>
    </View>
  );
}

export function Row({ children, style, gap = 3 }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; gap?: number }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap: spacing(gap) }, style]}>{children}</View>;
}

export function ListItem({ title, subtitle, left, right, onPress, icon }: {
  title: string; subtitle?: string; left?: React.ReactNode; right?: React.ReactNode; onPress?: () => void; icon?: IconName;
}) {
  const { theme } = useTheme();
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => ({
      flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, opacity: pressed ? 0.6 : 1,
      borderBottomWidth: 1, borderBottomColor: theme.border,
    })}>
      {left ?? (icon ? <Ionicons name={icon} size={22} color={theme.primary} /> : null)}
      <View style={{ flex: 1 }}>
        <Text style={{ color: theme.text, fontWeight: '600', fontSize: 15 }} numberOfLines={1}>{title}</Text>
        {subtitle ? <Text style={{ color: theme.textMuted, fontSize: 13, marginTop: 2 }} numberOfLines={2}>{subtitle}</Text> : null}
      </View>
      {right ?? (onPress ? <Ionicons name="chevron-forward" size={18} color={theme.textMuted} /> : null)}
    </Pressable>
  );
}

export function Empty({ icon = 'file-tray-outline', text }: { icon?: IconName; text: string }) {
  const { theme } = useTheme();
  return (
    <View style={{ alignItems: 'center', padding: spacing(8), gap: 8 }}>
      <Ionicons name={icon} size={40} color={theme.neutral} />
      <Text style={{ color: theme.textMuted, textAlign: 'center' }}>{text}</Text>
    </View>
  );
}

export function Banner({ text, tone = 'info', icon }: { text: string; tone?: 'info' | 'warning' | 'danger' | 'success'; icon?: IconName }) {
  const { theme } = useTheme();
  const c = { info: '#3B82F6', warning: theme.orange, danger: theme.danger, success: theme.success }[tone];
  return (
    <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center', padding: 12, borderRadius: radius.md, backgroundColor: c + '1A', borderWidth: 1, borderColor: c + '55' }}>
      <Ionicons name={icon ?? (tone === 'success' ? 'checkmark-circle' : tone === 'info' ? 'information-circle' : 'warning')} size={20} color={c} />
      <Text style={{ flex: 1, color: theme.text, fontSize: 14 }}>{text}</Text>
    </View>
  );
}

export function Sheet({ visible, onClose, title, children }: { visible: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  const { theme } = useTheme();
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: theme.overlay, justifyContent: 'flex-end' }}>
        <View style={[{ backgroundColor: theme.bg, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, maxHeight: '90%' },
          Platform.OS === 'web' ? { width: '100%', maxWidth: 640, alignSelf: 'center' } : null]}>
          <Row style={{ justifyContent: 'space-between', padding: spacing(4), paddingBottom: spacing(2) }}>
            <Text style={{ fontSize: 18, fontWeight: '800', color: theme.text, flex: 1 }}>{title}</Text>
            <Pressable onPress={onClose} hitSlop={12}><Ionicons name="close" size={24} color={theme.textMuted} /></Pressable>
          </Row>
          <ScrollView contentContainerStyle={{ padding: spacing(4), paddingTop: 0, gap: spacing(3), paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

export function Toggle({ label, value, onChange, hint }: { label: string; value: boolean; onChange: (v: boolean) => void; hint?: string }) {
  const { theme } = useTheme();
  return (
    <Pressable onPress={() => onChange(!value)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: theme.text, fontWeight: '600' }}>{label}</Text>
        {hint ? <Text style={{ color: theme.textMuted, fontSize: 12 }}>{hint}</Text> : null}
      </View>
      <View style={{ width: 46, height: 28, borderRadius: 14, padding: 3, backgroundColor: value ? theme.primary : theme.border, alignItems: value ? 'flex-end' : 'flex-start' }}>
        <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: '#fff' }} />
      </View>
    </Pressable>
  );
}

export function Loading() {
  const { theme } = useTheme();
  return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.bg }}><ActivityIndicator size="large" color={theme.primary} /></View>;
}
