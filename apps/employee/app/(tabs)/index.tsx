import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Linking, Platform, Pressable, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import * as Location from 'expo-location';
import { Ionicons } from '@expo/vector-icons';
import {
  Avatar, Banner, confirmAsk, CompanyLogo, Signature, useAuth, Body, Button, Card, Chip, Empty, FadeIn, Label, Row, Screen, Sheet, StatusPill,
  errorText, formatClock, formatDate, formatDistance, formatMinutes, formatTime, formatUSD, haversine,
  siteAddress, spacing, statusColor, useI18n, useNow, useTheme, radius,
} from '@statewide/shared';
import type { EventType, WorkSite } from '@statewide/shared';
import { useMyDay } from '../../src/useMyDay';
import { clockAction, ensureLocationPermission, getFix, takeSelfie, Fix } from '../../src/clock';
import { startTracking, stopTracking } from '../../src/tracking';

type Msg = { tone: 'success' | 'danger' | 'warning' | 'info'; text: string } | null;

export default function Home() {
  const { t, lang } = useI18n();
  const { theme } = useTheme();
  const day = useMyDay();
  const { profile, membership, settings, tz, effective, sites } = day;
  const { company } = useAuth();
  const now = useNow(1000);
  const [selectedSite, setSelectedSite] = useState<string | null>(null);
  const [fix, setFix] = useState<Fix | null>(null);
  const [gpsState, setGpsState] = useState<'ok' | 'denied' | 'off' | 'waiting'>('waiting');
  const [busy, setBusy] = useState<EventType | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [changeOpen, setChangeOpen] = useState(false);
  const [showInstr, setShowInstr] = useState(false);

  const siteById = useMemo(() => new Map(sites.map((s) => [s.id, s])), [sites]);
  useEffect(() => {
    if (!selectedSite && sites.length) setSelectedSite(sites[0]!.id);
  }, [sites]);

  // Which site matters right now
  const focusSite: WorkSite | undefined =
    effective.status === 'traveling' ? siteById.get(effective.targetSite ?? '') ?? undefined
      : effective.status === 'none' ? siteById.get(selectedSite ?? '')
        : siteById.get(effective.siteId ?? '');

  // Live GPS while this screen is visible.
  // Web uses the browser API directly: expo-location's web subscription crashes on remove() (SDK 52).
  useFocusEffect(useCallback(() => {
    let cancelled = false;
    let stop: (() => void) | null = null;
    const onFix = (lat: number, lng: number, accuracy: number | null, timestamp: number, mocked = false) => {
      if (cancelled) return;
      setGpsState('ok');
      setFix({ lat, lng, accuracy, mocked, timestamp });
    };
    (async () => {
      const ok = await ensureLocationPermission();
      if (cancelled) return;
      if (!ok) { setGpsState('denied'); return; }
      if (Platform.OS === 'web') {
        if (typeof navigator === 'undefined' || !navigator.geolocation) { setGpsState('off'); return; }
        const id = navigator.geolocation.watchPosition(
          (p) => onFix(p.coords.latitude, p.coords.longitude, p.coords.accuracy ?? null, p.timestamp),
          (e) => { if (!cancelled) setGpsState(e.code === 1 ? 'denied' : 'off'); },
          { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 },
        );
        stop = () => navigator.geolocation.clearWatch(id);
        return;
      }
      if (!(await Location.hasServicesEnabledAsync().catch(() => true))) { setGpsState('off'); return; }
      const sub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, timeInterval: 5000, distanceInterval: 5 }, (l) =>
        onFix(l.coords.latitude, l.coords.longitude, l.coords.accuracy ?? null, l.timestamp, !!(l as any).mocked));
      stop = () => { try { sub.remove(); } catch { /* ignore */ } };
      if (cancelled) stop();
    })();
    return () => { cancelled = true; stop?.(); };
  }, []));

  // keep background tracking aligned with the shift state (e.g. after reinstall)
  useEffect(() => {
    if (effective.status !== 'none' && settings) {
      startTracking(settings.location_ping_seconds, t('tracking.notif_title'), t('tracking.notif_body'));
    }
  }, [effective.status, settings?.location_ping_seconds]);

  const distance = fix && focusSite ? haversine(fix.lat, fix.lng, focusSite.latitude, focusSite.longitude) : null;
  const inside = distance != null && focusSite ? distance <= focusSite.radius_m : null;
  const maxAcc = settings?.max_gps_accuracy_m ?? 50;
  const accOk = fix?.accuracy != null && fix.accuracy <= maxAcc;

  const act = async (type: EventType, siteId: string | null) => {
    if (!profile || !settings) return;
    setMsg(null);
    setBusy(type);
    try {
      let f: Fix | null = null;
      const needsGeo = type === 'clock_in' || type === 'site_arrive';
      if (await ensureLocationPermission()) {
        try { f = await getFix(Math.min(30, maxAcc)); } catch { f = null; }
      }
      if (needsGeo) {
        const site = siteById.get(siteId ?? '');
        if (!site) { setMsg({ tone: 'danger', text: t('error.site_required') }); return; }
        if (!f) { setMsg({ tone: 'danger', text: t('error.location_required') }); return; }
        if (f.mocked && settings.block_mocked_location) { setMsg({ tone: 'danger', text: t('error.mocked_location') }); return; }
        if (f.accuracy == null || f.accuracy > maxAcc) {
          setMsg({ tone: 'warning', text: t('error.gps_inaccurate', { accuracy_m: Math.round(f.accuracy ?? 0), max_accuracy_m: maxAcc }) }); return;
        }
        const d = haversine(f.lat, f.lng, site.latitude, site.longitude);
        if (d > site.radius_m) {
          setMsg({ tone: 'danger', text: t('error.outside_geofence', { distance_m: formatDistance(d), radius_m: site.radius_m, site_name: site.name }) }); return;
        }
      }
      let selfie: string | null = null;
      if (settings.require_selfie && (type === 'clock_in' || type === 'clock_out')) {
        selfie = await takeSelfie();
        if (!selfie) { setMsg({ tone: 'warning', text: t('error.selfie_required') }); return; }
      }
      if (!day.companyId) return;
      const r = await clockAction({ uid: profile.id, companyId: day.companyId, type, siteId, fix: f, selfieUri: selfie });
      if (!r.ok) {
        setMsg({ tone: 'danger', text: errorText(t, r.error, {
          distance_m: r.distance_m != null ? formatDistance(r.distance_m) : '', radius_m: r.radius_m, site_name: r.site_name,
          accuracy_m: r.accuracy_m, max_accuracy_m: r.max_accuracy_m,
        }) });
        return;
      }
      if (type === 'clock_in') await startTracking(settings.location_ping_seconds, t('tracking.notif_title'), t('tracking.notif_body'));
      if (type === 'clock_out') await stopTracking();
      setMsg(r.queued
        ? { tone: 'warning', text: t('clock.saved_offline') }
        : { tone: 'success', text: t(('clock.done_' + type) as any, { time: formatTime(r.event_time ?? new Date(), lang, tz) }) });
      setChangeOpen(false);
      await day.reload();
    } finally {
      setBusy(null);
    }
  };

  const confirmClockOut = async () => {
    if (await confirmAsk({ title: t('clock.confirm_out_title'), message: t('clock.confirm_out_body'), confirmText: t('clock.out'), cancelText: t('common.cancel'), destructive: true }))
      act('clock_out', null);
  };

  if (!profile) return null;
  const st = effective.status;
  const statusLabel = st === 'none' ? t('status.off') : t(('status.' + st) as any);
  const elapsed = effective.clockIn ? now.getTime() - new Date(effective.clockIn).getTime() : 0;
  const pillStatus = st === 'none' ? 'unknown' : st;

  return (
    <Screen refreshing={day.loading} onRefresh={day.reload}>
      {/* Header: company identity + greeting */}
      <FadeIn>
        <Row style={{ justifyContent: 'space-between' }}>
          <Row gap={3} style={{ flex: 1 }}>
            {company ? <CompanyLogo name={company.branding?.display_name || company.trade_name} branding={company.branding} size={34} /> : null}
            <Text style={{ color: theme.textMuted, fontWeight: '700', flex: 1 }} numberOfLines={1}>{company?.branding?.display_name || company?.trade_name}</Text>
          </Row>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ fontSize: 18, fontWeight: '800', color: theme.text, fontVariant: ['tabular-nums'] }}>{formatTime(now, lang, tz)}</Text>
            <Body muted style={{ fontSize: 12 }}>{formatDate(now, lang, tz, true)}</Body>
          </View>
        </Row>
        <Row gap={3} style={{ marginTop: spacing(4) }}>
          <Avatar path={profile.avatar_path} name={profile.full_name} size={48} ring={st === 'none' ? undefined : statusColor(theme, pillStatus)} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 22, fontWeight: '800', color: theme.text, letterSpacing: -0.4 }} numberOfLines={1}>
              {t(greetingKey(now))}, {profile.full_name.split(' ')[0]}
            </Text>
            <Body muted numberOfLines={1}>{[membership?.job_title, company?.code].filter(Boolean).join(' · ')}</Body>
          </View>
        </Row>
      </FadeIn>

      {!day.online && <Banner tone="warning" icon="cloud-offline" text={t('home.offline')} />}
      {day.queue.length > 0 && <Banner tone="info" icon="sync" text={t('home.pending_sync', { n: day.queue.length })} />}
      {day.failed.length > 0 && <Banner tone="danger" text={t('home.failed_sync', { n: day.failed.length })} />}
      {msg && <Banner tone={msg.tone} text={msg.text} />}

      {/* Timer */}
      <FadeIn delay={60}>
        <Card style={{ alignItems: 'center', gap: spacing(2), paddingVertical: spacing(6), backgroundColor: st === 'none' ? theme.card : theme.primary, borderColor: st === 'none' ? theme.border : theme.primary }}>
          <StatusPill status={pillStatus} label={statusLabel} />
          <Text style={{ fontSize: 52, fontWeight: '800', fontVariant: ['tabular-nums'], color: st === 'none' ? theme.text : theme.onPrimary, letterSpacing: -1 }}>
            {formatClock(elapsed)}
          </Text>
          <Text style={{ color: st === 'none' ? theme.textMuted : theme.onPrimary, opacity: 0.85, fontWeight: '600' }}>
            {effective.clockIn ? t('home.since', { time: formatTime(effective.clockIn, lang, tz) }) : t('home.not_started')}
          </Text>
          <Row gap={6} style={{ marginTop: spacing(2) }}>
            <Metric label={t('home.today')} value={formatMinutes(day.todayMinutes)} light={st !== 'none'} />
            <Metric label={t('home.week')} value={formatMinutes(day.weekMinutes)} light={st !== 'none'} />
          </Row>
        </Card>
      </FadeIn>

      {/* Site & GPS */}
      <FadeIn delay={120}>
        <Card style={{ gap: spacing(2) }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Label>{st === 'traveling' ? t('home.heading_to') : t('home.job_site')}</Label>
            <GpsBadge state={gpsState} accuracy={fix?.accuracy ?? null} ok={accOk} />
          </Row>
          {sites.length === 0 ? <Empty icon="business-outline" text={t('home.no_sites')} /> : null}
          {st === 'none' && sites.length > 1 && (
            <Row gap={2} style={{ flexWrap: 'wrap' }}>
              {sites.map((s) => <Chip key={s.id} label={s.name} selected={selectedSite === s.id} onPress={() => setSelectedSite(s.id)} />)}
            </Row>
          )}
          {focusSite && (
            <>
              <Text style={{ fontSize: 18, fontWeight: '800', color: theme.text }}>{focusSite.name}</Text>
              {focusSite.project_code ? <Body muted>#{focusSite.project_code}</Body> : null}
              <Pressable onPress={() => openMaps(focusSite)}>
                <Row gap={1}>
                  <Ionicons name="navigate" size={14} color={theme.primary} />
                  <Text style={{ color: theme.primary, fontWeight: '600', flex: 1 }}>{siteAddress(focusSite) || `${focusSite.latitude.toFixed(5)}, ${focusSite.longitude.toFixed(5)}`}</Text>
                </Row>
              </Pressable>
              <Row gap={2} style={{ marginTop: 4 }}>
                <Ionicons name={inside ? 'checkmark-circle' : 'location'} size={18} color={inside == null ? theme.neutral : inside ? theme.success : theme.orange} />
                <Body style={{ flex: 1 }}>
                  {distance == null ? t('home.locating')
                    : inside ? t('home.inside', { radius: focusSite.radius_m })
                      : t('home.outside', { distance: formatDistance(distance), radius: focusSite.radius_m })}
                </Body>
              </Row>
              {focusSite.scheduled_start ? <Body muted>{t('home.scheduled', { start: focusSite.scheduled_start.slice(0, 5), end: focusSite.scheduled_end?.slice(0, 5) ?? '—' })}</Body> : null}
              {focusSite.instructions ? (
                <Pressable onPress={() => setShowInstr((v) => !v)}>
                  <Row gap={1}><Ionicons name={showInstr ? 'chevron-up' : 'document-text-outline'} size={16} color={theme.textMuted} /><Body muted bold>{t('home.instructions')}</Body></Row>
                  {showInstr && <Body style={{ marginTop: 6 }}>{focusSite.instructions}</Body>}
                </Pressable>
              ) : null}
            </>
          )}
        </Card>
      </FadeIn>

      {/* Only the actions that make sense right now */}
      <FadeIn delay={180}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing(3) }}>
          {st === 'none' && (
            <BigAction title={t('clock.in')} icon="play" color={theme.success} disabled={!focusSite} loading={busy === 'clock_in'}
              onPress={() => act('clock_in', selectedSite)} wide />
          )}
          {st === 'working' && (
            <BigAction title={t('clock.start_break')} icon="cafe" color={theme.warning} loading={busy === 'start_break'}
              onPress={() => act('start_break', null)} dark />
          )}
          {st === 'break' && (
            <BigAction title={t('clock.end_break')} icon="refresh" color="#3B82F6" loading={busy === 'end_break'}
              onPress={() => act('end_break', null)} />
          )}
          {st !== 'none' && (
            <BigAction title={t('clock.out')} icon="stop" color={theme.danger} loading={busy === 'clock_out'} onPress={confirmClockOut} />
          )}
        </View>
      </FadeIn>

      {st === 'working' && sites.length > 1 && (
        <Button title={t('clock.change_site')} icon="swap-horizontal" variant="secondary" onPress={() => setChangeOpen(true)} />
      )}
      {st === 'traveling' && (
        <Button title={t('clock.arrive', { site: focusSite?.name ?? '' })} icon="flag" big variant="success" loading={busy === 'site_arrive'}
          onPress={() => act('site_arrive', effective.targetSite)} />
      )}

      {st !== 'none' && <Banner tone="info" icon="eye-outline" text={t(Platform.OS === 'web' ? 'home.tracking_notice_web' : 'home.tracking_notice')} />}

      {day.weekPay && Number(membership?.hourly_rate ?? 0) > 0 && (
        <Card style={{ gap: 6 }}>
          <Label>{t('home.estimated_pay')}</Label>
          <Text style={{ fontSize: 24, fontWeight: '800', color: theme.text }}>{formatUSD(day.weekPay.gross_pay)}</Text>
          <Body muted>{t('home.pay_breakdown', { reg: day.weekPay.regular_h.toFixed(2), ot: day.weekPay.overtime_h.toFixed(2), rate: formatUSD(Number(membership?.hourly_rate ?? 0)) })}</Body>
        </Card>
      )}

      <Signature />

      <Sheet visible={changeOpen} onClose={() => setChangeOpen(false)} title={t('clock.change_site')}>
        <Body muted>{t('clock.change_site_hint')}</Body>
        {sites.filter((s) => s.id !== effective.siteId).map((s) => (
          <Card key={s.id} onPress={async () => {
            if (await confirmAsk({ title: t('clock.change_site'), message: t('clock.change_site_confirm', { site: s.name }), confirmText: t('common.confirm'), cancelText: t('common.cancel') }))
              act('site_depart', s.id);
          }}>
            <Body bold>{s.name}</Body>
            <Body muted>{siteAddress(s)}</Body>
            {fix ? <Body muted>{formatDistance(haversine(fix.lat, fix.lng, s.latitude, s.longitude))}</Body> : null}
          </Card>
        ))}
      </Sheet>
    </Screen>
  );
}

