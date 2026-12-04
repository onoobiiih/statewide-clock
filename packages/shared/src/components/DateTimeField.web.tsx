import React from 'react';
import { View } from 'react-native';
import { Label, Row } from './ui';
import { useTheme, radius } from '../theme';

const pad = (n: number) => String(n).padStart(2, '0');
const toDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const toTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Web: native browser date/time inputs (same props as the mobile picker). */
export function DateTimeField({ label, value, onChange, mode = 'datetime', maximumDate }: {
  label: string; value: Date; onChange: (d: Date) => void; mode?: 'date' | 'time' | 'datetime'; maximumDate?: Date;
}) {
  const { theme } = useTheme();
  const style: any = {
    flex: 1, fontSize: 16, padding: 12, borderRadius: radius.md, border: `1.5px solid ${theme.border}`,
    background: theme.input, color: theme.text, colorScheme: theme.mode, fontFamily: 'inherit', minWidth: 0,
  };
  const set = (kind: 'date' | 'time', v: string) => {
    if (!v) return;
    const next = new Date(value);
    if (kind === 'date') { const [y, m, d] = v.split('-').map(Number); next.setFullYear(y, m - 1, d); }
    else { const [h, mi] = v.split(':').map(Number); next.setHours(h, mi, 0, 0); }
    onChange(next);
  };
  return (
    <View style={{ gap: 6 }}>
      <Label>{label}</Label>
      <Row gap={2}>
        {mode !== 'time' && React.createElement('input', {
          type: 'date', value: toDate(value), max: maximumDate ? toDate(maximumDate) : undefined, style,
          onChange: (e: any) => set('date', e.target.value),
        })}
        {mode !== 'date' && React.createElement('input', {
          type: 'time', value: toTime(value), style, onChange: (e: any) => set('time', e.target.value),
        })}
      </Row>
    </View>
  );
}
