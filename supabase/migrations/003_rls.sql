-- MDJ Digital Gold : row level security. Customers see only their own rows. Staff read
-- what their role needs. Nobody writes balances, lots, ledger, orders or invoices directly.

do $$ declare t text; begin
  foreach t in array array['app_settings','showrooms','staff','customers','customer_kyc','customer_nominees',
    'customer_bank_accounts','gold_rates','price_quotes','orders','payment_events','gold_lots','customer_balances',
    'gold_ledger','invoices','redemptions','appointments','cash_out_requests','adjustment_requests','complaints','audit_log']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

grant execute on function public.is_staff(), public.has_role(public.staff_role[]) to anon, authenticated;

-- public reference data
grant select on public.app_settings, public.showrooms, public.gold_rates to anon, authenticated;
create policy settings_read on public.app_settings for select using (true);
create policy showrooms_read on public.showrooms for select using (active or public.is_staff());
create policy rates_read on public.gold_rates for select using (true);

grant insert, update on public.showrooms to authenticated;
create policy showrooms_admin_ins on public.showrooms for insert to authenticated with check (public.has_role('admin'));
create policy showrooms_admin_upd on public.showrooms for update to authenticated using (public.has_role('admin'));

-- staff
grant select, insert, update on public.staff to authenticated;
create policy staff_read on public.staff for select to authenticated using (user_id = auth.uid() or public.has_role('admin'));
create policy staff_admin_ins on public.staff for insert to authenticated with check (public.has_role('admin'));
create policy staff_admin_upd on public.staff for update to authenticated using (public.has_role('admin'));

-- customers: own row; limited columns editable
grant select on public.customers to authenticated;
grant update (full_name, email, date_of_birth, gender, address_line1, address_line2, city, state, pincode,
              preferred_showroom_id, anniversary, marketing_consent, updated_at) on public.customers to authenticated;
create policy customers_read on public.customers for select to authenticated
  using (id = auth.uid() or public.is_staff());
create policy customers_update_own on public.customers for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- KYC: own row read; reviewers read all; writes via submit_kyc / review_kyc
grant select on public.customer_kyc to authenticated;
create policy kyc_read on public.customer_kyc for select to authenticated
  using (customer_id = auth.uid() or public.has_role('admin','kyc_officer','finance'));

-- nominees: own CRUD
grant select, insert, update, delete on public.customer_nominees to authenticated;
create policy nominees_own on public.customer_nominees for all to authenticated
  using (customer_id = auth.uid()) with check (customer_id = auth.uid());
create policy nominees_staff_read on public.customer_nominees for select to authenticated
  using (public.has_role('admin','kyc_officer','finance'));

-- bank accounts: own CRUD except 'verified'
grant select, delete on public.customer_bank_accounts to authenticated;
grant insert (customer_id, account_holder, account_number, ifsc, bank_name, is_primary) on public.customer_bank_accounts to authenticated;
grant update (account_holder, account_number, ifsc, bank_name, is_primary) on public.customer_bank_accounts to authenticated;
create policy bank_own on public.customer_bank_accounts for all to authenticated
  using (customer_id = auth.uid()) with check (customer_id = auth.uid());
create policy bank_staff_read on public.customer_bank_accounts for select to authenticated
  using (public.has_role('admin','finance'));

-- read-only money tables: own rows; staff read
grant select on public.price_quotes, public.orders, public.gold_lots, public.customer_balances,
                public.gold_ledger, public.invoices, public.cash_out_requests to authenticated;
create policy quotes_read on public.price_quotes for select to authenticated using (customer_id = auth.uid() or public.is_staff());
create policy orders_read on public.orders for select to authenticated using (customer_id = auth.uid() or public.is_staff());
create policy lots_read on public.gold_lots for select to authenticated using (customer_id = auth.uid() or public.is_staff());
create policy balances_read on public.customer_balances for select to authenticated using (customer_id = auth.uid() or public.is_staff());
create policy ledger_read on public.gold_ledger for select to authenticated using (customer_id = auth.uid() or public.is_staff());
create policy invoices_read on public.invoices for select to authenticated using (customer_id = auth.uid() or public.is_staff());
create policy cashout_read on public.cash_out_requests for select to authenticated
  using (customer_id = auth.uid() or public.has_role('admin','finance'));

-- redemptions: everything except code_hash
grant select (id, redemption_no, customer_id, showroom_id, grams, redemption_rate_per_g, credit_inr, item_description,
  jewellery_gold_value_inr, making_charges_inr, stone_charges_inr, jewellery_tax_inr, jewellery_total_inr,
  amount_payable_inr, status, code_expires_at, code_attempts, pos_invoice_no, created_by, customer_approved_at,
  confirmed_by, confirmed_at, invoiced_at, cancelled_at, cancel_reason, reversed_at, reversal_reason, reversed_by,
  lots_consumed, created_at) on public.redemptions to authenticated;
create policy redemptions_read on public.redemptions for select to authenticated
  using (customer_id = auth.uid() or public.is_staff());

-- appointments
grant select on public.appointments to authenticated;
grant insert (customer_id, showroom_id, preferred_at, purpose, notes) on public.appointments to authenticated;
grant update (status, notes) on public.appointments to authenticated;
create policy appt_read on public.appointments for select to authenticated using (customer_id = auth.uid() or public.is_staff());
create policy appt_ins on public.appointments for insert to authenticated
  with check (customer_id = auth.uid() and preferred_at > now());
create policy appt_upd_own on public.appointments for update to authenticated
  using (customer_id = auth.uid()) with check (customer_id = auth.uid() and status = 'cancelled');
create policy appt_upd_staff on public.appointments for update to authenticated using (public.is_staff());

-- complaints
grant select on public.complaints to authenticated;
grant insert (customer_id, category, message) on public.complaints to authenticated;
grant update (status, assigned_to, resolution, updated_at) on public.complaints to authenticated;
create policy cmp_read on public.complaints for select to authenticated using (customer_id = auth.uid() or public.is_staff());
create policy cmp_ins on public.complaints for insert to authenticated with check (customer_id = auth.uid());
create policy cmp_upd on public.complaints for update to authenticated using (public.is_staff());

-- finance / admin only
grant select on public.payment_events, public.adjustment_requests, public.audit_log to authenticated;
create policy events_read on public.payment_events for select to authenticated using (public.has_role('admin','finance'));
create policy adj_read on public.adjustment_requests for select to authenticated using (public.has_role('admin','finance'));
create policy audit_read on public.audit_log for select to authenticated using (public.has_role('admin'));

-- sequences are only used inside security definer functions
revoke all on all sequences in schema public from anon, authenticated;

-- Ledger is append-only, even for the service role.
create or replace function public._block_change() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'gold_ledger and audit_log are append-only'; end $$;
create trigger ledger_append_only before update or delete on public.gold_ledger
  for each row execute function public._block_change();
create trigger audit_append_only before update or delete on public.audit_log
  for each row execute function public._block_change();
