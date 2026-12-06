import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { supabase, errMsg, TEST_MODE } from '../../lib/supabase';
import { C } from '../../lib/theme';
import { rupees, grams, dt } from '../../lib/format';
import { Btn, Card, ErrorText, H, Muted, Pill, Row, TestBanner } from '../../lib/ui';

const SLOTS = ['11:00', '13:00', '15:00', '17:00', '19:00'];

export default function Redeem() {
  const [sum, setSum] = useState<any>(null);
  const [rooms, setRooms] = useState<any[]>([]);
  const [reqs, setReqs] = useState<any[]>([]);
  const [appts, setAppts] = useState<any[]>([]);
  const [codes, setCodes] = useState<Record<string, { code: string; expires_at: string }>>({});
  const [room, setRoom] = useState<string | null>(null);
  const [day, setDay] = useState(1);
  const [slot, setSlot] = useState(SLOTS[2]);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [s, r, q, a] = await Promise.all([
      supabase.rpc('get_my_summary'),
      supabase.from('showrooms').select('*').eq('active', true).order('city'),
      supabase.from('redemptions').select('*, showrooms(name)').in('status', ['awaiting_customer', 'code_issued', 'confirmed', 'invoiced'])
        .order('created_at', { ascending: false }).limit(10),
      supabase.from('appointments').select('*, showrooms(name)').in('status', ['requested', 'confirmed']).order('preferred_at'),
    ]);
    setSum(s.data); setRooms(r.data ?? []); setReqs(q.data ?? []); setAppts(a.data ?? []);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  // While a request is open, refresh so the customer sees the counter confirm it.
  useEffect(() => {
    if (!reqs.some((r) => ['awaiting_customer', 'code_issued'].includes(r.status))) return;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [reqs, load]);

  const approve = async (id: string) => {
    setErr(null); setBusy(id);
    const { data, error } = await supabase.rpc('customer_approve_redemption', { p_redemption_id: id });
    setBusy(null);
    if (error) return setErr(errMsg(error));
    setCodes((c) => ({ ...c, [id]: data }));
    load();
  };
  const decline = async (id: string) => {
    setBusy(id);
    const { error } = await supabase.rpc('customer_decline_redemption', { p_redemption_id: id });
    setBusy(null);
    if (error) setErr(errMsg(error)); else load();
  };
  const book = async () => {
    setErr(null); setMsg(null);
    if (!room) return setErr('Choose a showroom');
    const when = new Date(); when.setDate(when.getDate() + day);
    const [h, m] = slot.split(':').map(Number); when.setHours(h, m, 0, 0);
    const { data: u } = await supabase.auth.getUser();
    setBusy('book');
    const { error } = await supabase.from('appointments').insert({ customer_id: u.user!.id, showroom_id: room, preferred_at: when.toISOString() });
    setBusy(null);
    if (error) return setErr(errMsg(error));
    setMsg('Visit requested. The showroom will call to confirm.'); load();
  };

  const open = reqs.filter((r) => ['awaiting_customer', 'code_issued'].includes(r.status));
  const done = reqs.filter((r) => ['confirmed', 'invoiced'].includes(r.status));
  const days = [1, 2, 3, 4, 5, 6, 7].map((n) => { const x = new Date(); x.setDate(x.getDate() + n); return { n, label: x.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' }) }; });

  return (
    <View style={{ flex: 1 }}>
      {TEST_MODE && <TestBanner />}
      <ScrollView contentContainerStyle={{ padding: 16 }} refreshControl={<RefreshControl refreshing={false} onRefresh={load} />}>
        <Card>
          <Row label="Gold you can use now" value={grams(sum?.redeemable_grams)} bold />
          <Row label="Showroom rate" value={`${rupees(sum?.redemption_rate_per_g)}/g`} />
          <Row label="Worth towards jewellery" value={rupees(Number(sum?.redeemable_grams ?? 0) * Number(sum?.redemption_rate_per_g ?? 0))} />
        </Card>

        {open.map((r) => (
          <Card key={r.id} style={{ borderColor: C.gold, backgroundColor: C.goldSoft }}>
            <H>Approve at {r.showrooms?.name}</H>
            <Muted>{r.item_description} · {r.redemption_no}</Muted>
            <View style={{ height: 8 }} />
            <Row label="Jewellery gold value" value={rupees(r.jewellery_gold_value_inr)} />
            <Row label="Making charges" value={rupees(r.making_charges_inr)} />
            <Row label="Stone charges" value={rupees(r.stone_charges_inr)} />
            <Row label="Taxes" value={rupees(r.jewellery_tax_inr)} />
            <Row label="Jewellery total" value={rupees(r.jewellery_total_inr)} bold />
            <Row label={`Your gold used (${grams(r.grams)} × ${rupees(r.redemption_rate_per_g)})`} value={`− ${rupees(r.credit_inr)}`} />
            <Row label="You pay at the counter" value={rupees(r.amount_payable_inr)} bold />
            <Row label="Gold left after this" value={grams(Number(sum?.grams ?? 0) - Number(r.grams))} />
            {codes[r.id] ? (
              <View style={{ alignItems: 'center', marginTop: 12 }}>
                <Muted>Tell this code to the MDJ staff member</Muted>
                <Text style={{ fontSize: 40, letterSpacing: 8, fontWeight: '800', color: C.maroon, marginVertical: 6 }}>{codes[r.id].code}</Text>
                <Muted>Valid until {dt(codes[r.id].expires_at)}. Never share it on a phone call.</Muted>
              </View>
            ) : r.status === 'code_issued' ? (
              <Muted style={{ marginTop: 10 }}>You approved this already. Tap below if you need a new code.</Muted>
            ) : null}
            <Btn title={codes[r.id] || r.status === 'code_issued' ? 'Get a new code' : 'Approve and get code'} onPress={() => approve(r.id)} busy={busy === r.id} />
            <Btn title="Decline" kind="ghost" onPress={() => decline(r.id)} />
          </Card>
        ))}

        <Card>
          <H>Book a showroom visit</H>
          <Muted>Choose a showroom, pick your jewellery there, and staff will apply your gold to the bill.</Muted>
          <View style={{ marginTop: 10 }}>
            {rooms.map((s) => (
              <Pressable key={s.id} disabled={!s.redemption_enabled} onPress={() => setRoom(s.id)}
                style={{ padding: 12, borderRadius: 12, borderWidth: 1, borderColor: room === s.id ? C.maroon : C.line, marginBottom: 8, opacity: s.redemption_enabled ? 1 : 0.5 }}>
                <Text style={{ fontWeight: '700', color: C.ink }}>{s.name}</Text>
                <Muted>{s.city}{s.redemption_enabled ? '' : ' · redemption coming soon'}</Muted>
              </Pressable>
            ))}
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 6 }}>
            {days.map((x) => (
              <Pressable key={x.n} onPress={() => setDay(x.n)} style={{ paddingHorizontal: 12, paddingVertical: 8, marginRight: 8, borderRadius: 10, backgroundColor: day === x.n ? C.maroon : C.cream }}>
                <Text style={{ color: day === x.n ? C.white : C.ink }}>{x.label}</Text>
              </Pressable>
            ))}
          </ScrollView>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {SLOTS.map((t) => (
              <Pressable key={t} onPress={() => setSlot(t)} style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: slot === t ? C.maroon : C.line }}>
                <Text>{t}</Text>
              </Pressable>
            ))}
          </View>
          <Btn title="Request visit" onPress={book} busy={busy === 'book'} />
          <ErrorText text={err} />
          {msg && <Text style={{ color: C.ok, marginTop: 8 }}>{msg}</Text>}
        </Card>

        {appts.length > 0 && (
          <Card>
            <H>Your visits</H>
            {appts.map((a) => <Row key={a.id} label={`${a.showrooms?.name}`} value={`${dt(a.preferred_at)} · ${a.status}`} />)}
          </Card>
        )}

        {done.length > 0 && (
          <Card>
            <H>Recent redemptions</H>
            {done.map((r) => (
              <View key={r.id} style={{ paddingVertical: 6, borderBottomWidth: 1, borderColor: C.line }}>
                <Row label={`${r.item_description} · ${r.showrooms?.name}`} value={`− ${grams(r.grams)}`} />
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Muted>{dt(r.confirmed_at)}{r.pos_invoice_no ? ` · Bill ${r.pos_invoice_no}` : ''}</Muted>
                  <Pill text={r.status} tone="ok" />
                </View>
              </View>
            ))}
            <Muted style={{ marginTop: 8 }}>Returning jewellery? The showroom will reverse the redemption and your gold comes back.</Muted>
          </Card>
        )}
      </ScrollView>
    </View>
  );
}
