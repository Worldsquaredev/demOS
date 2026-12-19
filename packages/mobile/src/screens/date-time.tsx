import React, { useState } from 'react';
import { Modal, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Btn, Card, Field, Txt } from '../ui';
import { useTheme } from '../theme';

export function DateTimeField({ label, value, onChange, optional = false, fallback }: {
  label: string; value?: string; onChange: (value: string) => void; optional?: boolean; fallback?: string;
}) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState(new Date());
  const [month, setMonth] = useState(new Date());
  const [hour, setHour] = useState('12');
  const [minute, setMinute] = useState('00');
  const [error, setError] = useState('');
  const show = () => {
    const parsed = new Date(value || fallback || Date.now() + 86400000);
    const initial = Number.isFinite(parsed.getTime()) ? parsed : new Date();
    setDay(initial); setMonth(new Date(initial.getFullYear(), initial.getMonth(), 1));
    setHour(String(initial.getHours()).padStart(2, '0')); setMinute(String(initial.getMinutes()).padStart(2, '0'));
    setError(''); setOpen(true);
  };
  const first = new Date(month.getFullYear(), month.getMonth(), 1).getDay();
  const total = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells = Array.from({ length: Math.ceil((first + total) / 7) * 7 }, (_, i) => i - first + 1);
  return <View style={{ marginBottom: 12 }}>
    <Txt variant="label">{label}</Txt>
    <Btn label={value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString() : 'Choose date and time'} variant="secondary" onPress={show} />
    <Txt variant="note">Times are shown in this device’s local time zone.</Txt>
    {optional && !!value && <Btn label={`Clear ${label.toLowerCase()}`} variant="ghost" onPress={() => onChange('')} />}
    <Modal visible={open} transparent animationType="none" onRequestClose={() => setOpen(false)}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.6)', padding: 12 }}>
        <ScrollView style={{ maxHeight: '95%', backgroundColor: theme.background, borderRadius: 16 }} contentContainerStyle={{ padding: 12 }} accessibilityViewIsModal>
          <Txt variant="h2">{label}</Txt>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Btn label="Previous" variant="ghost" onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} />
            <Txt variant="note">{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</Txt>
            <Btn label="Next" variant="ghost" onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} />
          </View>
          <View style={{ flexDirection: 'row' }}>
            {Array.from({ length: 7 }, (_, i) => <View key={i} style={{ flex: 1, alignItems: 'center' }}>
              <Txt variant="note">{new Date(2024, 0, 7 + i).toLocaleDateString(undefined, { weekday: 'narrow' })}</Txt>
            </View>)}
          </View>
          {Array.from({ length: cells.length / 7 }, (_, row) => <View key={row} style={{ flexDirection: 'row' }}>
            {cells.slice(row * 7, row * 7 + 7).map(number => {
              const valid = number > 0 && number <= total;
              const date = new Date(month.getFullYear(), month.getMonth(), number);
              const selected = valid && day.toDateString() === date.toDateString();
              return valid ? <TouchableOpacity key={number} accessibilityRole="button" accessibilityLabel={date.toLocaleDateString(undefined, { dateStyle: 'full' })}
                accessibilityState={{ selected }} onPress={() => setDay(date)} style={{ flex: 1, minHeight: 48, justifyContent: 'center', alignItems: 'center',
                  borderRadius: 12, backgroundColor: selected ? theme.secondary : 'transparent', borderWidth: selected ? 1 : 0, borderColor: theme.border }}>
                <Text style={{ color: selected ? theme.secondaryForeground : theme.foreground, fontSize: 16 }}>{number}</Text>
              </TouchableOpacity> : <View key={number} style={{ flex: 1, minHeight: 48 }} />;
            })}
          </View>)}
          <Card>
            <Txt variant="p">{day.toLocaleDateString(undefined, { dateStyle: 'full' })}</Txt>
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <View style={{ flex: 1 }}><Field label="Hour (0–23)" value={hour} onChangeText={setHour} keyboardType="numeric" /></View>
              <View style={{ flex: 1 }}><Field label="Minute (0–59)" value={minute} onChangeText={setMinute} keyboardType="numeric" /></View>
            </View>
            {!!error && <Txt variant="err" accessibilityLiveRegion="assertive">{error}</Txt>}
            <Btn label="Use date and time" onPress={() => {
              const h = Number(hour), m = Number(minute);
              if (!hour.trim() || !minute.trim() || !Number.isInteger(h) || h < 0 || h > 23 || !Number.isInteger(m) || m < 0 || m > 59) {
                setError('Use an hour from 0 to 23 and a minute from 0 to 59.'); return;
              }
              const selected = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m);
              if (selected.getHours() !== h || selected.getMinutes() !== m) { setError('That local time is unavailable because the clocks change. Choose another time.'); return; }
              onChange(selected.toISOString()); setOpen(false);
            }} />
            <Btn label="Cancel" variant="ghost" onPress={() => setOpen(false)} />
          </Card>
        </ScrollView>
      </View>
    </Modal>
  </View>;
}
