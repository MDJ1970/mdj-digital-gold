import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { C } from '../lib/theme';

export default function RootLayout() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (session === undefined) return;
    const onLogin = segments[0] === 'login';
    if (!session && !onLogin) router.replace('/login');
    if (session && onLogin) {
      supabase.rpc('ensure_customer').then(() => router.replace('/'));
    }
  }, [session, segments]);

  if (session === undefined) {
    return <View style={{ flex: 1, justifyContent: 'center', backgroundColor: C.cream }}><ActivityIndicator color={C.maroon} /></View>;
  }
  return (
    <>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerStyle: { backgroundColor: C.maroon }, headerTintColor: C.white, contentStyle: { backgroundColor: C.cream } }}>
        <Stack.Screen name="login" options={{ headerShown: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="checkout" options={{ title: 'Secure payment' }} />
        <Stack.Screen name="order/[id]" options={{ title: 'Payment status' }} />
      </Stack>
    </>
  );
}
