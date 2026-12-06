import { useEffect, useState } from 'react';
import { supabase, grams, rupees, dt } from '../lib';

export default function Orders() {
  const [status, setStatus] = useState('');
  const [rows, setRows] = useState<any[]>([]);
  const [events, setEvents] = useState<any[]>([]);
  useEffect(() => {
    let q = supabase.from('orders').select('*, customers(full_name, phone)').order('created_at', { ascending: false }).limit(100);
    if (status) q = q.eq('status', status);
    q.then(({ data }) => setRows(data ?? []));
    supabase.from('payment_events').select('id, event_type, gateway_order_id, gateway_payment_id, signature_valid, processed, process_result, received_at')
      .order('received_at', { ascending: false }).limit(30).then(({ data }) => setEvents(data ?? []));
  }, [status]);
  return (
    <>
      <h2>Orders & payments</h2>
      <div className="row" style={{ maxWidth: 260 }}>
        <select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>
          {['payment_pending', 'allocated', 'failed', 'refunded'].map((s) => <option key={s}>{s}</option>)}</select>
      </div>
      <div className="card"><table><thead><tr><th>Order</th><th>Customer</th><th>Total</th><th>Grams</th><th>Rate</th><th>Status</th><th>Gateway</th></tr></thead>
        <tbody>{rows.map((o) => (
          <tr key={o.id}><td>{o.order_no}<div className="muted">{dt(o.created_at)}</div></td><td>{o.customers?.full_name}<div className="muted">{o.customers?.phone}</div></td>
            <td>{rupees(o.total_inr)}</td><td>{grams(o.grams)}</td><td>{rupees(o.buy_rate_per_g)}</td>
            <td className={o.status === 'allocated' ? 'ok' : o.status === 'failed' ? 'bad' : 'warn'}>{o.status}{o.failure_reason && <div className="muted">{o.failure_reason}</div>}</td>
            <td className="muted">{o.gateway_order_id}<br />{o.gateway_payment_id}</td></tr>))}</tbody></table></div>
      <div className="card"><h3>Razorpay webhooks</h3><table><thead><tr><th>Received</th><th>Event</th><th>Order</th><th>Signature</th><th>Result</th></tr></thead>
        <tbody>{events.map((e) => <tr key={e.id}><td>{dt(e.received_at)}</td><td>{e.event_type}</td><td>{e.gateway_order_id}</td>
          <td className={e.signature_valid ? 'ok' : 'bad'}>{e.signature_valid ? 'valid' : 'INVALID'}</td><td>{e.process_result}</td></tr>)}
          {!events.length && <tr><td colSpan={5} className="muted">No webhooks yet. They start once Razorpay test keys and the webhook are set up.</td></tr>}</tbody></table></div>
    </>
  );
}