function Metric({ label, value, light }: { label: string; value: string; light?: boolean }) {
  const { theme } = useTheme();
  return (
    <View style={{ alignItems: 'center' }}>
      <Text style={{ fontSize: 18, fontWeight: '800', color: light ? theme.onPrimary : theme.text }}>{value}</Text>
      <Text style={{ fontSize: 12, color: light ? theme.onPrimary : theme.textMuted, opacity: light ? 0.85 : 1, fontWeight: '600' }}>{label}</Text>
    </View>
  );
}

function BigAction({ title, icon, color, disabled, loading, onPress, dark, wide }: {
  title: string; icon: any; color: string; disabled?: boolean; loading?: boolean; onPress: () => void; dark?: boolean; wide?: boolean;
}) {
  const { theme } = useTheme();
  const fg = dark ? '#1F1600' : '#fff';
  return (
    <Pressable disabled={disabled || loading} onPress={onPress} style={({ pressed }) => ({
      flexBasis: wide ? '100%' : '47%', flexGrow: 1, height: wide ? 120 : 104, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center', gap: 6,
      backgroundColor: disabled ? theme.cardAlt : color, opacity: pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.97 : 1 }],
    })}>
      <Ionicons name={loading ? 'hourglass' : icon} size={30} color={disabled ? theme.neutral : fg} />
      <Text style={{ fontWeight: '900', letterSpacing: 0.8, color: disabled ? theme.neutral : fg, fontSize: 14 }}>{title}</Text>
    </Pressable>
  );
}

