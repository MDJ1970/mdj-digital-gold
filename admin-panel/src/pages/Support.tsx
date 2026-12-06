import { useEffect, useState } from 'react';
import { supabase, dt, errMsg } from '../lib';

export default function Support() {
  const [tickets, setTickets] = useState<any[]>([]);
  const [appts, setAppts] = useState<any[]>([]);
  const [err, setErr] = useState('');
  const load = () => {
    supabase.from('complaints').select('*, customers(full_name, phone)').neq('status', 'closed').order('created_at').then(({ data }) => setTickets(data ?? []));
    supabase.from('appointments').select('*, customers(full_name, phone), showrooms(name)').in('status', ['requested', 'confirmed']).order('preferred_at').then(({ data }) => setAppts(data ?? []));
  };
  useEffect(() => { load(); }, []);
  const upd = async (table: string, id: string, patch: any) => {
    const { error } = await supabase.from(table).update(patch).eq('id', id);
    if (error) setErr(errMsg(error)); else load();
  };
  return (
    <>
      <h2>Complaints & showroom visits</h2>
      {err && <div className="err">{err}</div>}
      <div className="card"><h3>Open complaints</h3><table><thead><tr><th>Ticket</th><th>Customer</th><th>Category</th><th>Message</th><th>Status</th><th></th></tr></thead>
        <tbody>{tickets.map((t) => (
          <tr key={t.id}><td>{t.ticket_no}<div className="muted">{dt(t.created_at)}</div></td><td>{t.customers?.full_name}<div className="muted">{t.customers?.phone}</div></td>
            <td>{t.category}</td><td>{t.message}</td><td>{t.status}</td>
            <td><select value={t.status} onChange={(e) => {
              const status = e.target.value; const resolution = status === 'resolved' ? prompt('Resolution note shown to the customer') : t.resolution;
              upd('complaints', t.id, { status, resolution, updated_at: new Date().toISOString() });
            }}>{['open', 'in_progress', 'escalated', 'resolved', 'closed'].map((s) => <option key={s}>{s}</option>)}</select></td></tr>))}
          {!tickets.length && <tr><td colSpan={6} className="muted">No open complaints.</td></tr>}</tbody></table></div>
      <div className="card"><h3>Visit requests</h3><table><thead><tr><th>When</th><th>Showroom</th><th>Customer</th><th>Status</th><th></th></tr></thead>
        <tbody>{appts.map((a) => (
          <tr key={a.id}><td>{dt(a.preferred_at)}</td><td>{a.showrooms?.name}</td><td>{a.customers?.full_name}<div className="muted">{a.customers?.phone}</div></td><td>{a.status}</td>
            <td><select value={a.status} onChange={(e) => upd('appointments', a.id, { status: e.target.value })}>{['requested', 'confirmed', 'visited', 'no_show', 'cancelled'].map((s) => <option key={s}>{s}</option>)}</select></td></tr>))}
          {!appts.length && <tr><td colSpan={5} className="muted">No upcoming visits.</td></tr>}</tbody></table></div>
    </>
  );
}
