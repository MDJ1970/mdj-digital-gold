import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { supabase, errMsg } from '../../lib/supabase';
import { C } from '../../lib/theme';
import { d } from '../../lib/format';
import { Btn, Card, ErrorText, Field, H, Muted, Pill, Row } from '../../lib/ui';

const TERMS_VERSION = 'A1-draft-0.1';

export default function Profile() {
  const [me, setMe] = useState<any>(null);
  const [kyc, setKyc] = useState<any>(null);
  const [nominee, setNominee] = useState<any>(null);
  const [bank, setBank] = useState<any>(null);
  const [complaints, setComplaints] = useState<any[]>([]);
  const [rooms, setRooms] = useState<any[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [f, setF] = useState<any>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [c, k, n, b, cm, r] = await Promise.all([
      supabase.from('customers').select('*').maybeSingle(),
      supabase.from('customer_kyc').select('*').maybeSingle(),
      supabase.from('customer_nominees').select('*').limit(1).maybeSingle(),
      supabase.from('customer_bank_accounts').select('*').eq('is_primary', true).limit(1).maybeSingle(),
      supabase.from('complaints').select('*').order('created_at', { ascending: false }).limit(5),
      supabase.from('showrooms').select('id,name').eq('active', true),
    ]);
    setMe(c.data); setKyc(k.data); setNominee(n.data); setBank(b.data); setComplaints(cm.data ?? []); setRooms(r.data ?? []);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const set = (k: string) => (v: any) => setF((x: any) => ({ ...x, [k]: v }));
  const start = (section: string, init: any) => { setOpen(section); setF(init); setErr(null); setOk(null); };
  const run = async (fn: () => PromiseLike<any>, okText: string) => {
    setErr(null); setBusy(true);
    try {
      const res = await fn();
      if (res?.error) throw res.error;
      setOk(okText); setOpen(null); await load();
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };

  const saveDetails = () => run(() => supabase.from('customers').update({
    full_name: f.full_name, email: f.email || null, date_of_birth: f.date_of_birth || null,
    address_line1: f.address_line1, city: f.city, state: f.state, pincode: f.pincode || null,
    preferred_showroom_id: f.preferred_showroom_id || null, marketing_consent: !!f.marketing_consent, updated_at: new Date().toISOString(),
  }).eq('id', me.id), 'Details saved');
  const saveKyc = () => run(() => supabase.rpc('submit_kyc', { p_pan: f.pan, p_name_on_pan: f.name_on_pan, p_aadhaar_last4: f.aadhaar_last4 ?? '' }), 'KYC submitted for review');
  const saveNominee = () => run(async () => {
    const row = { customer_id: me.id, full_name: f.full_name, relationship: f.relationship, date_of_birth: f.date_of_birth || null, phone: f.phone || null, share_pct: 100 };
    return nominee ? supabase.from('customer_nominees').update(row).eq('id', nominee.id) : supabase.from('customer_nominees').insert(row);
  }, 'Nominee saved');
  const saveBank = () => run(async () => {
    const row = { account_holder: f.account_holder, account_number: (f.account_number ?? '').replace(/\D/g, ''), ifsc: (f.ifsc ?? '').toUpperCase(), bank_name: f.bank_name || null };
    return bank ? supabase.from('customer_bank_accounts').update(row).eq('id', bank.id)
      : supabase.from('customer_bank_accounts').insert({ ...row, customer_id: me.id, is_primary: true });
  }, 'Bank account saved');
  const raise = () => run(() => supabase.from('complaints').insert({ customer_id: me.id, category: f.category ?? 'other', message: f.message }), 'Ticket raised. MDJ will respond within 2 working days.');

  if (!me) return null;
  const kycTone = kyc?.status === 'verified' ? 'ok' : kyc?.status === 'rejected' ? 'bad' : 'warn';

  return (
    <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
      {ok && <Text style={{ color: C.ok, marginBottom: 10, fontWeight: '600' }}>{ok}</Text>}

      {!me.terms_accepted_at && (
        <Card style={{ borderColor: C.warn }}>
          <H>MDJ Gold Purchase Plan terms (draft)</H>
          <Muted>
            1. Each payment is an advance towards buying jewellery from MDJ, recorded in grams of 24K 999 gold at the rate shown when you pay.{'\n'}
            2. Each purchase can be used within 365 days at participating MDJ showrooms. Making charges, stone charges and taxes on jewellery are billed separately.{'\n'}
            3. Cash withdrawal is not offered unless MDJ announces it in writing.{'\n'}
            4. Gold prices go up and down. This product is not regulated by SEBI or RBI.{'\n'}
            5. Complaints: raise a ticket in this app. MDJ responds within 2 working days.{'\n\n'}
            DRAFT wording pending MDJ legal review. Test environment only.
          </Muted>
          <Btn title="I accept" onPress={() => run(() => supabase.rpc('accept_terms', { p_version: TERMS_VERSION }), 'Terms accepted')} busy={busy} />
        </Card>
      )}

      <Card>
        <H>{me.full_name || 'Your details'}</H>
        <Row label="Customer no." value={me.customer_no} />
        <Row label="Mobile" value={me.phone ? `+${me.phone}` : '-'} />
        <Row label="Email" value={me.email || '-'} />
        <Row label="City" value={me.city || '-'} />
        {open === 'details' ? (
          <>
            <Field label="Full name (as on PAN)" value={f.full_name} onChangeText={set('full_name')} />
            <Field label="Email" value={f.email} onChangeText={set('email')} autoCapitalize="none" keyboardType="email-address" />
            <Field label="Date of birth (YYYY-MM-DD)" value={f.date_of_birth} onChangeText={set('date_of_birth')} />
            <Field label="Address" value={f.address_line1} onChangeText={set('address_line1')} />
            <Field label="City" value={f.city} onChangeText={set('city')} />
            <Field label="State" value={f.state} onChangeText={set('state')} />
            <Field label="PIN code" value={f.pincode} onChangeText={set('pincode')} keyboardType="number-pad" maxLength={6} />
            <Muted>Preferred showroom</Muted>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginVertical: 6 }}>
              {rooms.map((r) => (
                <Pressable key={r.id} onPress={() => set('preferred_showroom_id')(r.id)} style={{ padding: 8, borderRadius: 8, borderWidth: 1, borderColor: f.preferred_showroom_id === r.id ? C.maroon : C.line }}>
                  <Text style={{ fontSize: 12 }}>{r.name}</Text>
                </Pressable>
              ))}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: 6 }}>
              <Muted>Send me offers on WhatsApp/SMS</Muted>
              <Switch value={!!f.marketing_consent} onValueChange={set('marketing_consent')} />
            </View>
            <Btn title="Save" onPress={saveDetails} busy={busy} />
            <Btn title="Cancel" kind="ghost" onPress={() => setOpen(null)} />
          </>
        ) : <Btn title="Edit details" kind="ghost" onPress={() => start('details', me)} />}
      </Card>

      <Card>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><H>KYC</H><Pill text={kyc?.status?.replace('_', ' ') ?? '-'} tone={kycTone} /></View>
        {kyc?.pan_number && <Row label="PAN" value={`${kyc.pan_number.slice(0, 2)}XXXXX${kyc.pan_number.slice(-3)}`} />}
        {kyc?.status === 'rejected' && <ErrorText text={kyc.rejection_reason} />}
        {kyc?.status !== 'verified' && kyc?.status !== 'submitted' && (open === 'kyc' ? (
          <>
            <Field label="PAN" autoCapitalize="characters" maxLength={10} value={f.pan} onChangeText={set('pan')} />
            <Field label="Name on PAN" value={f.name_on_pan} onChangeText={set('name_on_pan')} />
            <Field label="Aadhaar last 4 digits (optional)" keyboardType="number-pad" maxLength={4} value={f.aadhaar_last4} onChangeText={set('aadhaar_last4')} />
            <Muted>MDJ checks your PAN before you can buy. We never ask for your full Aadhaar number.</Muted>
            <Btn title="Submit KYC" onPress={saveKyc} busy={busy} />
          </>
        ) : <Btn title="Complete KYC" onPress={() => start('kyc', { name_on_pan: me.full_name })} />)}
        {kyc?.status === 'submitted' && <Muted>Submitted {d(kyc.submitted_at)}. MDJ will verify it shortly.</Muted>}
      </Card>

      <Card>
        <H>Nominee</H>
        {nominee ? <><Row label="Name" value={nominee.full_name} /><Row label="Relationship" value={nominee.relationship} /></> : <Muted>No nominee added.</Muted>}
        {open === 'nominee' ? (
          <>
            <Field label="Nominee name" value={f.full_name} onChangeText={set('full_name')} />
            <Field label="Relationship" value={f.relationship} onChangeText={set('relationship')} />
            <Field label="Date of birth (YYYY-MM-DD)" value={f.date_of_birth} onChangeText={set('date_of_birth')} />
            <Field label="Mobile" keyboardType="phone-pad" value={f.phone} onChangeText={set('phone')} />
            <Btn title="Save nominee" onPress={saveNominee} busy={busy} />
          </>
        ) : <Btn title={nominee ? 'Edit nominee' : 'Add nominee'} kind="ghost" onPress={() => start('nominee', nominee ?? {})} />}
      </Card>

      <Card>
        <H>Bank account (for refunds)</H>
        {bank ? <><Row label="Holder" value={bank.account_holder} /><Row label="Account" value={`XXXX${bank.account_number.slice(-4)}`} /><Row label="IFSC" value={bank.ifsc} /></> : <Muted>No bank account added.</Muted>}
        {open === 'bank' ? (
          <>
            <Field label="Account holder" value={f.account_holder} onChangeText={set('account_holder')} />
            <Field label="Account number" keyboardType="number-pad" value={f.account_number} onChangeText={set('account_number')} />
            <Field label="IFSC" autoCapitalize="characters" maxLength={11} value={f.ifsc} onChangeText={set('ifsc')} />
            <Field label="Bank name" value={f.bank_name} onChangeText={set('bank_name')} />
            <Btn title="Save bank account" onPress={saveBank} busy={busy} />
          </>
        ) : <Btn title={bank ? 'Edit bank account' : 'Add bank account'} kind="ghost" onPress={() => start('bank', bank ? { ...bank, account_number: '' } : { account_holder: me.full_name })} />}
      </Card>

      <Card>
        <H>Help and complaints</H>
        {complaints.map((c) => <Row key={c.id} label={`${c.ticket_no} · ${c.category}`} value={c.status} />)}
        {open === 'complaint' ? (
          <>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
              {['payment', 'balance', 'redemption', 'kyc', 'other'].map((k) => (
                <Pressable key={k} onPress={() => set('category')(k)} style={{ padding: 8, borderRadius: 8, borderWidth: 1, borderColor: f.category === k ? C.maroon : C.line }}><Text>{k}</Text></Pressable>
              ))}
            </View>
            <Field label="Describe the issue" multiline value={f.message} onChangeText={set('message')} />
            <Btn title="Raise ticket" onPress={raise} busy={busy} />
          </>
        ) : <Btn title="Raise a ticket" kind="ghost" onPress={() => start('complaint', { category: 'other' })} />}
        <Muted style={{ marginTop: 8 }}>If MDJ does not resolve it within 15 days, write to the MDJ grievance officer [contact pending].</Muted>
      </Card>

      <ErrorText text={err} />
      <Btn title="Sign out" kind="danger" onPress={() => supabase.auth.signOut()} />
      <View style={{ height: 30 }} />
    </ScrollView>
  );
}
