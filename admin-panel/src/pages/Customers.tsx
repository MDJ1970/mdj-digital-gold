import { useState } from 'react';
import { supabase, grams, rupees, dt, errMsg } from '../lib';

export default function Customers() {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<any[]>([]);
  const [sel, setSel] = useState<any>(null);
  const [detail, setDetail] = useState<any>({});
  const [err, setErr] = useState('');
  const search = async () => {
    setErr(''); setSel(null);
    const term = q.trim().replace(/[%,()]/g, '');
    let query = supabase.from('customers').select('*, customer_balances(grams, reserved_grams), customer_kyc(status)').order('created_at', { ascending: false }).limit(50);
    if (term) query = query.or(`phone.ilike.%${term}%,full_name.ilike.%${term}%,customer_no.ilike.%${term}%`);
    const { data, error } = await query;
    if (error) setErr(errMsg(error)); else setRows(data ?? []);
  };
  const open = async (c: any) => {
    setSel(c);
    const [l, lots, o] = await Promise.all([
      supabase.from('gold_ledger').select('*').eq('customer_id', c.id).order('created_at', { ascending: false }).limit(50),
      supabase.from('gold_lots').select('*').eq('customer_id', c.id).gt('grams_remaining', 0).order('use_by'),
      supabase.from('orders').select('*').eq('customer_id', c.id).order('created_at', { ascending: false }).limit(20),
    ]);
    setDetail({ ledger: l.data ?? [], lots: lots.data ?? [], orders: o.data ?? [] });
  };
  const one = (x: any) => (Array.isArray(x) ? x[0] : x);
  return (
    <>
      <h2>Customers</h2>
      <div className="row" style={{ maxWidth: 520 }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Mobile, name or customer no." onKeyDown={(e) => e.key === 'Enter' && search()} />
        <button className="p" style={{ flex: 0, marginTop: 0 }} onClick={search}>Search</button>
      </div>
      {err && <div className="err">{err}</div>}
      {!sel && <div className="card"><table><thead><tr><th>Customer</th><th>Mobile</th><th>City</th><th>KYC</th><th>Balance</th><th>Joined</th></tr></thead>
        <tbody>{rows.map((c) => (
          <tr key={c.id} style={{ cursor: 'pointer' }} onClick={() => open(c)}><td>{c.full_name ?? '-'}<div className="muted">{c.customer_no}</div></td><td>{c.phone}</td><td>{c.city}</td>
            <td>{one(c.customer_kyc)?.status}</td><td>{grams(one(c.customer_balances)?.grams)}</td><td>{dt(c.created_at)}</td></tr>))}</tbody></table></div>}
      {sel && (
        <>
          <button className="g" onClick={() => setSel(null)}>← Back</button>
          <div className="card"><h3>{sel.full_name} · {sel.customer_no}</h3>
            <div className="kv"><span>Mobile</span><b>{sel.phone}</b></div>
            <div className="kv"><span>Balance / on hold</span><b>{grams(one(sel.customer_balances)?.grams)} / {grams(one(sel.customer_balances)?.reserved_grams)}</b></div>
            <div className="kv"><span>Terms accepted</span><b>{sel.terms_accepted_at ? `${dt(sel.terms_accepted_at)} (${sel.terms_version})` : 'No'}</b></div>
          </div>
          <div className="card"><h3>Lots (use-by)</h3><table><tbody>{(detail.lots ?? []).map((l: any) => <tr key={l.id}><td>{dt(l.created_at)}</td><td>{grams(l.grams_remaining)} of {grams(l.grams_original)}</td><td>use by {l.use_by ?? '-'}</td></tr>)}</tbody></table></div>
          <div className="card"><h3>Ledger</h3><table><thead><tr><th>When</th><th>Type</th><th>Grams</th><th>Balance</th><th>Note</th></tr></thead>
            <tbody>{(detail.ledger ?? []).map((e: any) => <tr key={e.id}><td>{dt(e.created_at)}</td><td>{e.entry_type}</td><td>{grams(e.grams)}</td><td>{grams(e.balance_after)}</td><td>{e.note}</td></tr>)}</tbody></table></div>
          <div className="card"><h3>Orders</h3><table><tbody>{(detail.orders ?? []).map((o: any) => <tr key={o.id}><td>{o.order_no}</td><td>{dt(o.created_at)}</td><td>{rupees(o.total_inr)}</td><td>{grams(o.grams)}</td><td>{o.status}</td></tr>)}</tbody></table></div>
        </>
      )}
    </>
  );
}
