import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { supabase, TEST_MODE, errMsg } from '../lib/supabase';
import { C } from '../lib/theme';
import { Btn, Card, ErrorText, Field, Muted, TestBanner } from '../lib/ui';

export default function Login() {
  const [mode, setMode] = useState<'phone' | 'email'>('phone');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [sent, setSent] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const e164 = () => '+91' + phone.replace(/\D/g, '').slice(-10);

  const sendOtp = async () => {
    setErr(null);
    if (phone.replace(/\D/g, '').length < 10) return setErr('Enter your 10-digit mobile number');
    setBusy(true);
    const { error } = await supabase.auth.signInWithOtp({ phone: e164() });
    setBusy(false);
    if (error) return setErr(errMsg(error));
    setSent(true);
  };
  const verify = async () => {
    setErr(null); setBusy(true);
    const { error } = await supabase.auth.verifyOtp({ phone: e164(), token: otp.trim(), type: 'sms' });
    setBusy(false);
    if (error) setErr(errMsg(error));
  };
  const emailLogin = async () => {
    setErr(null); setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) setErr(errMsg(error));
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.maroon }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {TEST_MODE && <TestBanner />}
      <ScrollView contentContainerStyle={st.wrap} keyboardShouldPersistTaps="handled">
        <Text style={st.brand}>MDJ</Text>
        <Text style={st.title}>Digital Gold</Text>
        <Text style={st.sub}>Save in 24K gold. Use it for jewellery at MDJ showrooms.</Text>
        <Card style={{ marginTop: 28 }}>
          {mode === 'phone' ? (
            <>
              <Field label="Mobile number" keyboardType="phone-pad" placeholder="98xxxxxxxx" value={phone}
                onChangeText={setPhone} maxLength={14} editable={!sent} />
              {sent && <Field label="6-digit OTP" keyboardType="number-pad" value={otp} onChangeText={setOtp} maxLength={6} />}
              {!sent ? <Btn title="Send OTP" onPress={sendOtp} busy={busy} />
                : <><Btn title="Verify and continue" onPress={verify} busy={busy} />
                    <Btn title="Change number" kind="ghost" onPress={() => { setSent(false); setOtp(''); }} /></>}
            </>
          ) : (
            <>
              <Field label="Test email" autoCapitalize="none" keyboardType="email-address" value={email} onChangeText={setEmail} />
              <Field label="Password" secureTextEntry value={password} onChangeText={setPassword} />
              <Btn title="Sign in (test)" onPress={emailLogin} busy={busy} />
            </>
          )}
          <ErrorText text={err} />
          {TEST_MODE && (
            <Pressable onPress={() => { setMode(mode === 'phone' ? 'email' : 'phone'); setErr(null); }}>
              <Text style={st.switch}>{mode === 'phone' ? 'Use test email login instead' : 'Use mobile OTP instead'}</Text>
            </Pressable>
          )}
        </Card>
        <Muted style={{ color: '#e9d9c4', textAlign: 'center', marginTop: 8 }}>
          By continuing you agree to the MDJ Gold Purchase Plan terms and privacy notice.
        </Muted>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
const st = StyleSheet.create({
  wrap: { padding: 24, paddingTop: 80 },
  brand: { color: C.gold, fontSize: 18, letterSpacing: 6, fontWeight: '700' },
  title: { color: C.white, fontSize: 34, fontWeight: '800', marginTop: 4 },
  sub: { color: '#e9d9c4', fontSize: 15, marginTop: 8, lineHeight: 21 },
  switch: { color: C.maroon2, textAlign: 'center', marginTop: 14, fontWeight: '600' },
});
