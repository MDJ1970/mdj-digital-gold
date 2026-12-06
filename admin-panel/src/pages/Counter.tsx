import { useEffect, useState } from 'react';
import { supabase, grams, rupees, dt, errMsg, can, type Staff } from '../lib';

export default function Counter({ staff }: { staff: Staff }) {
  const [rooms, setRooms] = useState<any[]>([]);
  const [room, setRoom] = useState(staff.showroom_id ?? '');
  const [rate, setRate] = useState<any>(null);
  const [phone, setPhone] = useState('');
  const [cust, setCust] = useState<any>(null);
  const [f, setF] = useState({ grams: '', item: '', gold: '', making: '', stones: '', tax: '' });
  const [active, setActive] = useState<any>(null);
  const [code, setCode] = useState('');
  const [pos, setPos] = useState('');
  const [list, setList] = useState<any[]>([]);
  const [err, setErr] = useState(''); const [msg, setMsg] = useState('');

  const loadList = () => supabase.from('redemptions').select('*, customers(full_name, customer_no), showrooms(code)')
    .order('created_at', { ascending: false }).limit(25).then(({ data }) => setList(data ?? []));
  useEffect(() => {
    supabase.from('showrooms').select('*').eq('active', true).then(({ data }) => setRooms(data ?? []));
    supabase.rpc('current_rate').then(({ data }) => setRate(data));
    loadList();
  }, []);
  // Watch the open redemption so the counter sees when the customer approves.
  useEffect(() => {
    if (!active || !['awaiting_customer', 'code_issued'].includes(active.status)) return;
    const t = setInterval(async () => {
      const { data } = await supabase.from('redemptions').select('*').eq('id', active.id).maybeSingle();
      if (data) setActive(data);
    }, 3000);
    return () => clearInterval(t);
  }, [active?.id, active?.status]);

  const find = async () => {
    setErr(''); setMsg(''); setCust(null); setActive(null);
    const { data, error } = await supabase.rpc('staff_find_customer', { p_phone: phone });
    if (error) return setErr(errMsg(error));
    if (!data) return setErr('No MDJ Gold customer with this mobile number');
    setCust(data);
  };
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const total = ['gold', 'making', 'stones', 'tax'].reduce((a, k) => a + Number((f as any)[k] || 0), 0);
  const credit = Math.round(Number(f.grams || 0) * Number(rate?.redemption_rate_per_g ?? 0) * 100) / 100;

  const create = async () => {
    setErr(''); setMsg('');
    const { data, error } = await supabase.rpc('staff_create_redemption', {
      p_customer_id: cust.id, p_showroom_id: room, p_grams: Number(f.grams), p_item_description: f.item,
      p_jewellery_gold_value: Number(f.gold || 0), p_making: Number(f.making || 0), p_stones: Number(f.stones || 0), p_tax: Number(f.tax || 0),
    });
    if (error) return setErr(errMsg(error));
    setActive(data); setCode(''); loadList();
  };
  const confirmCode = async () => {
    setErr('');
    const { data, error } = await supabase.rpc('staff_confirm_redemption', { p_redemption_id: active.id, p_code: code.trim() });
    if (error) return setErr(errMsg(error));
    if (!data.ok) return setErr(data.error + (data.attempts_left !== undefined ? ` (${data.attempts_left} tries left)` : ''));
    setMsg(`Redeemed. Collect ${rupees(data.amount_payable_inr)} from the customer, then enter the POS bill number.`);
    const { data: r } = await supabase.from('redemptions').select('*').eq('id', active.id).maybeSingle();
    setActive(r); loadList(); find();
  };
  const link = async (id: string, no: string) => {
    setErr('');
    const { error } = await supabase.rpc('staff_link_pos_invoice', { p_redemption_id: id, p_pos_invoice_no: no });
    if (error) return setErr(errMsg(error));
    setMsg('POS bill linked. Done.'); setActive(null); setCust(null); setPhone(''); setF({ grams: '', item: '', gold: '', making: '', stones: '', tax: '' }); loadList();
  };
  const cancel = async (id: string) => {
    const reason = prompt('Reason for cancelling'); if (!reason) return;
    const { error } = await supabase.rpc('staff_cancel_redemption', { p_redemption_id: id, p_reason: reason });
    if (error) setErr(errMsg(error)); else { setActive(null); loadList(); }
  };
  const reverse = async (id: string) => {
    const reason = prompt('Jewellery returned? Reason for reversal (gold goes back to the customer):'); if (!reason) return;
    const { error } = await supabase.rpc('reverse_redemption', { p_redemption_id: id, p_reason: reason });
    if (error) setErr(errMsg(error)); else loadList();
  };

  return (
    <>
      <h2>Showroom counter</h2>
      <div className="card">
        <div className="row">
          <div><label>Showroom</label>
            <select value={room} disabled={!!staff.showroom_id} onChange={(e) => setRoom(e.target.value)}>
              <option value="">Select</option>{rooms.map((r) => <option key={r.id} value={r.id} disabled={!r.redemption_enabled}>{r.name}{r.redemption_enabled ? '' : ' (not enabled)'}</option>)}
            </select></div>
          <div><label>Customer mobile</label><input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="10-digit mobile" onKeyDown={(e) => e.key === 'Enter' && find()} /></div>
          <div style={{ flex: 0 }}><label>&nbsp;</label><button className="p" style={{ marginTop: 0 }} onClick={find}>Find</button></div>
        </div>
        <p className="muted">Today's redemption rate: <b>{rupees(rate?.redemption_rate_per_g)}/g</b> · set {dt(rate?.effective_from)}</p>
      </div>

      {cust && !active && (
        <div className="card">
          <h3>{cust.full_name ?? 'Customer'} · {cust.customer_no} · {cust.phone_masked}</h3>
          <div className="kv"><span>KYC</span><b className={cust.kyc_status === 'verified' ? 'ok' : 'warn'}>{cust.kyc_status}</b></div>
          <div className="kv"><span>Balance</span><b>{grams(cust.grams)}</b></div>
          <div className="kv"><span>Usable now (not on hold, within use-by)</span><b>{grams(cust.redeemable_grams)}</b></div>
          <div className="row">
            <div><label>Item description</label><input value={f.item} onChange={set('item')} placeholder="22K ring, 4.2 g, SKU ..." /></div>
          </div>
          <div className="row">
            <div><label>Jewellery gold value ₹</label><input type="number" value={f.gold} onChange={set('gold')} /></div>
            <div><label>Making ₹</label><input type="number" value={f.making} onChange={set('making')} /></div>
            <div><label>Stones ₹</label><input type="number" value={f.stones} onChange={set('stones')} /></div>
            <div><label>Taxes ₹</label><input type="number" value={f.tax} onChange={set('tax')} /></div>
          </div>
          <div className="row">
            <div><label>Grams to use</label><input type="number" step="0.0001" value={f.grams} onChange={set('grams')} /></div>
            <div style={{ flex: 0 }}><label>&nbsp;</label><button className="g" style={{ marginTop: 0, whiteSpace: 'nowrap' }}
              onClick={() => { const max = Math.min(Number(cust.redeemable_grams), total / Number(rate.redemption_rate_per_g)); setF({ ...f, grams: (Math.floor(max * 10000) / 10000).toString() }); }}>Use max</button></div>
          </div>
          <div className="kv"><span>Jewellery total</span><b>{rupees(total)}</b></div>
          <div className="kv"><span>Gold credit</span><b>− {rupees(credit)}</b></div>
          <div className="kv"><span>Customer pays</span><b>{rupees(Math.max(0, total - credit))}</b></div>
          <button className="p" disabled={!room || !f.grams || !f.item || credit > total} onClick={create}>Send to customer's app for approval</button>
        </div>
      )}

      {active && (
        <div className="card" style={{ borderColor: 'var(--gold)' }}>
          <h3>{active.redemption_no} · <span className="pill warn">{active.status.replace('_', ' ')}</span></h3>
          <div className="kv"><span>Grams</span><b>{grams(active.grams)}</b></div>
          <div className="kv"><span>Credit</span><b>{rupees(active.credit_inr)}</b></div>
          <div className="kv"><span>Customer pays</span><b>{rupees(active.amount_payable_inr)}</b></div>
          {active.status === 'awaiting_customer' && <p className="muted">Ask the customer to open MDJ Gold → Redeem, check the bill and tap "Approve and get code".</p>}
          {active.status === 'code_issued' && (
            <div className="row"><div><label>6-digit code from the customer's app</label><input value={code} maxLength={6} onChange={(e) => setCode(e.target.value)} /></div>
              <div style={{ flex: 0 }}><label>&nbsp;</label><button className="p" style={{ marginTop: 0 }} onClick={confirmCode}>Confirm</button></div></div>
          )}
          {active.status === 'confirmed' && (
            <div className="row"><div><label>POS / ERP bill number</label><input value={pos} onChange={(e) => setPos(e.target.value)} /></div>
              <div style={{ flex: 0 }}><label>&nbsp;</label><button className="p" style={{ marginTop: 0 }} disabled={!pos} onClick={() => link(active.id, pos)}>Link bill</button></div></div>
          )}
          {['awaiting_customer', 'code_issued'].includes(active.status) && <button className="g" onClick={() => cancel(active.id)}>Cancel</button>}
        </div>
      )}
      {err && <div className="err">{err}</div>}{msg && <div className="msg">{msg}</div>}

      <div className="card">
        <h3>Recent redemptions</h3>
        <table><thead><tr><th>No.</th><th>Customer</th><th>Store</th><th>Grams</th><th>Credit</th><th>Status</th><th>POS bill</th><th></th></tr></thead>
          <tbody>{list.map((r) => (
            <tr key={r.id}><td>{r.redemption_no}<div className="muted">{dt(r.created_at)}</div></td><td>{r.customers?.full_name}</td><td>{r.showrooms?.code}</td>
              <td>{grams(r.grams)}</td><td>{rupees(r.credit_inr)}</td><td>{r.status}</td><td>{r.pos_invoice_no}</td>
              <td>{r.status === 'confirmed' && <button className="g" onClick={() => { const n = prompt('POS bill number'); if (n) link(r.id, n); }}>Link bill</button>}
                {['awaiting_customer', 'code_issued'].includes(r.status) && <button className="g" onClick={() => cancel(r.id)}>Cancel</button>}
                {['confirmed', 'invoiced'].includes(r.status) && can(staff, 'admin', 'finance') && <button className="g" onClick={() => reverse(r.id)}>Reverse</button>}</td></tr>))}</tbody></table>
      </div>
    </>
  );
}
