import React, { useEffect, useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import * as Location from 'expo-location';
import * as ImagePicker from 'expo-image-picker';
import {
  Banner, Body, confirmAsk, Button, Card, Chip, DateTimeField, Field, Label, Row, Screen, Toggle,
  errorText, localDate, newUuid, useAuth, signedUrl, siteAddress, supabase, uploadImage, useCompanySettings, useI18n, useLoader, useTheme, spacing,
} from '@statewide/shared';
import type { WorkSite } from '@statewide/shared';
import { DEFAULT_REGION } from '../../src/mapShared';
import { SiteMapPicker } from '../../src/SiteMapPicker';
import { geocodeAddress, reverseGeocode } from '../../src/geocode';

const RADII = [25, 50, 100, 150, 200];
const SITE_TYPES = ['residence', 'construction', 'building', 'business', 'office', 'industrial', 'warehouse', 'commercial', 'temporary'] as const;

type Form = Omit<WorkSite, 'id' | 'deleted_at'>;
const blank: Form = {
  company_id: '', job_site_code: '', site_type: 'residence', client_name: '', supervisor_id: null, notes: '',
  name: '', project_code: '', house_number: '', street: '', city: '', state: 'MA', zip_code: '',
  latitude: DEFAULT_REGION.latitude, longitude: DEFAULT_REGION.longitude, radius_m: 100, photo_path: null,
  instructions: '', start_date: null, end_date: null, scheduled_start: '07:00', scheduled_end: '16:00', active: true,
};

export default function SiteEdit() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === 'new';
  const { t } = useI18n();
  const { theme } = useTheme();
  const { tz } = useCompanySettings();
  const { companyId, can } = useAuth();
  const [f, setF] = useState<Form>(blank);
  const [placed, setPlaced] = useState(!isNew);
  const [custom, setCustom] = useState('');
  const [coordText, setCoordText] = useState('');
  const [assigned, setAssigned] = useState<string[]>([]);
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const { data } = useLoader(async () => {
    const [site, emps, as] = await Promise.all([
      isNew ? Promise.resolve({ data: null }) : supabase.from('work_sites').select('*').eq('id', id).single(),
      supabase.from('memberships').select('user_id, role, status, profile:profiles!memberships_user_id_fkey(full_name)').eq('company_id', companyId!).eq('status', 'active'),
      isNew ? Promise.resolve({ data: [] }) : supabase.from('site_assignments').select('employee_id').eq('site_id', id),
    ]);
    const employees = ((emps.data ?? []) as any[]).map((m) => ({ id: m.user_id as string, full_name: (m.profile?.full_name ?? '—') as string, role: m.role as string }))
      .sort((a, b) => a.full_name.localeCompare(b.full_name));
    return { site: site.data as WorkSite | null, employees, assigned: ((as.data ?? []) as any[]).map((a) => a.employee_id as string) };
  }, [id, companyId]);

  useEffect(() => {
    if (!data) return;
    setAssigned(data.assigned);
    if (data.site) {
      const { id: _i, deleted_at: _d, created_at: _c, updated_at: _u, created_by: _b, ...rest } = data.site as any;
      setF({ ...blank, ...rest, scheduled_start: rest.scheduled_start?.slice(0, 5) ?? null, scheduled_end: rest.scheduled_end?.slice(0, 5) ?? null });
      if (!RADII.includes(rest.radius_m)) setCustom(String(rest.radius_m));
      signedUrl('site-photos', rest.photo_path).then(setPhotoUri);
    }
  }, [data]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const moveTo = (lat: number, lng: number) => { setF((x) => ({ ...x, latitude: lat, longitude: lng })); setPlaced(true); };

  const geocode = async () => {
    setErr(null);
    const addr = siteAddress(f);
    if (!addr) { setErr(t('sites.err_address')); return; }
    try {
      const r = await geocodeAddress(addr);
      if (!r) { setErr(t('sites.err_geocode')); return; }
      moveTo(r.lat, r.lng);
    } catch { setErr(t('sites.err_geocode')); }
  };

  const useHere = async () => {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') return;
    const l = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    moveTo(l.coords.latitude, l.coords.longitude);
    try {
      const a = await reverseGeocode(l.coords.latitude, l.coords.longitude);
      if (a) setF((x) => ({ ...x, house_number: x.house_number || a.house_number || '', street: x.street || a.street || '', city: x.city || a.city || '', state: x.state || a.state || '', zip_code: x.zip_code || a.zip_code || '' }));
    } catch { /* optional */ }
  };

  const pickPhoto = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.6 });
    if (r.canceled || !r.assets[0]) return;
    try {
      const path = `${companyId}/${newUuid()}.jpg`;
      await uploadImage('site-photos', path, r.assets[0].uri);
      set('photo_path', path); setPhotoUri(r.assets[0].uri);
    } catch (e: any) { setErr(e.message); }
  };

  const save = async () => {
    setErr(null); setOk(null);
    if (f.name.trim().length < 2) { setErr(t('sites.err_name')); return; }
    if (!placed) { setErr(t('sites.err_location')); return; }
    const radius = custom ? Number(custom) : f.radius_m;
    if (!Number.isFinite(radius) || radius < 10 || radius > 5000) { setErr(t('sites.err_radius')); return; }
    if (f.start_date && f.end_date && f.end_date < f.start_date) { setErr(t('sites.err_dates')); return; }
    const timeOk = (v: string | null) => !v || /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
    if (!timeOk(f.scheduled_start) || !timeOk(f.scheduled_end)) { setErr(t('employees.err_schedule')); return; }
    setBusy(true);
    const row = { ...f, company_id: companyId!, name: f.name.trim(), job_site_code: f.job_site_code?.trim() || null, radius_m: Math.round(radius), scheduled_start: f.scheduled_start || null, scheduled_end: f.scheduled_end || null };
    try {
      let siteId = id;
      if (isNew) {
        const { data: s, error } = await supabase.from('work_sites').insert(row).select().single();
        if (error) throw error; siteId = s.id;
      } else {
        const { error } = await supabase.from('work_sites').update(row).eq('id', id);
        if (error) throw error;
      }
      const before = new Set(isNew ? [] : data?.assigned ?? []);
      const after = new Set(assigned);
      const add = [...after].filter((e) => !before.has(e)).map((employee_id) => ({ site_id: siteId, employee_id, company_id: companyId }));
      const del = [...before].filter((e) => !after.has(e));
      if (add.length) { const { error } = await supabase.from('site_assignments').insert(add); if (error) throw error; }
      if (del.length) { const { error } = await supabase.from('site_assignments').delete().eq('site_id', siteId).in('employee_id', del); if (error) throw error; }
      if (isNew) router.replace(`/site/${siteId}`); else setOk(t('common.saved'));
    } catch (e: any) { setErr(errorText(t, e.message)); }
    finally { setBusy(false); }
  };

  const remove = async () => {
    if (!(await confirmAsk({ title: t('sites.delete'), message: t('sites.delete_hint'), confirmText: t('common.delete'), cancelText: t('common.cancel'), destructive: true }))) return;
    // soft delete: time records that reference the site are preserved
    const { error } = await supabase.from('work_sites').update({ deleted_at: new Date().toISOString(), active: false }).eq('id', id);
    if (error) setErr(error.message); else router.back();
  };

  const radius = custom ? Number(custom) || 0 : f.radius_m;

  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{ title: isNew ? t('sites.new') : f.name || t('sites.title') }} />
      <Card style={{ gap: spacing(3) }}>
        <Field label={t('sites.name')} value={f.name} onChangeText={(v) => set('name', v)} placeholder="Revere — House 01" />
        <Row gap={2}>
          <Field style={{ flex: 1 }} label={t('sites.job_site_id')} value={f.job_site_code ?? ''} onChangeText={(v) => set('job_site_code', v)} placeholder="JS-001" />
          <Field style={{ flex: 1 }} label={t('sites.project_code')} value={f.project_code ?? ''} onChangeText={(v) => set('project_code', v)} />
        </Row>
        <Field label={t('sites.client')} value={f.client_name ?? ''} onChangeText={(v) => set('client_name', v)} />
        <Label>{t('sites.type')}</Label>
        <Row gap={2} style={{ flexWrap: 'wrap' }}>
          {SITE_TYPES.map((st) => <Chip key={st} label={t(`site_type.${st}`)} selected={f.site_type === st} onPress={() => set('site_type', st)} />)}
        </Row>
        <Label>{t('sites.supervisor')}</Label>
        <Row gap={2} style={{ flexWrap: 'wrap' }}>
          <Chip label={t('common.none')} selected={!f.supervisor_id} onPress={() => set('supervisor_id', null)} />
          {data?.employees.filter((e) => e.role !== 'employee').map((e) => <Chip key={e.id} label={e.full_name} selected={f.supervisor_id === e.id} onPress={() => set('supervisor_id', e.id)} />)}
        </Row>
        <Row gap={2}>
          <Field style={{ width: 90 }} label={t('sites.number')} value={f.house_number ?? ''} onChangeText={(v) => set('house_number', v)} />
          <Field style={{ flex: 1 }} label={t('sites.street')} value={f.street ?? ''} onChangeText={(v) => set('street', v)} />
        </Row>
        <Field label={t('sites.city')} value={f.city ?? ''} onChangeText={(v) => set('city', v)} />
        <Row gap={2}>
          <Field style={{ flex: 1 }} label={t('sites.state')} value={f.state ?? ''} onChangeText={(v) => set('state', v)} autoCapitalize="characters" />
          <Field style={{ flex: 1 }} label={t('sites.zip')} value={f.zip_code ?? ''} onChangeText={(v) => set('zip_code', v)} keyboardType="number-pad" maxLength={10} />
        </Row>
        <Row gap={2}>
          <Button style={{ flex: 1 }} title={t('sites.find_address')} icon="search" variant="secondary" onPress={geocode} />
          <Button style={{ flex: 1 }} title={t('sites.use_here')} icon="locate" variant="secondary" onPress={useHere} />
        </Row>
      </Card>

      <Card style={{ padding: 0, overflow: 'hidden' }}>
        <SiteMapPicker lat={f.latitude} lng={f.longitude} placed={placed} radius={radius} onMove={moveTo} />
        <View style={{ padding: spacing(3), gap: 8 }}>
          <Body muted style={{ fontSize: 12 }}>{t('sites.map_hint')}</Body>
          <Body bold>GPS: {f.latitude.toFixed(6)}, {f.longitude.toFixed(6)}</Body>
          <Row gap={2}>
            <Field style={{ flex: 1 }} label={t('sites.coords')} value={coordText} onChangeText={setCoordText}
              placeholder="42.4084, -71.0120" keyboardType="numbers-and-punctuation" autoCapitalize="none" />
            <Button title={t('common.apply')} variant="secondary" style={{ alignSelf: 'flex-end' }} onPress={() => {
              const m = coordText.match(/(-?\d+(?:\.\d+)?)\s*[,; ]\s*(-?\d+(?:\.\d+)?)/);
              const lat = m ? Number(m[1]) : NaN, lng = m ? Number(m[2]) : NaN;
              if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) moveTo(lat, lng); else setErr(t('sites.err_coords'));
            }} />
          </Row>
        </View>
      </Card>

      <Card style={{ gap: spacing(2) }}>
        <Label>{t('sites.radius')}</Label>
        <Row gap={2} style={{ flexWrap: 'wrap' }}>
          {RADII.map((r) => <Chip key={r} label={`${r} m`} selected={!custom && f.radius_m === r} onPress={() => { setCustom(''); set('radius_m', r); }} />)}
        </Row>
        <Field label={t('sites.custom_radius')} value={custom} onChangeText={setCustom} keyboardType="number-pad" placeholder="300" />
      </Card>

      <Card style={{ gap: spacing(3) }}>
        <Label>{t('sites.period')}</Label>
        <Toggle label={t('sites.has_start')} value={!!f.start_date} onChange={(on) => set('start_date', on ? localDate(new Date(), tz) : null)} />
        {f.start_date && <DateTimeField mode="date" label={t('sites.start_date')} value={new Date(f.start_date + 'T12:00:00')} onChange={(d) => set('start_date', localDate(d, tz))} />}
        <Toggle label={t('sites.has_end')} value={!!f.end_date} onChange={(on) => set('end_date', on ? localDate(new Date(), tz) : null)} />
        {f.end_date && <DateTimeField mode="date" label={t('sites.end_date')} value={new Date(f.end_date + 'T12:00:00')} onChange={(d) => set('end_date', localDate(d, tz))} />}
        <Row gap={2}>
          <Field style={{ flex: 1 }} label={t('sites.sched_start')} value={f.scheduled_start ?? ''} onChangeText={(v) => set('scheduled_start', v)} placeholder="07:00" maxLength={5} />
          <Field style={{ flex: 1 }} label={t('sites.sched_end')} value={f.scheduled_end ?? ''} onChangeText={(v) => set('scheduled_end', v)} placeholder="16:00" maxLength={5} />
        </Row>
        <Toggle label={t('sites.active_toggle')} value={f.active} onChange={(v) => set('active', v)} hint={t('sites.active_hint')} />
      </Card>

      <Card style={{ gap: spacing(3) }}>
        <Label>{t('sites.photo_instructions')}</Label>
        <Pressable onPress={pickPhoto}>
          {photoUri ? <Image source={{ uri: photoUri }} style={{ width: '100%', height: 180, borderRadius: 12 }} />
            : <View style={{ height: 120, borderRadius: 12, borderWidth: 2, borderStyle: 'dashed', borderColor: theme.border, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: theme.primary, fontWeight: '700' }}>{t('sites.add_photo')}</Text></View>}
        </Pressable>
        <Field label={t('home.instructions')} value={f.instructions ?? ''} onChangeText={(v) => set('instructions', v)} multiline />
        <Field label={t('sites.notes')} value={f.notes ?? ''} onChangeText={(v) => set('notes', v)} multiline />
      </Card>

      <Card style={{ gap: spacing(2) }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Label>{t('sites.authorized')} ({assigned.length})</Label>
          <Text style={{ color: theme.primary, fontWeight: '700' }} onPress={() => setAssigned(assigned.length === data?.employees.length ? [] : (data?.employees ?? []).map((e) => e.id))}>
            {assigned.length === data?.employees.length ? t('common.none') : t('common.all')}
          </Text>
        </Row>
        <Row gap={2} style={{ flexWrap: 'wrap' }}>
          {data?.employees.map((e) => {
            const on = assigned.includes(e.id);
            return <Chip key={e.id} label={e.full_name} selected={on} onPress={() => setAssigned(on ? assigned.filter((x) => x !== e.id) : [...assigned, e.id])} />;
          })}
        </Row>
      </Card>

      {err ? <Banner tone="danger" text={err} /> : null}
      {ok ? <Banner tone="success" text={ok} /> : null}
      <Button title={isNew ? t('sites.create') : t('common.save')} big icon="checkmark" loading={busy} onPress={save} />
      {!isNew && <Button title={t('sites.delete')} variant="ghost" icon="trash-outline" onPress={remove} />}
    </Screen>
  );
}
