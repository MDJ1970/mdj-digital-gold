import { useEffect, useState } from 'react';
import { supabase, grams, rupees, errMsg } from '../lib';

const BAD = ['balance_mismatches', 'stuck_payment_pending_over_30m', 'refunds_required', 'unprocessed_webhooks', 'invalid_signature_webhooks', 'redemptions_confirmed_not_invoiced'];
const LABELS: Record<string, [string, (v: any) => string]> = {
  orders_allocated: ['Orders allocated', String], payments_received_inr: ['Payments received', rupees], grams_sold: ['Grams sold', grams],
  ledger_purchase_grams: ['Ledger purchase grams', grams], invoices_total_inr: ['Receipts issued', rupees], grams_redeemed: ['Grams redeemed', grams],
  total_customer_grams: ['Customer balances (all)', grams], total_ledger_grams: ['Ledger total (all)', grams], total_lot_grams: ['Lots total (all)', grams],
  expired_lot_grams: ['Past use-by (A1)', grams], redemptions_pending: ['Redemptions waiting', String],
  redemptions_confirmed_not_invoiced: ['Redeemed, POS bill not linked', String], balance_mismatches: ['Balance mismatches', String],
  stuck_payment_pending_over_30m: ['Payments stuck > 30 min', String], refunds_required: ['Refunds required', String],
  unprocessed_webhooks: ['Unprocessed webhooks', String], invalid_signature_webhooks: ['Invalid-signature webhooks', String],
};

export default function Dashboard() {
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [r, setR] = useState<any>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    supabase.rpc('reconciliation', { p_date: date }).then(({ data, error }) => { setR(data); setErr(error ? errMsg(error) : ''); });
  }, [date]);
  const tied = r && Number(r.total_customer_grams) === Number(r.total_ledger_grams) && Number(r.total_ledger_grams) === Number(r.total_lot_grams)
    && Number(r.grams_sold) === Number(r.ledger_purchase_grams) && Number(r.payments_received_inr) === Number(r.invoices_total_inr);
  return (
    <>
      <h2>Daily reconciliation</h2>
      <div className="row" style={{ maxWidth: 260 }}><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
      {err && <div className="err">{err}</div>}
      {r && (
        <>
          <p className={tied ? 'msg' : 'err'}>{tied ? 'All totals tie out: payments = receipts, sales = ledger credits, balances = ledger = lots.' : 'Totals do not tie out. Investigate the red items below.'}</p>
          <div className="grid">
            {Object.entries(LABELS).map(([k, [label, f]]) => (
              <div key={k} className={`stat ${BAD.includes(k) && Number(r[k]) > 0 ? 'bad' : ''}`}><div className="k">{label}</div><div className="v">{f(r[k])}</div></div>
            ))}
          </div>
          <p className="muted" style={{ marginTop: 16 }}>Compare "Payments received" with the Razorpay settlement report and the bank statement for the same date. Every red number needs an owner and a closing date in the daily huddle.</p>
        </>
      )}
    </>
  );
}
