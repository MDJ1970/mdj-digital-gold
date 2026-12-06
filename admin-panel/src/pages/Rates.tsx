import { useEffect, useState } from 'react';
import { supabase, rupees, dt, errMsg } from '../lib';

export default function Rates() {
  const [rows, setRows] = useState<any[]>([]);
  const [buy, setBuy] = useState(''); const [red, setRed] = useState(''); const [note, setNote] = useState('');
  const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  const load = () => supabase.from('gold_rates').select('*').order('effective_from', { ascending: false }).limit(30).then(({ data }) => setRows(data ?? []));
  useEffect(() => { load(); }, []);
  const spread = buy && red ? (((Number(buy) - Number(red)) / Number(buy)) * 100).toFixed(2) : null;
  const save = async () => {
    setErr(''); setMsg('');
    if (!confirm(`Publish buy ${rupees(buy)}/g and redemption ${rupees(red)}/g to all customers now?`)) return;
    const { error } = await supabase.rpc('set_gold_rate', { p_buy: Number(buy), p_redemption: Number(red), p_note: note || null });
    if (error) return setErr(errMsg(error));
    setMsg('Rate published. New price locks use it immediately.'); setBuy(''); setRed(''); setNote(''); load();
  };
  return (
    <>
      <h2>Gold rates (24K 999, per gram)</h2>
      <div className="card">
        <h3>Publish a new rate</h3>
        <div className="row">
          <div><label>Customer buy rate (excl. GST)</label><input type="number" value={buy} onChange={(e) => setBuy(e.target.value)} /></div>
          <div><label>Showroom redemption rate</label><input type="number" value={red} onChange={(e) => setRed(e.target.value)} /></div>
          <div><label>Note / source</label><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. IBJA 11am + MDJ margin" /></div>
        </div>
        {spread && <p className="muted">Spread {spread}%. Redemption rate must not exceed the buy rate.</p>}
        <button className="p" disabled={!buy || !red} onClick={save}>Publish rate</button>
        {err && <div className="err">{err}</div>}{msg && <div className="msg">{msg}</div>}
      </div>
      <div className="card">
        <h3>History</h3>
        <table><thead><tr><th>From</th><th>Buy</th><th>Redemption</th><th>Source</th><th>Note</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.id}><td>{dt(r.effective_from)}</td><td>{rupees(r.buy_rate_per_g)}</td><td>{rupees(r.redemption_rate_per_g)}</td><td>{r.source}</td><td>{r.note}</td></tr>)}</tbody></table>
      </div>
    </>
  );
}
