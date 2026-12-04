import React, { useState } from 'react';
import { Text } from 'react-native';
import {
  Card, Empty, ListItem, Screen, Sheet, formatDateTime, supabase, useCompanySettings, useI18n, useLoader, useTheme,
} from '@statewide/shared';

interface AuditRow { id: number; actor_id: string | null; action: string; entity: string; entity_id: string | null; before: any; after: any; created_at: string }

export default function Audit() {
  const { t, lang } = useI18n();
  const { theme } = useTheme();
  const { tz } = useCompanySettings();
  const [open, setOpen] = useState<AuditRow | null>(null);
  const { data, loading, reload } = useLoader(async () => {
    const [a, p] = await Promise.all([
      supabase.from('audit_log').select('*').order('created_at', { ascending: false }).limit(300),
      supabase.from('profiles').select('id,full_name'),
    ]);
    return { rows: (a.data ?? []) as AuditRow[], names: new Map(((p.data ?? []) as any[]).map((x) => [x.id, x.full_name as string])) };
  }, []);

  return (
    <Screen edges={['bottom']} refreshing={loading} onRefresh={reload}>
      <Card>
        {!data?.rows.length && <Empty text={t('audit.empty')} />}
        {data?.rows.map((r) => (
          <ListItem key={r.id} icon="document-lock-outline" onPress={() => setOpen(r)}
            title={`${r.action} · ${r.entity}`}
            subtitle={`${r.actor_id ? data.names.get(r.actor_id) ?? r.actor_id.slice(0, 8) : t('audit.system')} · ${formatDateTime(r.created_at, lang, tz)}`} />
        ))}
      </Card>
      <Sheet visible={!!open} onClose={() => setOpen(null)} title={open ? `${open.action} · ${open.entity}` : ''}>
        <Text selectable style={{ color: theme.textMuted, fontFamily: 'Courier', fontSize: 12 }}>
          {open ? `${t('audit.before')}:\n${JSON.stringify(open.before, null, 2)}\n\n${t('audit.after')}:\n${JSON.stringify(open.after, null, 2)}` : ''}
        </Text>
      </Sheet>
    </Screen>
  );
}
