import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { supabase } from '../../lib/supabase';
import { C } from '../../lib/theme';
import { rupees, grams, dt, d } from '../../lib/format';
import { Card, Muted, Pill, Row } from '../../lib/ui';

const LABEL: Record<string, string> = {
  purchase_credit: 'Bought gold', redemption_debit: 'Used at showroom', redemption_reversal: 'Returned to balance',
  cash_out_debit: 'Cash out', adjustment_credit: 'Adjustment (credit)', adjustment_debit: 'Adjustment (debit)',
};
const tone = (s: string) => (s === 'allocated' ? 'ok' : s === 'failed' ? 'bad' : 'warn') as any;

export default function History() {
  const router = useRouter();
  const [tab, setTab] = useState<'ledger' | 'orders' | 'lots'>('ledger');
  const [ledger, setLedger] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [lots, setLots] = useState<any[]>([]);

  const load = useCallback(async () => {
    const [l, o, g] = await Promise.all([
      supabase.from('gold_ledger').select('*').order('created_at', { ascending: false }).limit(100),
      supabase.from('orders').select('*, invoices(invoice_no)').order('created_at', { ascending: false }).limit(100),
      supabase.from('gold_lots').select('*').gt('grams_remaining', 0).order('use_by'),
    ]);
    setLedger(l.data ?? []); setOrders(o.data ?? []); setLots(g.data ?? []);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }} refreshControl={<RefreshControl refreshing={false} onRefresh={load} />}>
      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
        {(['ledger', 'orders', 'lots'] as const).map((k) => (
          <Pressable key={k} onPress={() => setTab(k)} style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: tab === k ? C.maroon : C.white, borderWidth: 1, borderColor: C.line }}>
            <Text style={{ color: tab === k ? C.white : C.ink, fontWeight: '600' }}>{k === 'ledger' ? 'Gold statement' : k === 'orders' ? 'Payments' : 'Use-by dates'}</Text>
          </Pressable>
        ))}
      </View>

      {tab === 'ledger' && (ledger.length ? ledger.map((e) => (
        <Card key={e.id}>
          <Row label={LABEL[e.entry_type] ?? e.entry_type} value={`${Number(e.grams) > 0 ? '+' : ''}${grams(e.grams)}`} bold />
          <Row label={dt(e.created_at)} value={`Balance ${grams(e.balance_after)}`} />
          {e.value_inr && <Muted>{rupees(e.value_inr)} at {rupees(e.rate_per_g)}/g · {e.note}</Muted>}
        </Card>
      )) : <Muted>No transactions yet.</Muted>)}

      {tab === 'orders' && (orders.length ? orders.map((o) => (
        <Pressable key={o.id} onPress={() => router.push({ pathname: '/order/[id]', params: { id: o.id } })}>
          <Card>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '700' }}>{o.order_no}</Text>
              <Pill text={o.status.replace('_', ' ')} tone={tone(o.status)} />
            </View>
            <Row label={dt(o.created_at)} value={rupees(o.total_inr)} />
            <Row label="Gold" value={grams(o.grams)} />
            {o.invoices?.[0]?.invoice_no && <Muted>Receipt {o.invoices[0].invoice_no}</Muted>}
          </Card>
        </Pressable>
      )) : <Muted>No payments yet.</Muted>)}

      {tab === 'lots' && (lots.length ? lots.map((l) => (
        <Card key={l.id}>
          <Row label={`Bought ${d(l.created_at)}`} value={grams(l.grams_remaining)} bold />
          <Row label="Use by" value={l.use_by ? d(l.use_by) : 'No limit'} />
        </Card>
      )) : <Muted>No gold yet.</Muted>)}
    </ScrollView>
  );
}
