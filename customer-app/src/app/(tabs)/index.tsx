import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { supabase, TEST_MODE } from '../../lib/supabase';
import { C } from '../../lib/theme';
import { rupees, grams, dt, d } from '../../lib/format';
import { Btn, Card, H, Muted, Row, TestBanner } from '../../lib/ui';

export default function Home() {
  const router = useRouter();
  const [sum, setSum] = useState<any>(null);
  const [me, setMe] = useState<any>(null);
  const [kyc, setKyc] = useState<any>(null);
  const [pending, setPending] = useState(0);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [s, c, k, r] = await Promise.all([
      supabase.rpc('get_my_summary'),
      supabase.from('customers').select('*').maybeSingle(),
      supabase.from('customer_kyc').select('status, rejection_reason').maybeSingle(),
      supabase.from('redemptions').select('id', { count: 'exact', head: true }).in('status', ['awaiting_customer', 'code_issued']),
    ]);
    setSum(s.data); setMe(c.data); setKyc(k.data); setPending(r.count ?? 0);
    setLoading(false);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const needsSetup = me && (!me.terms_accepted_at || !me.full_name || kyc?.status !== 'verified');

  return (
    <View style={{ flex: 1 }}>
      {TEST_MODE && <TestBanner />}
      <ScrollView contentContainerStyle={{ padding: 16 }} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
        <View style={st.hero}>
          <Text style={st.heroLabel}>Your MDJ gold</Text>
          <Text style={st.heroGrams}>{grams(sum?.grams)}</Text>
          <Text style={st.heroValue}>≈ {rupees(sum?.value_at_redemption_rate_inr)} at today's showroom rate</Text>
          {Number(sum?.reserved_grams) > 0 && <Text style={st.heroNote}>{grams(sum?.reserved_grams)} on hold for a showroom redemption</Text>}
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
            <View style={{ flex: 1 }}><Btn title="Buy gold" kind="gold" onPress={() => router.push('/buy')} /></View>
            <View style={{ flex: 1 }}><Btn title="Use at showroom" kind="ghost" onPress={() => router.push('/redeem')} /></View>
          </View>
        </View>

        {pending > 0 && (
          <Card style={{ borderColor: C.gold, backgroundColor: C.goldSoft }}>
            <H>Showroom request waiting</H>
            <Muted>Staff have prepared a redemption for you. Review the bill and approve it.</Muted>
            <Btn title="Review now" onPress={() => router.push('/redeem')} />
          </Card>
        )}

        {needsSetup && (
          <Card style={{ borderColor: C.warn }}>
            <H>Finish setting up</H>
            <Muted>
              {!me.full_name ? 'Add your name and address. ' : ''}
              {!me.terms_accepted_at ? 'Accept the plan terms. ' : ''}
              {kyc?.status === 'not_started' ? 'Submit your PAN for KYC. ' : ''}
              {kyc?.status === 'submitted' ? 'Your KYC is being checked by MDJ. ' : ''}
              {kyc?.status === 'rejected' ? `KYC was not accepted: ${kyc.rejection_reason ?? ''} ` : ''}
            </Muted>
            <Btn title="Go to profile" kind="ghost" onPress={() => router.push('/profile')} />
          </Card>
        )}

        <Card>
          <H>Today's rates (24K 999)</H>
          <Row label="You buy at (per gram, excl. GST)" value={rupees(sum?.buy_rate_per_g)} />
          <Row label="Showroom redemption rate (per gram)" value={rupees(sum?.redemption_rate_per_g)} />
          <Row label={`GST`} value={`${sum?.gst_pct ?? 3}%`} />
          <Muted style={{ marginTop: 6 }}>Updated {dt(sum?.rate_time)}. Rates change during the day.</Muted>
        </Card>

        {sum?.plan_structure === 'A1' && (
          <Card>
            <H>How your plan works</H>
            <Muted>
              Each purchase can be used towards jewellery at participating MDJ showrooms within 365 days.
              Making charges, stone charges and taxes on the jewellery are billed separately.
              {sum?.cash_out_enabled ? '' : ' Cash withdrawal is not offered at this time.'}
            </Muted>
            {(sum?.expiring_soon ?? []).length > 0 && (
              <View style={{ marginTop: 10 }}>
                <Text style={{ fontWeight: '700', color: C.warn }}>Use soon</Text>
                {sum.expiring_soon.map((l: any, i: number) => (
                  <Row key={i} label={`Use by ${d(l.use_by)}`} value={grams(l.grams)} />
                ))}
              </View>
            )}
          </Card>
        )}
        <Muted style={{ textAlign: 'center', marginBottom: 24 }}>
          Digital gold is not regulated by SEBI or RBI. Gold prices can go down as well as up.
        </Muted>
      </ScrollView>
    </View>
  );
}

const st = StyleSheet.create({
  hero: { backgroundColor: C.maroon, borderRadius: 20, padding: 20, marginBottom: 14 },
  heroLabel: { color: '#e9d9c4', fontSize: 14 },
  heroGrams: { color: C.gold, fontSize: 38, fontWeight: '800', marginTop: 4 },
  heroValue: { color: C.white, fontSize: 15, marginTop: 2 },
  heroNote: { color: '#f2c879', fontSize: 13, marginTop: 6 },
});
