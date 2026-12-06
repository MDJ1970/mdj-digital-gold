import { useEffect, useState } from 'react';
import { supabase, errMsg } from '../lib';

export default function Settings() {
  const [settings, setSettings] = useState<any[]>([]);
  const [rooms, setRooms] = useState<any[]>([]);
  const [staff, setStaff] = useState<any[]>([]);
  const [err, setErr] = useState(''); const [msg, setMsg] = useState('');
  const load = () => {
    supabase.from('app_settings').select('*').order('key').then(({ data }) => setSettings(data ?? []));
    supabase.from('showrooms').select('*').order('code').then(({ data }) => setRooms(data ?? []));
    supabase.from('staff').select('*, showrooms(code)').order('full_name').then(({ data }) => setStaff(data ?? []));
  };
  useEffect(() => { load(); }, []);
  const save = async (key: string, raw: string) => {
    setErr(''); setMsg('');
    let value: any; try { value = JSON.parse(raw); } catch { value = raw; }
    if (!confirm(`Change ${key} to ${JSON.stringify(value)}?`)) return;
    const { error } = await supabase.rpc('set_setting', { p_key: key, p_value: value });
    if (error) setErr(errMsg(error)); else { setMsg(`${key} updated`); load(); }
  };
  const updRoom = async (id: string, patch: any) => {
    const { error } = await supabase.from('showrooms').update(patch).eq('id', id);
    if (error) setErr(errMsg(error)); else load();
  };
  return (
    <>
      <h2>Settings & showrooms</h2>
      {err && <div className="err">{err}</div>}{msg && <div className="msg">{msg}</div>}
      <div className="card"><h3>Switches</h3>
        <p className="muted">purchases_paused / redemptions_paused stop all activity instantly during an incident. Keep cash_out_enabled false until counsel signs off.</p>
        <table><tbody>{settings.map((s) => (
          <tr key={s.key}><td><b>{s.key}</b><div className="muted">{s.description}</div></td>
            <td style={{ width: 200 }}><input defaultValue={JSON.stringify(s.value)} onBlur={(e) => e.target.value !== JSON.stringify(s.value) && save(s.key, e.target.value)} /></td></tr>))}</tbody></table></div>
      <div className="card"><h3>Showrooms</h3><table><thead><tr><th>Code</th><th>Name</th><th>City</th><th>Redemption</th><th>Active</th></tr></thead>
        <tbody>{rooms.map((r) => (
          <tr key={r.id}><td>{r.code}</td><td><input defaultValue={r.name} onBlur={(e) => e.target.value !== r.name && updRoom(r.id, { name: e.target.value })} /></td><td>{r.city}</td>
            <td><input type="checkbox" checked={r.redemption_enabled} onChange={(e) => updRoom(r.id, { redemption_enabled: e.target.checked })} /></td>
            <td><input type="checkbox" checked={r.active} onChange={(e) => updRoom(r.id, { active: e.target.checked })} /></td></tr>))}</tbody></table></div>
      <div className="card"><h3>Staff</h3>
        <p className="muted">To add staff: create the user in Supabase → Authentication → Users (email + password), then add a row in the staff table with their role and showroom.</p>
        <table><thead><tr><th>Name</th><th>Role</th><th>Showroom</th><th>Active</th></tr></thead>
          <tbody>{staff.map((s) => <tr key={s.user_id}><td>{s.full_name}</td><td>{s.role}</td><td>{s.showrooms?.code ?? 'All'}</td><td>{s.active ? 'Yes' : 'No'}</td></tr>)}</tbody></table></div>
    </>
  );
}
