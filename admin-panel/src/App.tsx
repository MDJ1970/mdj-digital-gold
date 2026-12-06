import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase, can, errMsg, type Staff } from './lib';
import Dashboard from './pages/Dashboard';
import Rates from './pages/Rates';
import Kyc from './pages/Kyc';
import Counter from './pages/Counter';
import Customers from './pages/Customers';
import Orders from './pages/Orders';
import Adjustments from './pages/Adjustments';
import Support from './pages/Support';
import Settings from './pages/Settings';

const PAGES = [
  { id: 'dash', label: 'Dashboard & reconciliation', roles: ['admin', 'finance'], C: Dashboard },
  { id: 'counter', label: 'Showroom counter', roles: ['admin', 'store_manager', 'store_staff', 'finance'], C: Counter },
  { id: 'rates', label: 'Gold rates', roles: ['admin', 'finance'], C: Rates },
  { id: 'kyc', label: 'KYC queue', roles: ['admin', 'kyc_officer'], C: Kyc },
  { id: 'customers', label: 'Customers', roles: ['admin', 'finance', 'kyc_officer', 'store_manager', 'store_staff'], C: Customers },
  { id: 'orders', label: 'Orders & payments', roles: ['admin', 'finance'], C: Orders },
  { id: 'adj', label: 'Adjustments (2-person)', roles: ['admin', 'finance'], C: Adjustments },
  { id: 'support', label: 'Complaints & visits', roles: ['admin', 'finance', 'store_manager', 'store_staff', 'kyc_officer'], C: Support },
  { id: 'settings', label: 'Settings & showrooms', roles: ['admin'], C: Settings },
] as const;

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [staff, setStaff] = useState<Staff | null | undefined>(undefined);
  const [page, setPage] = useState<string>('');

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    if (!session) { setStaff(session === null ? null : undefined); return; }
    supabase.from('staff').select('*').eq('user_id', session.user.id).eq('active', true).maybeSingle()
      .then(({ data }) => {
        setStaff(data as Staff | null);
        const first = PAGES.find((p) => data && (p.roles as readonly string[]).includes(data.role));
        if (first) setPage(first.id);
      });
  }, [session]);

  if (session === undefined) return null;
  if (!session) return <Login />;
  if (staff === undefined) return null;
  if (!staff) return (
    <div className="login card"><h3>No staff access</h3><p className="muted">This account is not set up as MDJ staff. Ask an admin to add you.</p>
      <button className="g" onClick={() => supabase.auth.signOut()}>Sign out</button></div>
  );

  const visible = PAGES.filter((p) => can(staff, ...(p.roles as unknown as Staff['role'][])));
  const Current = visible.find((p) => p.id === page)?.C ?? visible[0].C;
  return (
    <div className="app">
      <nav className="side">
        <h1>MDJ GOLD</h1>
        <div className="who">{staff.full_name} · {staff.role.replace('_', ' ')}</div>
        {visible.map((p) => <button key={p.id} className={page === p.id ? 'on' : ''} onClick={() => setPage(p.id)}>{p.label}</button>)}
        <button onClick={() => supabase.auth.signOut()}>Sign out</button>
      </nav>
      <main className="main">
        <div className="test">TEST ENVIRONMENT · demo data · no real money</div>
        <Current staff={staff} />
      </main>
    </div>
  );
}

function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr('');
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setBusy(false); if (error) setErr(errMsg(error));
  };
  return (
    <form className="login card" onSubmit={go}>
      <h2 style={{ color: 'var(--maroon)' }}>MDJ Gold · Staff</h2>
      <label>Email</label><input value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" />
      <label>Password</label><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
      <button className="p" disabled={busy}>Sign in</button>
      {err && <div className="err">{err}</div>}
    </form>
  );
}
