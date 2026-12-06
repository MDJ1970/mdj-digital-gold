-- MDJ Digital Gold : business logic. All balance changes go through these functions.

-- ================= helpers =================
create or replace function public.setting(p_key text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select value from public.app_settings where key = p_key
$$;

create or replace function public.has_role(variadic p_roles public.staff_role[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staff s
                 where s.user_id = auth.uid() and s.active and s.role = any (p_roles))
$$;

create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staff s where s.user_id = auth.uid() and s.active)
$$;

create or replace function public.current_rate() returns public.gold_rates
language sql stable security definer set search_path = '' as $$
  select r.* from public.gold_rates r where r.effective_from <= now()
  order by r.effective_from desc limit 1
$$;

create or replace function public._audit(p_action text, p_entity text, p_entity_id text, p_data jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.audit_log (actor, action, entity, entity_id, data)
  values (auth.uid(), p_action, p_entity, p_entity_id, p_data)
$$;

-- Apply a signed gram movement: locks the balance row, updates it, writes the ledger row.
create or replace function public._apply_ledger(
  p_customer uuid, p_type public.ledger_type, p_grams numeric, p_ref_type text, p_ref_id uuid,
  p_rate numeric, p_note text, p_release_reserved numeric default 0)
returns numeric language plpgsql security definer set search_path = '' as $$
declare v_bal numeric;
begin
  insert into public.customer_balances (customer_id) values (p_customer) on conflict do nothing;
  select grams into v_bal from public.customer_balances where customer_id = p_customer for update;
  if v_bal + p_grams < 0 then raise exception 'Insufficient gold balance'; end if;
  update public.customer_balances
     set grams = grams + p_grams,
         reserved_grams = reserved_grams - coalesce(p_release_reserved, 0),
         updated_at = now()
   where customer_id = p_customer
  returning grams into v_bal;
  insert into public.gold_ledger (customer_id, entry_type, grams, balance_after, rate_per_g, value_inr,
                                  ref_type, ref_id, note, created_by)
  values (p_customer, p_type, p_grams, v_bal, p_rate,
          case when p_rate is null then null else round(abs(p_grams) * p_rate, 2) end,
          p_ref_type, p_ref_id, p_note, auth.uid());
  return v_bal;
end $$;

-- Redeemable grams: sum of non-expired lots (A1) minus reservations.
create or replace function public._available_grams(p_customer uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce((select sum(l.grams_remaining) from public.gold_lots l
                    where l.customer_id = p_customer
                      and (l.use_by is null or l.use_by >= current_date)), 0)
       - coalesce((select b.reserved_grams from public.customer_balances b
                    where b.customer_id = p_customer), 0)
$$;

-- Consume lots FIFO (earliest use-by first). Returns [{lot_id, grams}].
create or replace function public._consume_lots(p_customer uuid, p_grams numeric, p_include_expired boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record; v_left numeric := p_grams; v_take numeric; v_out jsonb := '[]'::jsonb;
begin
  for r in select id, grams_remaining from public.gold_lots
            where customer_id = p_customer and grams_remaining > 0
              and (p_include_expired or use_by is null or use_by >= current_date)
            order by use_by nulls last, created_at
            for update
  loop
    exit when v_left <= 0;
    v_take := least(v_left, r.grams_remaining);
    update public.gold_lots set grams_remaining = grams_remaining - v_take where id = r.id;
    v_out := v_out || jsonb_build_object('lot_id', r.id, 'grams', v_take);
    v_left := v_left - v_take;
  end loop;
  if v_left > 0 then raise exception 'Not enough redeemable gold in lots'; end if;
  return v_out;
end $$;

create or replace function public._new_code() returns text
language sql volatile security definer set search_path = '' as $$
  select lpad(((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0')
$$;

-- ================= signup =================
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.phone is not null and new.phone <> '' then
    insert into public.customers (id, phone) values (new.id, new.phone) on conflict do nothing;
    insert into public.customer_kyc (customer_id) values (new.id) on conflict do nothing;
    insert into public.customer_balances (customer_id) values (new.id) on conflict do nothing;
  end if;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

-- Fallback if the trigger was missed (e.g. a user created before it existed).
create or replace function public.ensure_customer() returns public.customers
language plpgsql security definer set search_path = '' as $$
declare v public.customers; v_phone text;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select phone into v_phone from auth.users where id = auth.uid();
  insert into public.customers (id, phone) values (auth.uid(), nullif(v_phone, '')) on conflict do nothing;
  insert into public.customer_kyc (customer_id) values (auth.uid()) on conflict do nothing;
  insert into public.customer_balances (customer_id) values (auth.uid()) on conflict do nothing;
  select * into v from public.customers where id = auth.uid();
  return v;
end $$;

create or replace function public.accept_terms(p_version text) returns void
language sql security definer set search_path = '' as $$
  update public.customers set terms_accepted_at = now(), terms_version = p_version, updated_at = now()
   where id = auth.uid()
$$;

create or replace function public.submit_kyc(p_pan text, p_name_on_pan text, p_aadhaar_last4 text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.customer_kyc
     set pan_number = upper(trim(p_pan)), name_on_pan = trim(p_name_on_pan),
         aadhaar_last4 = nullif(trim(p_aadhaar_last4), ''),
         status = 'submitted', submitted_at = now(), rejection_reason = null
   where customer_id = auth.uid() and status <> 'verified';
  if not found then raise exception 'KYC already verified or customer not found'; end if;
  perform public._audit('kyc_submitted', 'customer', auth.uid()::text, null);
end $$;

-- ================= customer: buy =================
create or replace function public.create_quote(p_amount_inr numeric default null, p_grams numeric default null)
returns public.price_quotes language plpgsql security definer set search_path = '' as $$
declare
  v_c public.customers; v_rate public.gold_rates; v_gst numeric; v_q public.price_quotes;
  v_total numeric; v_value numeric; v_tax numeric; v_grams numeric;
begin
  select * into v_c from public.customers where id = auth.uid();
  if v_c.id is null then raise exception 'Customer profile not found'; end if;
  if v_c.status <> 'active' then raise exception 'Account is not active'; end if;
  if v_c.terms_accepted_at is null then raise exception 'Please accept the plan terms first'; end if;
  if (public.setting('purchases_paused'))::boolean then raise exception 'Purchases are paused. Please try later.'; end if;
  if (public.setting('require_kyc_for_purchase'))::boolean and not exists
     (select 1 from public.customer_kyc where customer_id = v_c.id and status = 'verified') then
    raise exception 'KYC verification is required before buying';
  end if;
  v_rate := public.current_rate();
  if v_rate.id is null then raise exception 'Gold rate not set'; end if;
  v_gst := (public.setting('gst_pct'))::numeric;

  if p_amount_inr is not null and p_grams is null then
    v_total := round(p_amount_inr, 2);
    v_value := round(v_total / (1 + v_gst / 100), 2);
    v_tax   := v_total - v_value;
    v_grams := trunc(v_value / v_rate.buy_rate_per_g, 4);
  elsif p_grams is not null and p_amount_inr is null then
    v_grams := trunc(p_grams, 4);
    v_value := round(v_grams * v_rate.buy_rate_per_g, 2);
    v_tax   := round(v_value * v_gst / 100, 2);
    v_total := v_value + v_tax;
  else
    raise exception 'Give either an amount or grams';
  end if;

  if v_grams <= 0 then raise exception 'Amount too small'; end if;
  if v_total < (public.setting('min_purchase_inr'))::numeric then
    raise exception 'Minimum purchase is Rs %', public.setting('min_purchase_inr'); end if;
  if v_total > (public.setting('max_purchase_inr'))::numeric then
    raise exception 'Maximum purchase is Rs %', public.setting('max_purchase_inr'); end if;

  update public.price_quotes set status = 'expired' where customer_id = v_c.id and status = 'active';

  insert into public.price_quotes (customer_id, rate_id, buy_rate_per_g, gst_pct, gold_value_inr, gst_inr,
                                   total_inr, grams, expires_at)
  values (v_c.id, v_rate.id, v_rate.buy_rate_per_g, v_gst, v_value, v_tax, v_total, v_grams,
          now() + make_interval(secs => (public.setting('price_lock_seconds'))::int))
  returning * into v_q;
  return v_q;
end $$;

create or replace function public.create_order(p_quote_id uuid) returns public.orders
language plpgsql security definer set search_path = '' as $$
declare v_q public.price_quotes; v_o public.orders;
begin
  select * into v_q from public.price_quotes where id = p_quote_id for update;
  if v_q.id is null or v_q.customer_id <> auth.uid() then raise exception 'Quote not found'; end if;
  if v_q.status <> 'active' then raise exception 'Quote already used or expired'; end if;
  if v_q.expires_at < now() then
    update public.price_quotes set status = 'expired' where id = v_q.id;
    return null;  -- caller shows "price lock expired, get a new price"
  end if;
  if (public.setting('purchases_paused'))::boolean then raise exception 'Purchases are paused'; end if;
  update public.price_quotes set status = 'used' where id = v_q.id;
  insert into public.orders (order_no, customer_id, quote_id, buy_rate_per_g, gold_value_inr, gst_inr, total_inr, grams)
  values ('ORD' || to_char(now() at time zone 'Asia/Kolkata', 'YYMMDD') || lpad(nextval('public.order_seq')::text, 6, '0'),
          v_q.customer_id, v_q.id, v_q.buy_rate_per_g, v_q.gold_value_inr, v_q.gst_inr, v_q.total_inr, v_q.grams)
  returning * into v_o;
  return v_o;
end $$;

-- Called ONLY by the payments edge function / webhook with the service role, after the
-- gateway signature has been verified. Idempotent: repeated calls never double-credit.
create or replace function public.confirm_payment(p_gateway_order_id text, p_gateway_payment_id text, p_amount_paise bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_o public.orders; v_use_by date; v_lot uuid; v_cgst numeric; v_inv text;
begin
  select * into v_o from public.orders where gateway_order_id = p_gateway_order_id for update;
  if v_o.id is null then return jsonb_build_object('result', 'order_not_found'); end if;

  if v_o.status = 'allocated' then
    if v_o.gateway_payment_id = p_gateway_payment_id then
      return jsonb_build_object('result', 'already_allocated', 'order_id', v_o.id);
    end if;
    perform public._audit('duplicate_payment', 'order', v_o.id::text,
      jsonb_build_object('payment_id', p_gateway_payment_id, 'refund_required', true));
    return jsonb_build_object('result', 'duplicate_payment_refund_required', 'order_id', v_o.id);
  end if;
  if v_o.status <> 'payment_pending' then
    return jsonb_build_object('result', 'order_' || v_o.status::text, 'order_id', v_o.id);
  end if;

  if p_amount_paise <> round(v_o.total_inr * 100)::bigint then
    update public.orders set status = 'failed', gateway_payment_id = p_gateway_payment_id,
           paid_amount_inr = p_amount_paise / 100.0, failure_reason = 'amount_mismatch_refund_required', updated_at = now()
     where id = v_o.id;
    return jsonb_build_object('result', 'amount_mismatch', 'order_id', v_o.id);
  end if;

  if now() > v_o.created_at + interval '30 minutes' then
    update public.orders set status = 'failed', gateway_payment_id = p_gateway_payment_id, paid_at = now(),
           paid_amount_inr = p_amount_paise / 100.0, failure_reason = 'late_payment_refund_required', updated_at = now()
     where id = v_o.id;
    return jsonb_build_object('result', 'late_payment', 'order_id', v_o.id);
  end if;

  -- paid -> allocate (same transaction)
  if public.setting('plan_structure') = '"A1"'::jsonb then
    v_use_by := (now() at time zone 'Asia/Kolkata')::date + (public.setting('use_by_days'))::int;
  end if;

  insert into public.gold_lots (customer_id, source_type, source_id, grams_original, grams_remaining, rate_per_g, use_by)
  values (v_o.customer_id, 'order', v_o.id, v_o.grams, v_o.grams, v_o.buy_rate_per_g, v_use_by)
  returning id into v_lot;

  perform public._apply_ledger(v_o.customer_id, 'purchase_credit', v_o.grams, 'order', v_o.id,
                               v_o.buy_rate_per_g, 'Purchase ' || v_o.order_no);

  v_cgst := round(v_o.gst_inr / 2, 2);
  v_inv := 'GINV' || to_char(now() at time zone 'Asia/Kolkata', 'YYMM') || lpad(nextval('public.invoice_seq')::text, 6, '0');
  insert into public.invoices (invoice_no, invoice_type, customer_id, order_id, grams, rate_per_g,
                               taxable_value_inr, cgst_inr, sgst_inr, total_inr)
  values (v_inv, case when public.setting('plan_structure') = '"A1"'::jsonb then 'advance_receipt' else 'gold_purchase' end,
          v_o.customer_id, v_o.id, v_o.grams, v_o.buy_rate_per_g, v_o.gold_value_inr,
          v_cgst, v_o.gst_inr - v_cgst, v_o.total_inr);

  update public.orders set status = 'allocated', gateway_payment_id = p_gateway_payment_id,
         paid_amount_inr = p_amount_paise / 100.0, paid_at = now(), allocated_at = now(), updated_at = now()
   where id = v_o.id;

  return jsonb_build_object('result', 'allocated', 'order_id', v_o.id, 'grams', v_o.grams, 'invoice_no', v_inv);
end $$;

create or replace function public.mark_order_failed(p_gateway_order_id text, p_reason text) returns void
language sql security definer set search_path = '' as $$
  update public.orders set status = 'failed', failure_reason = p_reason, updated_at = now()
   where gateway_order_id = p_gateway_order_id and status = 'payment_pending'
$$;

create or replace function public.get_my_summary() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_rate public.gold_rates; v_b public.customer_balances; v_avail numeric;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  v_rate := public.current_rate();
  select * into v_b from public.customer_balances where customer_id = auth.uid();
  v_avail := public._available_grams(auth.uid());
  return jsonb_build_object(
    'grams', coalesce(v_b.grams, 0),
    'reserved_grams', coalesce(v_b.reserved_grams, 0),
    'redeemable_grams', greatest(v_avail, 0),
    'buy_rate_per_g', v_rate.buy_rate_per_g,
    'redemption_rate_per_g', v_rate.redemption_rate_per_g,
    'rate_time', v_rate.effective_from,
    'value_at_redemption_rate_inr', round(coalesce(v_b.grams, 0) * coalesce(v_rate.redemption_rate_per_g, 0), 2),
    'plan_structure', public.setting('plan_structure'),
    'cash_out_enabled', public.setting('cash_out_enabled'),
    'gst_pct', public.setting('gst_pct'),
    'expiring_soon', coalesce((select jsonb_agg(jsonb_build_object('grams', grams_remaining, 'use_by', use_by) order by use_by)
                      from public.gold_lots where customer_id = auth.uid() and grams_remaining > 0
                       and use_by is not null and use_by < current_date + 45), '[]'::jsonb));
end $$;

-- ================= redemption =================
create or replace function public.staff_find_customer(p_phone text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v public.customers; v_k public.customer_kyc; v_b public.customer_balances; v_phone text;
begin
  if not public.is_staff() then raise exception 'Staff only'; end if;
  v_phone := regexp_replace(p_phone, '[^0-9]', '', 'g');
  if length(v_phone) = 10 then v_phone := '91' || v_phone; end if;
  select * into v from public.customers where regexp_replace(phone, '[^0-9]', '', 'g') = v_phone;
  if v.id is null then return null; end if;
  select * into v_k from public.customer_kyc where customer_id = v.id;
  select * into v_b from public.customer_balances where customer_id = v.id;
  perform public._audit('staff_lookup', 'customer', v.id::text, null);
  return jsonb_build_object('id', v.id, 'customer_no', v.customer_no, 'full_name', v.full_name,
    'phone_masked', '******' || right(v.phone, 4), 'status', v.status, 'kyc_status', v_k.status,
    'grams', coalesce(v_b.grams, 0), 'reserved_grams', coalesce(v_b.reserved_grams, 0),
    'redeemable_grams', greatest(public._available_grams(v.id), 0));
end $$;

create or replace function public.staff_create_redemption(
  p_customer_id uuid, p_showroom_id uuid, p_grams numeric, p_item_description text,
  p_jewellery_gold_value numeric, p_making numeric, p_stones numeric, p_tax numeric)
returns public.redemptions language plpgsql security definer set search_path = '' as $$
declare v_s public.staff; v_room public.showrooms; v_rate public.gold_rates; v_r public.redemptions;
        v_grams numeric := trunc(p_grams, 4); v_credit numeric; v_total numeric;
begin
  select * into v_s from public.staff where user_id = auth.uid() and active;
  if v_s.user_id is null then raise exception 'Staff only'; end if;
  if v_s.role in ('store_manager','store_staff') and v_s.showroom_id is distinct from p_showroom_id then
    raise exception 'You can only redeem at your own showroom'; end if;
  if (public.setting('redemptions_paused'))::boolean then raise exception 'Redemptions are paused'; end if;
  select * into v_room from public.showrooms where id = p_showroom_id and active;
  if v_room.id is null or not v_room.redemption_enabled then raise exception 'Showroom not enabled for redemption'; end if;
  if not exists (select 1 from public.customers where id = p_customer_id and status = 'active') then
    raise exception 'Customer not active'; end if;
  if v_grams <= 0 then raise exception 'Grams must be positive'; end if;

  v_rate := public.current_rate();
  v_credit := round(v_grams * v_rate.redemption_rate_per_g, 2);
  v_total := round(coalesce(p_jewellery_gold_value,0) + coalesce(p_making,0) + coalesce(p_stones,0) + coalesce(p_tax,0), 2);
  if v_credit > v_total then raise exception 'Gold credit (Rs %) is more than the jewellery invoice (Rs %). Reduce grams.', v_credit, v_total; end if;

  -- reserve (locks the balance row so two counters cannot use the same gold)
  insert into public.customer_balances (customer_id) values (p_customer_id) on conflict do nothing;
  perform 1 from public.customer_balances where customer_id = p_customer_id for update;
  if v_grams > public._available_grams(p_customer_id) then raise exception 'Not enough redeemable gold'; end if;
  update public.customer_balances set reserved_grams = reserved_grams + v_grams, updated_at = now()
   where customer_id = p_customer_id;

  insert into public.redemptions (redemption_no, customer_id, showroom_id, grams, redemption_rate_per_g, credit_inr,
    item_description, jewellery_gold_value_inr, making_charges_inr, stone_charges_inr, jewellery_tax_inr,
    jewellery_total_inr, amount_payable_inr, created_by)
  values ('RDM' || to_char(now() at time zone 'Asia/Kolkata', 'YYMMDD') || lpad(nextval('public.redemption_seq')::text, 5, '0'),
    p_customer_id, p_showroom_id, v_grams, v_rate.redemption_rate_per_g, v_credit, p_item_description,
    coalesce(p_jewellery_gold_value,0), coalesce(p_making,0), coalesce(p_stones,0), coalesce(p_tax,0),
    v_total, v_total - v_credit, auth.uid())
  returning * into v_r;
  perform public._audit('redemption_created', 'redemption', v_r.id::text, jsonb_build_object('grams', v_grams));
  v_r.code_hash := null;
  return v_r;
end $$;

-- Customer reviews the breakdown in the app and approves; gets a 6-digit code to tell staff.
create or replace function public.customer_approve_redemption(p_redemption_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_r public.redemptions; v_code text; v_min int := (public.setting('redemption_code_minutes'))::int;
begin
  select * into v_r from public.redemptions where id = p_redemption_id for update;
  if v_r.id is null or v_r.customer_id <> auth.uid() then raise exception 'Redemption not found'; end if;
  if v_r.status not in ('awaiting_customer','code_issued') then raise exception 'Redemption is %', v_r.status; end if;
  v_code := public._new_code();
  update public.redemptions set status = 'code_issued', code_hash = extensions.crypt(v_code, extensions.gen_salt('bf')),
         code_expires_at = now() + make_interval(mins => v_min), code_attempts = 0, customer_approved_at = now()
   where id = v_r.id;
  return jsonb_build_object('code', v_code, 'expires_at', now() + make_interval(mins => v_min));
end $$;

create or replace function public._release_redemption(p_r public.redemptions, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.customer_balances set reserved_grams = greatest(reserved_grams - p_r.grams, 0), updated_at = now()
   where customer_id = p_r.customer_id;
  update public.redemptions set status = 'cancelled', cancelled_at = now(), cancel_reason = p_reason, code_hash = null
   where id = p_r.id;
end $$;

create or replace function public.customer_decline_redemption(p_redemption_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_r public.redemptions;
begin
  select * into v_r from public.redemptions where id = p_redemption_id for update;
  if v_r.id is null or v_r.customer_id <> auth.uid() then raise exception 'Redemption not found'; end if;
  if v_r.status not in ('awaiting_customer','code_issued') then raise exception 'Redemption is %', v_r.status; end if;
  perform public._release_redemption(v_r, 'Declined by customer');
end $$;

create or replace function public.staff_confirm_redemption(p_redemption_id uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_s public.staff; v_r public.redemptions; v_lots jsonb;
begin
  select * into v_s from public.staff where user_id = auth.uid() and active;
  if v_s.user_id is null then raise exception 'Staff only'; end if;
  select * into v_r from public.redemptions where id = p_redemption_id for update;
  if v_r.id is null then raise exception 'Redemption not found'; end if;
  if v_s.role in ('store_manager','store_staff') and v_s.showroom_id is distinct from v_r.showroom_id then
    raise exception 'Not your showroom'; end if;
  if v_r.status <> 'code_issued' then return jsonb_build_object('ok', false, 'error', 'Customer has not approved yet'); end if;
  if v_r.code_expires_at < now() then return jsonb_build_object('ok', false, 'error', 'Code expired. Ask the customer to approve again.'); end if;
  if v_r.code_attempts >= 5 then
    perform public._release_redemption(v_r, 'Too many wrong codes');
    return jsonb_build_object('ok', false, 'error', 'Too many wrong codes. Redemption cancelled.');
  end if;
  if extensions.crypt(p_code, v_r.code_hash) <> v_r.code_hash then
    update public.redemptions set code_attempts = code_attempts + 1 where id = v_r.id;
    return jsonb_build_object('ok', false, 'error', 'Wrong code', 'attempts_left', 4 - v_r.code_attempts);
  end if;

  v_lots := public._consume_lots(v_r.customer_id, v_r.grams, false);
  perform public._apply_ledger(v_r.customer_id, 'redemption_debit', -v_r.grams, 'redemption', v_r.id,
                               v_r.redemption_rate_per_g, 'Redeemed ' || v_r.redemption_no, v_r.grams);
  update public.redemptions set status = 'confirmed', confirmed_by = auth.uid(), confirmed_at = now(),
         lots_consumed = v_lots, code_hash = null
   where id = v_r.id;
  perform public._audit('redemption_confirmed', 'redemption', v_r.id::text, jsonb_build_object('lots', v_lots));
  return jsonb_build_object('ok', true, 'redemption_no', v_r.redemption_no, 'credit_inr', v_r.credit_inr,
                            'amount_payable_inr', v_r.amount_payable_inr);
end $$;

create or replace function public.staff_link_pos_invoice(p_redemption_id uuid, p_pos_invoice_no text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_r public.redemptions;
begin
  if not public.is_staff() then raise exception 'Staff only'; end if;
  select * into v_r from public.redemptions where id = p_redemption_id for update;
  if v_r.status <> 'confirmed' then raise exception 'Only confirmed redemptions can be linked'; end if;
  update public.redemptions set pos_invoice_no = trim(p_pos_invoice_no), status = 'invoiced', invoiced_at = now()
   where id = v_r.id;
  perform public._audit('pos_invoice_linked', 'redemption', v_r.id::text, jsonb_build_object('pos', p_pos_invoice_no));
end $$;

create or replace function public.staff_cancel_redemption(p_redemption_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_r public.redemptions;
begin
  if not public.is_staff() then raise exception 'Staff only'; end if;
  select * into v_r from public.redemptions where id = p_redemption_id for update;
  if v_r.status not in ('awaiting_customer','code_issued') then
    raise exception 'Only pending redemptions can be cancelled. Use a reversal for returns.'; end if;
  perform public._release_redemption(v_r, coalesce(p_reason, 'Cancelled by staff'));
  perform public._audit('redemption_cancelled', 'redemption', v_r.id::text, jsonb_build_object('reason', p_reason));
end $$;

-- Jewellery returned after redemption: gold goes back into the original lots (finance/admin).
create or replace function public.reverse_redemption(p_redemption_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_r public.redemptions; e jsonb;
begin
  if not public.has_role('admin','finance') then raise exception 'Finance or admin only'; end if;
  select * into v_r from public.redemptions where id = p_redemption_id for update;
  if v_r.status not in ('confirmed','invoiced') then raise exception 'Redemption is %', v_r.status; end if;
  for e in select * from jsonb_array_elements(v_r.lots_consumed) loop
    update public.gold_lots set grams_remaining = grams_remaining + (e->>'grams')::numeric
     where id = (e->>'lot_id')::uuid;
  end loop;
  perform public._apply_ledger(v_r.customer_id, 'redemption_reversal', v_r.grams, 'redemption', v_r.id,
                               v_r.redemption_rate_per_g, 'Reversal: ' || p_reason);
  update public.redemptions set status = 'reversed', reversed_at = now(), reversal_reason = p_reason, reversed_by = auth.uid()
   where id = v_r.id;
  perform public._audit('redemption_reversed', 'redemption', v_r.id::text, jsonb_build_object('reason', p_reason));
end $$;

-- ================= cash out (gated) =================
create or replace function public.request_cash_out(p_grams numeric, p_bank_account_id uuid) returns public.cash_out_requests
language plpgsql security definer set search_path = '' as $$
declare v_rate public.gold_rates; v public.cash_out_requests; v_g numeric := trunc(p_grams, 4);
begin
  if not (public.setting('cash_out_enabled'))::boolean then
    raise exception 'Cash out is not available. Your gold can be used for jewellery at MDJ showrooms.'; end if;
  if not exists (select 1 from public.customer_bank_accounts where id = p_bank_account_id and customer_id = auth.uid()) then
    raise exception 'Bank account not found'; end if;
  perform 1 from public.customer_balances where customer_id = auth.uid() for update;
  if v_g <= 0 or v_g > public._available_grams(auth.uid()) then raise exception 'Not enough gold'; end if;
  update public.customer_balances set reserved_grams = reserved_grams + v_g where customer_id = auth.uid();
  v_rate := public.current_rate();
  insert into public.cash_out_requests (customer_id, grams, rate_per_g, amount_inr, bank_account_id)
  values (auth.uid(), v_g, v_rate.redemption_rate_per_g, round(v_g * v_rate.redemption_rate_per_g, 2), p_bank_account_id)
  returning * into v;
  return v;
end $$;

create or replace function public.finance_decide_cash_out(p_id uuid, p_approve boolean, p_payout_reference text, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.cash_out_requests;
begin
  if not public.has_role('admin','finance') then raise exception 'Finance or admin only'; end if;
  select * into v from public.cash_out_requests where id = p_id for update;
  if v.status <> 'pending' then raise exception 'Request is %', v.status; end if;
  if p_approve then
    perform public._consume_lots(v.customer_id, v.grams, false);
    perform public._apply_ledger(v.customer_id, 'cash_out_debit', -v.grams, 'cash_out', v.id, v.rate_per_g,
                                 'Cash out ' || coalesce(p_payout_reference, ''), v.grams);
    update public.cash_out_requests set status = 'paid', reviewed_by = auth.uid(), reviewed_at = now(),
           payout_reference = p_payout_reference, note = p_note where id = v.id;
  else
    update public.customer_balances set reserved_grams = greatest(reserved_grams - v.grams, 0) where customer_id = v.customer_id;
    update public.cash_out_requests set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(), note = p_note where id = v.id;
  end if;
  perform public._audit('cash_out_' || case when p_approve then 'paid' else 'rejected' end, 'cash_out', v.id::text, null);
end $$;

-- ================= admin =================
create or replace function public.set_gold_rate(p_buy numeric, p_redemption numeric, p_note text default null)
returns public.gold_rates language plpgsql security definer set search_path = '' as $$
declare v public.gold_rates;
begin
  if not public.has_role('admin','finance') then raise exception 'Finance or admin only'; end if;
  insert into public.gold_rates (buy_rate_per_g, redemption_rate_per_g, note, set_by)
  values (p_buy, p_redemption, p_note, auth.uid()) returning * into v;
  perform public._audit('rate_set', 'gold_rate', v.id::text, to_jsonb(v));
  return v;
end $$;

create or replace function public.set_setting(p_key text, p_value jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_role('admin') then raise exception 'Admin only'; end if;
  update public.app_settings set value = p_value, updated_at = now(), updated_by = auth.uid() where key = p_key;
  if not found then raise exception 'Unknown setting %', p_key; end if;
  perform public._audit('setting_changed', 'setting', p_key, jsonb_build_object('value', p_value));
end $$;

create or replace function public.review_kyc(p_customer_id uuid, p_approve boolean, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_role('admin','kyc_officer') then raise exception 'KYC officer or admin only'; end if;
  update public.customer_kyc set status = case when p_approve then 'verified'::public.kyc_status else 'rejected'::public.kyc_status end,
         reviewed_by = auth.uid(), reviewed_at = now(), rejection_reason = case when p_approve then null else p_reason end
   where customer_id = p_customer_id and status = 'submitted';
  if not found then raise exception 'No submitted KYC for this customer'; end if;
  perform public._audit(case when p_approve then 'kyc_verified' else 'kyc_rejected' end, 'customer', p_customer_id::text,
                        jsonb_build_object('reason', p_reason));
end $$;

create or replace function public.request_adjustment(p_customer_id uuid, p_grams numeric, p_reason text)
returns public.adjustment_requests language plpgsql security definer set search_path = '' as $$
declare v public.adjustment_requests;
begin
  if not public.has_role('admin','finance') then raise exception 'Finance or admin only'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Reason required'; end if;
  insert into public.adjustment_requests (customer_id, grams, reason, requested_by)
  values (p_customer_id, trunc(p_grams, 4), p_reason, auth.uid()) returning * into v;
  perform public._audit('adjustment_requested', 'adjustment', v.id::text, to_jsonb(v));
  return v;
end $$;

create or replace function public.decide_adjustment(p_id uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.adjustment_requests;
begin
  if not public.has_role('admin','finance') then raise exception 'Finance or admin only'; end if;
  select * into v from public.adjustment_requests where id = p_id for update;
  if v.status <> 'pending' then raise exception 'Already decided'; end if;
  if v.requested_by = auth.uid() then raise exception 'A second person must approve this adjustment'; end if;
  if p_approve then
    if v.grams > 0 then
      insert into public.gold_lots (customer_id, source_type, source_id, grams_original, grams_remaining, use_by)
      values (v.customer_id, 'adjustment', v.id, v.grams, v.grams,
              case when public.setting('plan_structure') = '"A1"'::jsonb
                   then current_date + (public.setting('use_by_days'))::int end);
      perform public._apply_ledger(v.customer_id, 'adjustment_credit', v.grams, 'adjustment', v.id, null, v.reason);
    else
      perform public._consume_lots(v.customer_id, -v.grams, true);
      perform public._apply_ledger(v.customer_id, 'adjustment_debit', v.grams, 'adjustment', v.id, null, v.reason);
    end if;
  end if;
  update public.adjustment_requests set status = case when p_approve then 'approved'::public.request_status else 'rejected'::public.request_status end,
         approved_by = case when p_approve then auth.uid() end, decided_at = now() where id = v.id;
  perform public._audit('adjustment_' || case when p_approve then 'approved' else 'rejected' end, 'adjustment', v.id::text, null);
end $$;

-- Daily reconciliation: payments vs ledger vs lots vs balances. Every number should tie out.
create or replace function public.reconciliation(p_date date default (now() at time zone 'Asia/Kolkata')::date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if not public.has_role('admin','finance') then raise exception 'Finance or admin only'; end if;
  select jsonb_build_object(
    'date', p_date,
    'orders_allocated', (select count(*) from public.orders where status = 'allocated' and (allocated_at at time zone 'Asia/Kolkata')::date = p_date),
    'payments_received_inr', (select coalesce(sum(paid_amount_inr),0) from public.orders where status = 'allocated' and (allocated_at at time zone 'Asia/Kolkata')::date = p_date),
    'grams_sold', (select coalesce(sum(grams),0) from public.orders where status = 'allocated' and (allocated_at at time zone 'Asia/Kolkata')::date = p_date),
    'ledger_purchase_grams', (select coalesce(sum(grams),0) from public.gold_ledger where entry_type = 'purchase_credit' and (created_at at time zone 'Asia/Kolkata')::date = p_date),
    'invoices_total_inr', (select coalesce(sum(total_inr),0) from public.invoices where (issued_at at time zone 'Asia/Kolkata')::date = p_date),
    'grams_redeemed', (select coalesce(-sum(grams),0) from public.gold_ledger where entry_type = 'redemption_debit' and (created_at at time zone 'Asia/Kolkata')::date = p_date),
    'redemptions_confirmed_not_invoiced', (select count(*) from public.redemptions where status = 'confirmed'),
    'redemptions_pending', (select count(*) from public.redemptions where status in ('awaiting_customer','code_issued')),
    'total_customer_grams', (select coalesce(sum(grams),0) from public.customer_balances),
    'total_ledger_grams', (select coalesce(sum(grams),0) from public.gold_ledger),
    'total_lot_grams', (select coalesce(sum(grams_remaining),0) from public.gold_lots),
    'expired_lot_grams', (select coalesce(sum(grams_remaining),0) from public.gold_lots where use_by < current_date),
    'balance_mismatches', (select count(*) from public.customer_balances b
                            where b.grams <> coalesce((select sum(l.grams) from public.gold_ledger l where l.customer_id = b.customer_id), 0)
                               or b.grams <> coalesce((select sum(g.grams_remaining) from public.gold_lots g where g.customer_id = b.customer_id), 0)),
    'stuck_payment_pending_over_30m', (select count(*) from public.orders where status = 'payment_pending' and created_at < now() - interval '30 minutes'),
    'refunds_required', (select count(*) from public.orders where failure_reason like '%refund_required%'),
    'unprocessed_webhooks', (select count(*) from public.payment_events where not processed),
    'invalid_signature_webhooks', (select count(*) from public.payment_events where not signature_valid)
  ) into v;
  return v;
end $$;

-- ================= privileges =================
revoke execute on all functions in schema public from public, anon, authenticated;

grant execute on function public.setting(text), public.current_rate() to anon, authenticated;
grant execute on function public.has_role(public.staff_role[]), public.is_staff() to authenticated;
grant execute on function
  public.ensure_customer(), public.accept_terms(text), public.submit_kyc(text,text,text),
  public.create_quote(numeric,numeric), public.create_order(uuid), public.get_my_summary(),
  public.customer_approve_redemption(uuid), public.customer_decline_redemption(uuid),
  public.request_cash_out(numeric,uuid),
  public.staff_find_customer(text), public.staff_create_redemption(uuid,uuid,numeric,text,numeric,numeric,numeric,numeric),
  public.staff_confirm_redemption(uuid,text), public.staff_link_pos_invoice(uuid,text), public.staff_cancel_redemption(uuid,text),
  public.reverse_redemption(uuid,text), public.finance_decide_cash_out(uuid,boolean,text,text),
  public.set_gold_rate(numeric,numeric,text), public.set_setting(text,jsonb), public.review_kyc(uuid,boolean,text),
  public.request_adjustment(uuid,numeric,text), public.decide_adjustment(uuid,boolean), public.reconciliation(date)
to authenticated;
grant execute on function public.confirm_payment(text,text,bigint), public.mark_order_failed(text,text) to service_role;

alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
