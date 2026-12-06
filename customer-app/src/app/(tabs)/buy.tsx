import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { supabase, payments, errMsg, TEST_MODE } from '../../lib/supabase';
import { C } from '../../lib/theme';
import { rupees, grams } from '../../lib/format';
import { Btn, Card, ErrorText, Field, H, Muted, Row, TestBanner } from '../../lib/ui';

type Quote = { id: string; total_inr: number; gold_value_inr: number; gst_inr: number; grams: number; buy_rate_per_g: number; gst_pct: number; expires_at: string };

export default function Buy() {
  const router = useRouter();
  const [by, setBy] = useState<'amount' | 'grams'>('amount');
  const [value, setValue] = useState('1000');
  const [quote, setQuote] = useState<Quote | null>(null);
  const [left, setLeft] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [mock, setMock] = useState<any>(null);
  const [rate, setRate] = useState<number | null>(null);

  useFocusEffect(useCallback(() => {
    supabase.rpc('current_rate').then(({ data }) => setRate(data?.buy_rate_per_g ?? null));
  }, []));

  useEffect(() => {
    if (!quote) return;
    const tick = () => setLeft(Math.max(0, Math.floor((new Date(quote.expires_at).getTime() - Date.now()) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [quote]);

  const getPrice = async () => {
    setErr(null); setMock(null); setBusy(true);
    const n = Number(value);
    const { data, error } = await supabase.rpc('create_quote', by === 'amount' ? { p_amount_inr: n } : { p_grams: n });
    setBusy(false);
    if (error) return setErr(errMsg(error));
    setQuote(data as Quote);
  };

  const pay = async () => {
    if (!quote) return;
    setErr(null); setBusy(true);
    try {
      const o = await payments({ action: 'create', quote_id: quote.id });
      setQuote(null);
      if (o.mode === 'mock') setMock(o);
      else router.push({ pathname: '/checkout', params: { data: JSON.stringify(o) } });
    } catch (e) {
      setErr(errMsg(e));
      if (String(e).includes('expired')) setQuote(null);
    } finally { setBusy(false); }
  };

  const mockPay = async (simulate?: 'fail') => {
    setBusy(true);
    try {
      await payments({ action: 'mock_pay', order_id: mock.order_id, simulate });
      router.push({ pathname: '/order/[id]', params: { id: mock.order_id } });
      setMock(null);
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };

  const quick = by === 'amount' ? ['500', '1000', '2500', '5000'] : ['0.1', '0.5', '1', '2'];
  const mm = String(Math.floor(left / 60)).padStart(1, '0'), ss = String(left % 60).padStart(2, '0');

  return (
    <View style={{ flex: 1 }}>
      {TEST_MODE && <TestBanner />}
      <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
        {!quote && !mock && (
          <Card>
            <View style={st.toggle}>
              {(['amount', 'grams'] as const).map((k) => (
                <Pressable key={k} onPress={() => { setBy(k); setValue(k === 'amount' ? '1000' : '0.5'); }} style={[st.tab, by === k && st.tabOn]}>
                  <Text style={[st.tabText, by === k && st.tabTextOn]}>{k === 'amount' ? 'Buy in ₹' : 'Buy in grams'}</Text>
                </Pressable>
              ))}
            </View>
            <Field label={by === 'amount' ? 'Amount (₹, including GST)' : 'Grams'} keyboardType="decimal-pad" value={value} onChangeText={setValue} />
            <View style={st.quickRow}>
              {quick.map((q) => (
                <Pressable key={q} onPress={() => setValue(q)} style={st.quick}><Text style={st.quickText}>{by === 'amount' ? `₹${q}` : `${q} g`}</Text></Pressable>
              ))}
            </View>
            {rate && <Muted style={{ marginTop: 8 }}>Current buy rate {rupees(rate)}/g + 3% GST</Muted>}
            <Btn title="Get locked price" onPress={getPrice} busy={busy} />
            <ErrorText text={err} />
          </Card>
        )}

        {quote && (
          <Card style={{ borderColor: C.gold }}>
            <H>Price locked</H>
            <Text style={[st.timer, left < 60 && { color: C.bad }]}>{left > 0 ? `${mm}:${ss} left` : 'Price lock expired'}</Text>
            <Row label="Rate (24K 999)" value={`${rupees(quote.buy_rate_per_g)}/g`} />
            <Row label="Gold value" value={rupees(quote.gold_value_inr)} />
            <Row label={`GST (${quote.gst_pct}%)`} value={rupees(quote.gst_inr)} />
            <Row label="Fees" value={rupees(0)} />
            <Row label="You pay" value={rupees(quote.total_inr)} bold />
            <Row label="Gold you get" value={grams(quote.grams)} bold />
            <Muted style={{ marginTop: 8 }}>
              Gold is added to your balance only after the payment is confirmed. It can be used towards jewellery at MDJ showrooms within 365 days.
            </Muted>
            {left > 0 ? <Btn title={`Pay ${rupees(quote.total_inr)}`} onPress={pay} busy={busy} />
              : <Btn title="Get a new price" onPress={getPrice} busy={busy} />}
            <Btn title="Cancel" kind="ghost" onPress={() => setQuote(null)} />
            <ErrorText text={err} />
          </Card>
        )}

        {mock && (
          <Card style={{ borderColor: C.warn }}>
            <H>Test payment</H>
            <Muted>Razorpay test keys are not connected yet, so this is a simulated payment. No money moves.</Muted>
            <Row label="Order" value={mock.order_no} />
            <Row label="Amount" value={rupees(mock.amount_paise / 100)} bold />
            <Btn title="Simulate successful payment" onPress={() => mockPay()} busy={busy} />
            <Btn title="Simulate failed payment" kind="ghost" onPress={() => mockPay('fail')} />
            <ErrorText text={err} />
          </Card>
        )}
      </ScrollView>
    </View>
  );
}

const st = StyleSheet.create({
  toggle: { flexDirection: 'row', backgroundColor: C.cream, borderRadius: 12, padding: 4, marginBottom: 14 },
  tab: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  tabOn: { backgroundColor: C.maroon },
  tabText: { color: C.maroon, fontWeight: '600' },
  tabTextOn: { color: C.white },
  quickRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  quick: { borderWidth: 1, borderColor: C.gold, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6 },
  quickText: { color: C.ink, fontWeight: '600' },
  timer: { fontSize: 22, fontWeight: '800', color: C.maroon, marginBottom: 8 },
});
