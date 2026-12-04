import React from 'react';
import { Linking, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Button, Chip, FadeIn, LANGS, tOr, Logo, ONOOBI, OnoobiMark, Row, formatUSD, supabase, useI18n, useLoader, useTheme, spacing, radius,
} from '@statewide/shared';
import type { Plan } from '@statewide/shared';
import { INDUSTRIES } from '../../src/industries';

const EMPLOYEE_APP_URL = process.env.EXPO_PUBLIC_EMPLOYEE_APP_URL || 'https://onoobi-timesheet.onrender.com';

export default function Welcome() {
  const { t, lang, setLang } = useI18n();
  const { theme } = useTheme();
  const { width } = useWindowDimensions();
  const wide = width >= 900;
  const { data: plans } = useLoader(async () => {
    const { data } = await supabase.from('plans').select('*').eq('active', true).order('sort');
    return (data ?? []) as Plan[];
  }, []);

  const features: { icon: any; title: string; body: string }[] = [
    { icon: 'location-outline', title: t('landing.f_geofence'), body: t('landing.f_geofence_body') },
    { icon: 'map-outline', title: t('landing.f_live'), body: t('landing.f_live_body') },
    { icon: 'time-outline', title: t('landing.f_timesheets'), body: t('landing.f_timesheets_body') },
    { icon: 'color-palette-outline', title: t('landing.f_brand'), body: t('landing.f_brand_body') },
    { icon: 'shield-checkmark-outline', title: t('landing.f_security'), body: t('landing.f_security_body') },
    { icon: 'language-outline', title: t('landing.f_languages'), body: t('landing.f_languages_body') },
  ];
  const max = { width: '100%' as const, maxWidth: 1120, alignSelf: 'center' as const, paddingHorizontal: spacing(5) };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: spacing(12) }}>
        {/* top bar */}
        <Row style={[max, { justifyContent: 'space-between', paddingVertical: spacing(4) }]}>
          <Logo size={30} />
          <Row gap={2}>
            {wide && LANGS.map((l) => <Chip key={l.code} label={l.code.toUpperCase()} selected={lang === l.code} onPress={() => setLang(l.code)} />)}
            <Button title={t('auth.sign_in')} variant="ghost" onPress={() => router.push('/login')} />
          </Row>
        </Row>

        {/* hero */}
        <FadeIn style={[max, { paddingVertical: wide ? spacing(20) : spacing(10), gap: spacing(6), alignItems: wide ? 'flex-start' : 'stretch' }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 6,
            borderRadius: radius.pill, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.card }}>
            <OnoobiMark size={16} color={theme.primaryText} />
            <Text style={{ color: theme.textMuted, fontSize: 13, fontWeight: '600' }}>{t('landing.badge')}</Text>
          </View>
          <Text style={{ fontSize: wide ? 64 : 40, lineHeight: wide ? 68 : 44, fontWeight: '800', letterSpacing: wide ? -2.2 : -1.2, color: theme.text, maxWidth: 820 }}>
            {ONOOBI.slogan}
          </Text>
          <Text style={{ fontSize: wide ? 20 : 17, lineHeight: wide ? 30 : 26, color: theme.textMuted, maxWidth: 680 }}>{t('landing.subtitle')}</Text>
          <Row gap={3} style={{ flexWrap: 'wrap' }}>
            <Button title={t('landing.cta_company')} big onPress={() => router.push('/signup')} />
            <Button title={t('landing.cta_employee')} big variant="secondary" icon="phone-portrait-outline" onPress={() => Linking.openURL(EMPLOYEE_APP_URL)} />
          </Row>
        </FadeIn>

        {/* features */}
        <View style={[max, { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(8), paddingVertical: spacing(10), borderTopWidth: 1, borderColor: theme.border }]}>
          {features.map((f) => (
            <View key={f.title} style={{ flexBasis: wide ? '29%' : '100%', flexGrow: 1, gap: 8 }}>
              <Ionicons name={f.icon} size={24} color={theme.primaryText} />
              <Text style={{ fontSize: 17, fontWeight: '700', color: theme.text }}>{f.title}</Text>
              <Text style={{ color: theme.textMuted, lineHeight: 22 }}>{f.body}</Text>
            </View>
          ))}
        </View>

        {/* industries */}
        <View style={[max, { paddingVertical: spacing(8), gap: spacing(4) }]}>
          <Text style={{ fontSize: 13, fontWeight: '700', color: theme.textMuted, letterSpacing: 1.2 }}>{t('landing.industries').toUpperCase()}</Text>
          <Row gap={2} style={{ flexWrap: 'wrap' }}>
            {INDUSTRIES.filter((i) => i !== 'other').map((i) => <Chip key={i} label={t(`industry.${i}`)} />)}
          </Row>
        </View>

        {/* plans */}
        {!!plans?.length && (
          <View style={[max, { paddingVertical: spacing(8), gap: spacing(5) }]}>
            <Text style={{ fontSize: 28, fontWeight: '800', color: theme.text, letterSpacing: -0.6 }}>{t('landing.plans')}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing(4) }}>
              {plans.map((p) => (
                <Pressable key={p.id} onPress={() => router.push({ pathname: '/signup', params: { plan: p.code } })} style={({ pressed }) => ({
                  flexBasis: wide ? '22%' : '100%', flexGrow: 1, padding: spacing(5), gap: 8, borderRadius: radius.lg,
                  borderWidth: 1, borderColor: theme.border, backgroundColor: theme.card, opacity: pressed ? 0.85 : 1,
                })}>
                  <Text style={{ fontSize: 18, fontWeight: '800', color: theme.text }}>{p.name}</Text>
                  <Text style={{ color: theme.textMuted }}>{tOr(t, `plan.${p.code}`, p.description ?? '')}</Text>
                  <Text style={{ fontSize: 22, fontWeight: '800', color: theme.text, marginTop: 6 }}>
                    {p.price_monthly_cents != null ? `${formatUSD(p.price_monthly_cents / 100)}${t('landing.per_month')}` : t('landing.contact_price')}
                  </Text>
                  <Text style={{ color: theme.textMuted, fontSize: 13 }}>
                    {p.max_employees != null ? t('landing.up_to', { n: p.max_employees }) : t('landing.unlimited')}
                    {p.trial_days ? ` · ${t('landing.trial_days', { n: p.trial_days })}` : ''}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}

        {/* footer */}
        <View style={[max, { paddingTop: spacing(10), marginTop: spacing(6), borderTopWidth: 1, borderColor: theme.border, gap: 8 }]}>
          <Logo size={24} />
          <Text style={{ color: theme.textMuted }}>{t('landing.footer', { company: ONOOBI.company })}</Text>
          <Text style={{ color: theme.textMuted, fontSize: 12 }}>{t('landing.version')} {ONOOBI.version}</Text>
          {!wide && (
            <Row gap={2}>{LANGS.map((l) => <Chip key={l.code} label={l.label} selected={lang === l.code} onPress={() => setLang(l.code)} />)}</Row>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