function GpsBadge({ state, accuracy, ok }: { state: string; accuracy: number | null; ok: boolean }) {
  const { t } = useI18n();
  const { theme } = useTheme();
  const c = state !== 'ok' ? theme.danger : ok ? theme.success : theme.orange;
  const text = state === 'denied' ? t('gps.denied') : state === 'off' ? t('gps.off') : state === 'waiting' ? t('gps.waiting')
    : ok ? t('gps.ok', { acc: Math.round(accuracy ?? 0) }) : t('gps.weak', { acc: Math.round(accuracy ?? 0) });
  return (
    <Pressable onPress={() => state === 'denied' && Platform.OS !== 'web' && Linking.openSettings()}>
      <Row gap={1}>
        <Ionicons name="radio-outline" size={14} color={c} />
        <Text style={{ color: c, fontSize: 12, fontWeight: '700' }}>{text}</Text>
      </Row>
    </Pressable>
  );
}

function openMaps(s: WorkSite) {
  const q = `${s.latitude},${s.longitude}`;
  const url = Platform.OS === 'ios' ? `http://maps.apple.com/?daddr=${q}` : `https://www.google.com/maps/dir/?api=1&destination=${q}`;
  Linking.openURL(url);
}

function greetingKey(d: Date): 'home.good_morning' | 'home.good_afternoon' | 'home.good_evening' {
  const h = d.getHours();
  return h < 12 ? 'home.good_morning' : h < 18 ? 'home.good_afternoon' : 'home.good_evening';
}
