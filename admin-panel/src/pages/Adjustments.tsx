import { useEffect, useState } from 'react';
import { supabase, grams, dt, errMsg, type Staff } from '../lib';

export default function Adjustments({ staff }: { staff: Staff }) {
  const [rows, setRows] = useState<any[]>([]);
  const [phone, setPhone] = useState(''); const [g, setG] = useState(''); const [reason, setReason] = useState('');
  const [err, setErr] = useState(''); const [msg, setMsg] = useState('');
  const load = () => supabase.from('adjustment_requests').select('*, customers(full_name, phone)').order('created_at', { ascending: false }).limit(50).then(({ data }) => setRows(data ?? []));
  useEffect(() => { load(); }, []);
  const request = async () => {
    setErr(''); setMsg('');
    const { data: c, error: e1 } = await supabase.rpc('staff_find_customer', { p_phone: phone });
    if (e1 || !c) return setErr(e1 ? errMsg(e1) : 'Customer not found');
    const { error } = await supabase.rpc('request_adjustment', { p_customer_id: c.id, p_grams: Number(g), p_reason: reason });
    if (error) return setErr(errMsg(error));
    setMsg('Requested. A second finance/admin user must approve it.'); setPhone(''); setG(''); setReason(''); load();
  };
  const decide = async (id: string, ok: boolean) => {
    const { error } = await supabase.rpc('decide_adjustment', { p_id: id, p_approve: ok });
    if (error) setErr(errMsg(error)); else load();
  };
  return (
    <>
      <h2>Balance adjustments</h2>
      <div className="card">
        <p className="muted">Use only to correct a proven error. Positive grams credit the customer, negative grams debit. Every adjustment needs a second person to approve.</p>
        <div className="row">
          <div><label>Customer mobile</label><input value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
          <div><label>Grams (+/-)</label><input type="number" step="0.0001" value={g} onChange={(e) => setG(e.target.value)} /></div>
          <div style={{ flex: 2 }}><label>Reason and evidence reference</label><input value={reason} onChange={(e) => setReason(e.target.value)} /></div>
        </div>
        <button className="p" disabled={!phone || !g || !reason} onClick={request}>Request adjustment</button>
        {err && <div className="err">{err}</div>}{msg && <div className="msg">{msg}</div>}
      </div>
      <div className="card"><table><thead><tr><th>When</th><th>Customer</th><th>Grams</th><th>Reason</th><th>Status</th><th></th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.id}><td>{dt(r.created_at)}</td><td>{r.customers?.full_name}<div className="muted">{r.customers?.phone}</div></td><td>{grams(r.grams)}</td><td>{r.reason}</td><td>{r.status}</td>
            <td>{r.status === 'pending' && (r.requested_by === staff.user_id ? <span className="muted">Waiting for another approver</span> :
              <><button className="p" onClick={() => decide(r.id, true)}>Approve</button><button className="g" onClick={() => decide(r.id, false)}>Reject</button></>)}</td></tr>))}</tbody></table></div>
    </>
  );
}
