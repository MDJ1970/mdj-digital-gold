import { useEffect, useState } from 'react';
import { supabase, dt, errMsg } from '../lib';

export default function Kyc() {
  const [rows, setRows] = useState<any[]>([]);
  const [filter, setFilter] = useState('submitted');
  const [err, setErr] = useState('');
  const load = () => supabase.from('customer_kyc').select('*, customers(customer_no, full_name, phone, date_of_birth, city)').eq('status', filter)
    .order('submitted_at', { ascending: true }).then(({ data, error }) => { setRows(data ?? []); if (error) setErr(errMsg(error)); });
  useEffect(() => { load(); }, [filter]);
  const decide = async (id: string, approve: boolean) => {
    const reason = approve ? null : prompt('Reason shown to the customer (e.g. "Name does not match PAN")');
    if (!approve && !reason) return;
    const { error } = await supabase.rpc('review_kyc', { p_customer_id: id, p_approve: approve, p_reason: reason });
    if (error) setErr(errMsg(error)); else load();
  };
  return (
    <>
      <h2>KYC queue</h2>
      <div className="row" style={{ maxWidth: 260 }}>
        <select value={filter} onChange={(e) => setFilter(e.target.value)}>
          {['submitted', 'verified', 'rejected', 'not_started'].map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>
      {err && <div className="err">{err}</div>}
      <div className="card">
        <p className="muted">Check the PAN on the Income Tax e-filing "Verify PAN" service (or your KYC vendor) and that the name matches the profile before approving.</p>
        <table><thead><tr><th>Customer</th><th>Mobile</th><th>PAN</th><th>Name on PAN</th><th>Aadhaar</th><th>Submitted</th><th></th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.customer_id}>
              <td>{r.customers?.full_name}<div className="muted">{r.customers?.customer_no} · {r.customers?.city}</div></td>
              <td>{r.customers?.phone}</td><td><b>{r.pan_number}</b></td><td>{r.name_on_pan}</td><td>{r.aadhaar_last4 ? `XXXX${r.aadhaar_last4}` : '-'}</td>
              <td>{dt(r.submitted_at)}</td>
              <td>{r.status === 'submitted' && <><button className="p" onClick={() => decide(r.customer_id, true)}>Verify</button><button className="g" onClick={() => decide(r.customer_id, false)}>Reject</button></>}
                {r.status === 'rejected' && <span className="bad">{r.rejection_reason}</span>}</td>
            </tr>))}
            {!rows.length && <tr><td colSpan={7} className="muted">Nothing here.</td></tr>}
          </tbody></table>
      </div>
    </>
  );
}
