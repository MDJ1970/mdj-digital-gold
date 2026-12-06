import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, TextInputProps, View, ViewStyle } from 'react-native';
import { C } from './theme';

export function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[s.card, style]}>{children}</View>;
}
export function H({ children }: { children: React.ReactNode }) {
  return <Text style={s.h}>{children}</Text>;
}
export function Muted({ children, style }: { children: React.ReactNode; style?: any }) {
  return <Text style={[s.muted, style]}>{children}</Text>;
}
export function Row({ label, value, bold }: { label: string; value: React.ReactNode; bold?: boolean }) {
  return (
    <View style={s.row}>
      <Text style={[s.rowLabel, bold && s.bold]}>{label}</Text>
      <Text style={[s.rowValue, bold && s.bold]}>{value}</Text>
    </View>
  );
}
export function Btn({ title, onPress, kind = 'primary', busy, disabled }: {
  title: string; onPress: () => void; kind?: 'primary' | 'gold' | 'ghost' | 'danger'; busy?: boolean; disabled?: boolean;
}) {
  const bg = kind === 'primary' ? C.maroon : kind === 'gold' ? C.gold : kind === 'danger' ? C.bad : 'transparent';
  const fg = kind === 'ghost' ? C.maroon : kind === 'gold' ? C.ink : C.white;
  return (
    <Pressable onPress={onPress} disabled={busy || disabled}
      style={({ pressed }) => [s.btn, { backgroundColor: bg, opacity: disabled ? 0.45 : pressed ? 0.85 : 1 },
        kind === 'ghost' && { borderWidth: 1, borderColor: C.maroon }]}>
      {busy ? <ActivityIndicator color={fg} /> : <Text style={[s.btnText, { color: fg }]}>{title}</Text>}
    </Pressable>
  );
}
export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput placeholderTextColor="#aaa" style={s.input} {...props} />
    </View>
  );
}
export function Pill({ text, tone = 'muted' }: { text: string; tone?: 'ok' | 'warn' | 'bad' | 'muted' }) {
  const color = { ok: C.ok, warn: C.warn, bad: C.bad, muted: C.muted }[tone];
  return <Text style={[s.pill, { color, borderColor: color }]}>{text}</Text>;
}
export function ErrorText({ text }: { text?: string | null }) {
  return text ? <Text style={s.err}>{text}</Text> : null;
}
export function TestBanner() {
  return <Text style={s.test}>TEST ENVIRONMENT · demo rates · no real money</Text>;
}

const s = StyleSheet.create({
  card: { backgroundColor: C.white, borderRadius: 16, padding: 16, marginBottom: 14, borderWidth: 1, borderColor: C.line },
  h: { fontSize: 18, fontWeight: '700', color: C.ink, marginBottom: 8 },
  muted: { color: C.muted, fontSize: 13, lineHeight: 18 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 5 },
  rowLabel: { color: C.muted, fontSize: 14, flex: 1, paddingRight: 8 },
  rowValue: { color: C.ink, fontSize: 14, textAlign: 'right' },
  bold: { fontWeight: '700', color: C.ink },
  btn: { borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginTop: 10 },
  btnText: { fontSize: 16, fontWeight: '700' },
  label: { color: C.muted, fontSize: 13, marginBottom: 4 },
  input: { borderWidth: 1, borderColor: C.line, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11, fontSize: 16, backgroundColor: C.white, color: C.ink },
  pill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2, fontSize: 12, fontWeight: '600', alignSelf: 'flex-start', overflow: 'hidden' },
  err: { color: C.bad, marginTop: 8, fontSize: 14 },
  test: { backgroundColor: '#fff4d6', color: C.warn, textAlign: 'center', fontSize: 12, paddingVertical: 4, fontWeight: '600' },
});
