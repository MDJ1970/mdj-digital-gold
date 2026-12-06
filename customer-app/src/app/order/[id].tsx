import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { supabase } from '../../lib/supabase';
import { C } from '../../lib/theme';
import { rupees, grams, dt } from '../../lib/format';
import { Btn, Card, H, Muted, Row } from '../../lib/ui';

const STEPS = ['payment_pending', 'paid', 'allocated'];

export default function OrderStatus() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [o, setO] = useState<any>(null);
  const [inv, setInv] = useState<any>(null);

  useEffect(() => {
    let stop = false; let n = 0;
    const poll = async () => {
      const { data } = await supabase.from('orders').select('*').eq('id', id).maybeSingle();
      if (stop) return;
      setO(data);
      if (data?.status === 'allocated') {
        const { data: i } = await supabase.from('invoices').select('*').eq('order_id', id).maybeSingle();
        setInv(i); return;
      }
      if (data?.status === 'failed' || ++n > 60) return;
      setTimeout(poll, 3000);
    };
    poll();
    return () => { stop = true; };
  }, [id]);

  if (!o) return <ActivityIndicator style={{ marginTop: 40 }} color={C.maroon} />;
  const idx = STEPS.indexOf(o.status);
  const failed = o.status === 'failed';

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }}>
      <Card>
        <H>{failed ? 'Payment not completed' : o.status === 'allocated' ? 'Gold added to your balance' : 'Waiting for payment confirmation'}</H>
        {!failed && STEPS.map((s, i) => (
          <View key={s} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 6 }}>
            <Text style={{ fontSize: 18, color: i <= idx ? C.ok : C.line, width: 28 }}>{i <= idx ? '●' : '○'}</Text>
            <Text style={{ color: i <= idx ? C.ink : C.muted, fontSize: 15 }}>
              {s === 'payment_pending' ? 'Order created, price locked' : s === 'paid' ? 'Payment received' : 'Gold allocated to your account'}
            </Text>
            {i === idx + 1 && <ActivityIndicator style={{ marginLeft: 8 }} size="small" color={C.maroon} />}
          </View>
        ))}
        {failed && <Muted>{o.failure_reason?.includes('refund') ? 'Your payment will be refunded to the original payment method within 5 to 7 working days.' : 'No gold was added. If money was deducted, it will be refunded automatically.'}</Muted>}
      </Card>
      <Card>
        <Row label="Order" value={o.order_no} />
        <Row label="Rate" value={`${rupees(o.buy_rate_per_g)}/g`} />
        <Row label="Gold value" value={rupees(o.gold_value_inr)} />
        <Row label="GST" value={rupees(o.gst_inr)} />
        <Row label="Total" value={rupees(o.total_inr)} bold />
        <Row label="Gold" value={grams(o.grams)} bold />
        <Row label="Created" value={dt(o.created_at)} />
        {inv && <Row label="Receipt no." value={inv.invoice_no} />}
      </Card>
      <Btn title="Back to home" onPress={() => router.replace('/')} />
    </ScrollView>
  );
}
