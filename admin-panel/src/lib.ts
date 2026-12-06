import { createClient } from '@supabase/supabase-js';

export const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_KEY);

export type Staff = { user_id: string; full_name: string; role: 'admin' | 'finance' | 'kyc_officer' | 'store_manager' | 'store_staff'; showroom_id: string | null };

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
export const rupees = (v: unknown) => inr.format(Number(v ?? 0));
export const grams = (v: unknown) => `${Number(v ?? 0).toFixed(4)} g`;
export const dt = (v?: string | null) => (v ? new Date(v).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '');
export const errMsg = (e: any) => (e?.message ?? String(e)).replace(/^.*?ERROR:\s*/, '');
export const can = (s: Staff | null, ...roles: Staff['role'][]) => !!s && roles.includes(s.role);
