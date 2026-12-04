import React, { useEffect, useState } from 'react';
import { Image, Pressable, Text, View, useWindowDimensions } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import {
  Banner, Body, BrandPreview, Button, Chip, CompanyLogo, Field, Label, Row, Screen, Segmented, Signature, StatusPill, Title,
  brandingUrl, canExtractPalette, contrast, errorText, extractPaletteFromUri, isHex, onColor, paletteFromColors, readableFill,
  supabase, uploadImage, useAuth, useI18n, useTheme, spacing, radius,
} from '@statewide/shared';
import type { CompanyBranding } from '@statewide/shared';

type LogoKey = 'logo_path' | 'logo_light_path' | 'logo_dark_path' | 'cover_path';
const PRESETS = ['#D7262E', '#2563EB', '#16A34A', '#7C3AED', '#EA580C', '#0F766E', '#DB2777', '#111827'];

/** Company Branding: logo, colors (auto-extracted from the logo), button style, theme — with live preview. */
export default function Branding() {
  const { t } = useI18n();
  const { theme } = useTheme();
  const { company, companyId, refresh } = useAuth();
  const { width } = useWindowDimensions();
  const wide = width >= 1000;
  const [b, setB] = useState<CompanyBranding>({});
  const [suggested, setSuggested] = useState<string[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger' | 'info'; text: string } | null>(null);
  const [previewMode, setPreviewMode] = useState<'light' | 'dark'>('light');

  useEffect(() => { if (company) setB({ display_name: company.trade_name, theme: 'system', button_style: 'rounded', ...company.branding }); }, [company?.id]);
  const set = <K extends keyof CompanyBranding>(k: K, v: CompanyBranding[K]) => setB((x) => ({ ...x, [k]: v }));

  const upload = async (key: LogoKey) => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.92 });
    if (r.canceled || !r.assets[0] || !companyId) return;
    setBusy(key); setMsg(null);
    try {
      const ext = (r.assets[0].mimeType?.split('/')[1] ?? 'png').replace('jpeg', 'jpg');
      const path = `${companyId}/${key.replace('_path', '')}-${Date.now()}.${ext}`;
      await uploadImage('branding', path, r.assets[0].uri);
      set(key, path);
      if (key === 'logo_path' && canExtractPalette) await extract(r.assets[0].uri);
    } catch (e: any) { setMsg({ tone: 'danger', text: errorText(t, e.message) }); }
    finally { setBusy(null); }
  };

  const extract = async (uri?: string) => {
    const src = uri ?? brandingUrl(b.logo_path);
    if (!src) return;
    try {
      const colors = await extractPaletteFromUri(src);
      if (colors?.length) { setSuggested(colors); setMsg({ tone: 'info', text: t('branding.extracted') }); }
      else setMsg({ tone: 'info', text: t('branding.no_colors') });
    } catch { setMsg({ tone: 'info', text: t('branding.no_colors') }); }
  };

  const applySuggested = () => {
    if (!suggested) return;
    const p = paletteFromColors(suggested);
    setB((x) => ({ ...x, ...p }));
  };

  const save = async () => {
    if (!companyId) return;
    for (const k of ['primary', 'secondary', 'accent'] as const) if (b[k] && !isHex(b[k]!)) { setMsg({ tone: 'danger', text: t('branding.invalid_color') }); return; }
    setBusy('save'); setMsg(null);
    const { error } = await supabase.from('companies').update({ branding: { ...b, primary: b.primary ? readableFill(b.primary) : b.primary } }).eq('id', companyId);
    setBusy(null);
    if (error) setMsg({ tone: 'danger', text: errorText(t, error.message) });
    else { setMsg({ tone: 'success', text: t('branding.saved') }); refresh(); }
  };

  const primaryOk = !b.primary || !isHex(b.primary) || contrast(b.primary, onColor(b.primary)) >= 4.5;

  const editor = (
    <View style={{ gap: spacing(4), flex: 1 }}>
      <Section title={t('branding.identity')}>
        <Field label={t('branding.display_name')} value={b.display_name ?? ''} onChangeText={(v) => set('display_name', v)} />
        <Field label={t('branding.slogan')} value={b.slogan ?? ''} onChangeText={(v) => set('slogan', v)} />
      </Section>

      <Section title={t('branding.logos')}>
        <Row gap={3} style={{ flexWrap: 'wrap' }}>
          {(['logo_path', 'logo_light_path', 'logo_dark_path', 'cover_path'] as LogoKey[]).map((k) => (
            <Pressable key={k} onPress={() => upload(k)} style={{
              flexBasis: '46%', flexGrow: 1, height: 110, borderRadius: radius.md, borderWidth: 1.5, borderStyle: 'dashed',
              borderColor: theme.border, alignItems: 'center', justifyContent: 'center', gap: 6, padding: 8,
              backgroundColor: k === 'logo_dark_path' ? '#14161D' : theme.card,
            }}>
              {b[k] ? <Image source={{ uri: brandingUrl(b[k])! }} style={{ width: '90%', height: 64 }} resizeMode="contain" />
                : <Ionicons name={busy === k ? 'hourglass-outline' : 'cloud-upload-outline'} size={22} color={k === 'logo_dark_path' ? '#9095A3' : theme.textMuted} />}
              <Text style={{ fontSize: 12, color: k === 'logo_dark_path' ? '#9095A3' : theme.textMuted, fontWeight: '600' }}>{t(`branding.${k}`)}</Text>
            </Pressable>
          ))}
        </Row>
        {canExtractPalette && b.logo_path ? <Button title={t('branding.extract')} icon="color-wand-outline" variant="secondary" onPress={() => extract()} /> : null}
        {suggested && (
          <Row gap={2} style={{ flexWrap: 'wrap' }}>
            {suggested.map((c) => <Swatch key={c} color={c} />)}
            <Button title={t('branding.apply_palette')} onPress={applySuggested} />
          </Row>
        )}
      </Section>

      <Section title={t('branding.colors')}>
        <ColorRow label={t('branding.primary')} value={b.primary ?? ''} onChange={(v) => set('primary', v)} />
        <Row gap={2} style={{ flexWrap: 'wrap' }}>{PRESETS.map((c) => <Pressable key={c} onPress={() => set('primary', c)}><Swatch color={c} selected={b.primary === c} /></Pressable>)}</Row>
        <ColorRow label={t('branding.secondary')} value={b.secondary ?? ''} onChange={(v) => set('secondary', v)} />
        <ColorRow label={t('branding.accent')} value={b.accent ?? ''} onChange={(v) => set('accent', v)} />
        {!primaryOk && <Banner tone="warning" text={t('branding.contrast_fixed')} />}
        <Label>{t('branding.button_style')}</Label>
        <Segmented value={b.button_style ?? 'rounded'} onChange={(v) => set('button_style', v)} options={[
          { value: 'rounded', label: t('branding.rounded') }, { value: 'pill', label: t('branding.pill') }, { value: 'square', label: t('branding.square') },
        ]} />
        <Label>{t('branding.theme')}</Label>
        <Segmented value={b.theme ?? 'system'} onChange={(v) => set('theme', v)} options={[
          { value: 'system', label: t('settings.theme_system') }, { value: 'light', label: t('settings.theme_light') }, { value: 'dark', label: t('settings.theme_dark') },
        ]} />
      </Section>

      <Section title={t('branding.contact')}>
        <Field label={t('branding.contact_email')} value={b.contact_email ?? ''} onChangeText={(v) => set('contact_email', v)} autoCapitalize="none" keyboardType="email-address" />
        <Field label={t('branding.contact_phone')} value={b.contact_phone ?? ''} onChangeText={(v) => set('contact_phone', v)} keyboardType="phone-pad" />
        <Field label={t('branding.contact_website')} value={b.contact_website ?? ''} onChangeText={(v) => set('contact_website', v)} autoCapitalize="none" />
      </Section>
      {msg && <Banner tone={msg.tone} text={msg.text} />}
      <Button title={t('branding.save')} big loading={busy === 'save'} onPress={save} />
    </View>
  );

  const preview = (
    <View style={{ flex: wide ? 1 : undefined, gap: spacing(3) }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Label>{t('branding.preview')}</Label>
        <Segmented value={previewMode} onChange={setPreviewMode} options={[{ value: 'light', label: t('settings.theme_light') }, { value: 'dark', label: t('settings.theme_dark') }]} />
      </Row>
      <BrandPreview brand={b} mode={previewMode}>
        <Preview name={b.display_name || company?.trade_name || ''} branding={b} />
      </BrandPreview>
      <Body muted style={{ fontSize: 12 }}>{t('branding.preview_hint')}</Body>
    </View>
  );

  return (
    <Screen>
      <Title sub={t('branding.subtitle')}>{t('nav.branding')}</Title>
      <View style={{ flexDirection: wide ? 'row' : 'column', gap: spacing(6), alignItems: 'flex-start' }}>
        {editor}
        {preview}
      </View>
      <Signature />
    </Screen>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const { theme } = useTheme();
  return (
    <View style={{ gap: spacing(3), paddingTop: spacing(3), borderTopWidth: 1, borderColor: theme.border, width: '100%' }}>
      <Text style={{ fontWeight: '700', fontSize: 15, color: theme.text }}>{title}</Text>
      {children}
    </View>
  );
}

function Swatch({ color, selected }: { color: string; selected?: boolean }) {
  const { theme } = useTheme();
  return <View style={{ width: 30, height: 30, borderRadius: 8, backgroundColor: color, borderWidth: selected ? 3 : 1, borderColor: selected ? theme.text : theme.border }} />;
}

function ColorRow({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <Row gap={2}>
      <Swatch color={isHex(value) ? value : 'transparent'} />
      <Field style={{ flex: 1 }} label={label} value={value} onChangeText={(v) => onChange(v.startsWith('#') || !v ? v.toUpperCase() : `#${v.toUpperCase()}`)}
        placeholder="#4F46E5" autoCapitalize="characters" maxLength={7} />
    </Row>
  );
}

/** Mini rendering of the real components with the draft brand: admin header, menu, clock button, profile, report header. */
function Preview({ name, branding }: { name: string; branding: CompanyBranding }) {
  const { theme } = useTheme();
  const { t } = useI18n();
  const box = { borderRadius: radius.lg, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.card, padding: spacing(4), gap: spacing(3) } as const;
  return (
    <View style={{ backgroundColor: theme.bg, borderRadius: radius.xl, padding: spacing(4), gap: spacing(3), borderWidth: 1, borderColor: theme.border, width: '100%' }}>
      {/* admin panel */}
      <View style={[box, { flexDirection: 'row', padding: 0, overflow: 'hidden' }]}>
        <View style={{ width: 128, padding: spacing(3), gap: 8, borderRightWidth: 1, borderColor: theme.border }}>
          <CompanyLogo name={name} branding={branding} size={24} />
          {['nav.overview', 'nav.employees', 'nav.live_map', 'nav.reports'].map((k, i) => (
            <View key={k} style={{ paddingVertical: 6, paddingHorizontal: 8, borderRadius: 8, backgroundColor: i === 0 ? theme.primarySoft : 'transparent' }}>
              <Text style={{ fontSize: 11, fontWeight: '600', color: i === 0 ? theme.primaryText : theme.textMuted }}>{t(k as any)}</Text>
            </View>
          ))}
        </View>
        <View style={{ flex: 1, padding: spacing(3), gap: 8 }}>
          <Text style={{ fontWeight: '800', color: theme.text }}>{t('nav.overview')}</Text>
          <Row gap={2}><StatusPill status="working" label={t('status.working')} /><StatusPill status="break" label={t('status.break')} /></Row>
          <Button title={t('employees.new')} icon="person-add-outline" />
        </View>
      </View>
      {/* employee app */}
      <View style={[box, { alignItems: 'center' }]}>
        <Row gap={2} style={{ alignSelf: 'stretch' }}>
          <CompanyLogo name={name} branding={branding} size={22} />
          <Text style={{ color: theme.textMuted, fontWeight: '700', fontSize: 12 }}>{name}</Text>
        </Row>
        <View style={{ alignSelf: 'stretch', backgroundColor: theme.primary, borderRadius: radius.lg, padding: spacing(4), alignItems: 'center' }}>
          <Text style={{ color: theme.onPrimary, fontSize: 30, fontWeight: '800', fontVariant: ['tabular-nums'] }}>03:42:10</Text>
          <Text style={{ color: theme.onPrimary, opacity: 0.85, fontSize: 12 }}>{t('status.working')}</Text>
        </View>
        <Row gap={2} style={{ alignSelf: 'stretch' }}>
          <View style={{ flex: 1, backgroundColor: theme.warning, borderRadius: theme.buttonRadius, padding: 12, alignItems: 'center' }}><Text style={{ fontWeight: '800', color: '#1F1600', fontSize: 12 }}>{t('clock.start_break')}</Text></View>
          <View style={{ flex: 1, backgroundColor: theme.danger, borderRadius: theme.buttonRadius, padding: 12, alignItems: 'center' }}><Text style={{ fontWeight: '800', color: '#fff', fontSize: 12 }}>{t('clock.out')}</Text></View>
        </Row>
      </View>
      {/* report header */}
      <View style={[box, { gap: 6 }]}>
        <View style={{ height: 4, backgroundColor: theme.primary, borderRadius: 2 }} />
        <Row style={{ justifyContent: 'space-between' }}>
          <CompanyLogo name={name} branding={branding} size={20} />
          <Text style={{ fontSize: 11, color: theme.textMuted }}>{t('reports.title')}</Text>
        </Row>
        <Text style={{ fontSize: 10, color: theme.textMuted }}>Powered by ONOOBI Technologies</Text>
      </View>
    </View>
  );
}
