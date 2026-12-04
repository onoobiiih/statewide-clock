import React, { useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Ionicons } from '@expo/vector-icons';
import { Button, Label, Row } from './ui';
import { useTheme, radius, spacing } from '../theme';
import { useI18n } from '../i18n';
import { formatDate, formatTime } from '../format';

/** Date and/or time picker. value is a Date. */
export function DateTimeField({ label, value, onChange, mode = 'datetime', maximumDate }: {
  label: string; value: Date; onChange: (d: Date) => void; mode?: 'date' | 'time' | 'datetime'; maximumDate?: Date;
}) {
  const { theme } = useTheme();
  const { lang } = useI18n();
  const [show, setShow] = useState<null | 'date' | 'time'>(null);
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const box = (txt: string, m: 'date' | 'time', icon: any) => (
    <Pressable onPress={() => setShow(m)} style={{
      flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: theme.input,
      borderWidth: 1.5, borderColor: theme.border, borderRadius: radius.md, padding: spacing(3),
    }}>
      <Ionicons name={icon} size={18} color={theme.primary} />
      <Text style={{ color: theme.text, fontSize: 16 }}>{txt}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 6 }}>
      <Label>{label}</Label>
      <Row gap={2}>
        {mode !== 'time' && box(formatDate(value, lang, tz), 'date', 'calendar-outline')}
        {mode !== 'date' && box(formatTime(value, lang, tz), 'time', 'time-outline')}
      </Row>
      {show && (
        <DateTimePicker
          value={value}
          mode={show}
          maximumDate={maximumDate}
          display={Platform.OS === 'ios' ? 'spinner' : 'default'}
          onChange={(e: any, d?: Date) => {
            if (Platform.OS !== 'ios') setShow(null);
            if (e.type === 'dismissed' || !d) return;
            const next = new Date(value);
            if (show === 'date') next.setFullYear(d.getFullYear(), d.getMonth(), d.getDate());
            else next.setHours(d.getHours(), d.getMinutes(), 0, 0);
            onChange(next);
          }}
        />
      )}
      {show && Platform.OS === 'ios' ? <Button title="OK" variant="secondary" onPress={() => setShow(null)} /> : null}
    </View>
  );
}

