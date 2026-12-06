-- MDJ Digital Gold : core schema (TEST DATA ONLY)
-- Money in rupees as numeric(14,2); gold in grams as numeric(14,4) (0.1 mg precision).
-- Supports both A1 (Gold Purchase Plan, use-by per purchase lot) and A2 (custody + buy-back)
-- via app_settings.plan_structure. Business rules live in SECURITY DEFINER functions (002).

create extension if not exists pgcrypto with schema extensions;

-- ---------- enums ----------
create type public.staff_role as enum ('admin','finance','kyc_officer','store_manager','store_staff');
create type public.kyc_status as enum ('not_started','submitted','verified','rejected');
create type public.quote_status as enum ('active','used','expired');
create type public.order_status as enum ('payment_pending','paid','allocated','failed','expired','refunded');
create type public.ledger_type as enum ('purchase_credit','redemption_debit','redemption_reversal','cash_out_debit','adjustment_credit','adjustment_debit');
create type public.redemption_status as enum ('awaiting_customer','code_issued','confirmed','invoiced','cancelled','reversed');
create type public.request_status as enum ('pending','approved','rejected','paid','cancelled');

-- ---------- settings ----------
create table public.app_settings (
  key text primary key,
  value jsonb not null,
  description text,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);

insert into public.app_settings (key, value, description) values
 ('plan_structure',            '"A1"',  'A1 = Gold Purchase Plan (use-by per purchase). A2 = custody + buy-back. Pending counsel.'),
 ('use_by_days',               '365',   'A1 only: days within which each purchase must be used for jewellery'),
 ('price_lock_seconds',        '300',   'Quote validity (5 minutes)'),
 ('min_purchase_inr',          '100',   'Minimum single purchase in rupees (incl. GST)'),
 ('max_purchase_inr',          '200000','Maximum single purchase in rupees (incl. GST)'),
 ('gst_pct',                   '3',     'GST % on gold value'),
 ('require_kyc_for_purchase',  'true',  'Block purchases until KYC is verified'),
 ('cash_out_enabled',          'false', 'Cash sell-back. OFF until written counsel opinion'),
 ('purchases_paused',          'false', 'Incident switch: pause all new purchases'),
 ('redemptions_paused',        'false', 'Incident switch: pause all redemptions'),
 ('redemption_code_minutes',   '10',    'Validity of the customer approval code at the counter'),
 ('test_mode',                 'true',  'TEST environment. No real money.');

-- ---------- showrooms & staff ----------
create table public.showrooms (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  name text not null,
  city text not null,
  address text,
  phone text,
  redemption_enabled boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  role public.staff_role not null,
  showroom_id uuid references public.showrooms(id),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- ---------- customers ----------
create table public.customers (
  id uuid primary key references auth.users(id) on delete cascade,
  customer_no text unique not null default ('MDJG' || lpad((floor(random()*100000000))::bigint::text, 8, '0')),
  phone text unique,
  full_name text,
  email text,
  date_of_birth date,
  gender text check (gender in ('female','male','other','prefer_not')),
  address_line1 text,
  address_line2 text,
  city text,
  state text,
  pincode text check (pincode ~ '^[0-9]{6}$'),
  mdj_customer_code text,            -- existing MDJ POS/CRM code, if any
  preferred_showroom_id uuid references public.showrooms(id),
  anniversary date,
  marketing_consent boolean not null default false,
  terms_accepted_at timestamptz,
  terms_version text,
  status text not null default 'active' check (status in ('active','frozen','closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.customer_kyc (
  customer_id uuid primary key references public.customers(id) on delete cascade,
  pan_number text check (pan_number ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  name_on_pan text,
  aadhaar_last4 text check (aadhaar_last4 ~ '^[0-9]{4}$'),
  status public.kyc_status not null default 'not_started',
  submitted_at timestamptz,
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  rejection_reason text,
  document_paths text[] not null default '{}'
);

create table public.customer_nominees (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  full_name text not null,
  relationship text not null,
  date_of_birth date,
  phone text,
  share_pct numeric(5,2) not null default 100 check (share_pct > 0 and share_pct <= 100),
  created_at timestamptz not null default now()
);

create table public.customer_bank_accounts (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  account_holder text not null,
  account_number text not null check (account_number ~ '^[0-9]{6,18}$'),
  ifsc text not null check (ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  bank_name text,
  is_primary boolean not null default true,
  verified boolean not null default false,
  created_at timestamptz not null default now()
);

-- ---------- rates ----------
create table public.gold_rates (
  id uuid primary key default gen_random_uuid(),
  purity text not null default '24K 999',
  buy_rate_per_g numeric(14,2) not null check (buy_rate_per_g > 0),        -- customer buys at (excl. GST)
  redemption_rate_per_g numeric(14,2) not null check (redemption_rate_per_g > 0), -- credit at showroom
  effective_from timestamptz not null default now(),
  source text not null default 'manual',
  note text,
  set_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  check (redemption_rate_per_g <= buy_rate_per_g)
);
create index on public.gold_rates (effective_from desc);

-- ---------- quotes & orders ----------
create table public.price_quotes (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id),
  rate_id uuid not null references public.gold_rates(id),
  buy_rate_per_g numeric(14,2) not null,
  gst_pct numeric(5,2) not null,
  gold_value_inr numeric(14,2) not null,
  gst_inr numeric(14,2) not null,
  total_inr numeric(14,2) not null,
  grams numeric(14,4) not null check (grams > 0),
  expires_at timestamptz not null,
  status public.quote_status not null default 'active',
  created_at timestamptz not null default now()
);
create index on public.price_quotes (customer_id, created_at desc);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  order_no text unique not null,
  customer_id uuid not null references public.customers(id),
  quote_id uuid not null unique references public.price_quotes(id),
  buy_rate_per_g numeric(14,2) not null,
  gold_value_inr numeric(14,2) not null,
  gst_inr numeric(14,2) not null,
  total_inr numeric(14,2) not null,
  grams numeric(14,4) not null,
  status public.order_status not null default 'payment_pending',
  gateway text not null default 'razorpay',
  gateway_order_id text unique,
  gateway_payment_id text unique,
  paid_amount_inr numeric(14,2),
  paid_at timestamptz,
  allocated_at timestamptz,
  failure_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.orders (customer_id, created_at desc);
create index on public.orders (status);

create table public.payment_events (
  id bigint generated always as identity primary key,
  gateway text not null,
  event_id text not null,
  event_type text not null,
  gateway_order_id text,
  gateway_payment_id text,
  payload jsonb not null,
  signature_valid boolean not null,
  processed boolean not null default false,
  process_result text,
  received_at timestamptz not null default now(),
  unique (gateway, event_id)
);

-- ---------- gold holdings ----------
-- One lot per allocated purchase. A1: each lot has a use-by date; redemptions consume FIFO.
create table public.gold_lots (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id),
  source_type text not null check (source_type in ('order','reversal','adjustment')),
  source_id uuid not null,
  grams_original numeric(14,4) not null check (grams_original > 0),
  grams_remaining numeric(14,4) not null check (grams_remaining >= 0),
  rate_per_g numeric(14,2),
  use_by date,                       -- null under A2
  created_at timestamptz not null default now(),
  unique (source_type, source_id),
  check (grams_remaining <= grams_original)
);
create index on public.gold_lots (customer_id, created_at);

create table public.customer_balances (
  customer_id uuid primary key references public.customers(id) on delete cascade,
  grams numeric(14,4) not null default 0 check (grams >= 0),
  reserved_grams numeric(14,4) not null default 0 check (reserved_grams >= 0),
  updated_at timestamptz not null default now(),
  check (reserved_grams <= grams)
);

-- Append-only ledger. Every change to a balance has exactly one row here.
create table public.gold_ledger (
  id bigint generated always as identity primary key,
  customer_id uuid not null references public.customers(id),
  entry_type public.ledger_type not null,
  grams numeric(14,4) not null check (grams <> 0),   -- signed
  balance_after numeric(14,4) not null,
  rate_per_g numeric(14,2),
  value_inr numeric(14,2),
  ref_type text not null,
  ref_id uuid not null,
  note text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique (ref_type, ref_id, entry_type)               -- idempotency: one credit per order etc.
);
create index on public.gold_ledger (customer_id, created_at desc);

-- ---------- invoices ----------
create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  invoice_no text unique not null,
  invoice_type text not null check (invoice_type in ('gold_purchase','advance_receipt')),
  customer_id uuid not null references public.customers(id),
  order_id uuid unique references public.orders(id),
  grams numeric(14,4) not null,
  rate_per_g numeric(14,2) not null,
  taxable_value_inr numeric(14,2) not null,
  cgst_inr numeric(14,2) not null,
  sgst_inr numeric(14,2) not null,
  igst_inr numeric(14,2) not null default 0,
  total_inr numeric(14,2) not null,
  issued_at timestamptz not null default now(),
  pdf_path text
);

-- ---------- redemptions ----------
create table public.redemptions (
  id uuid primary key default gen_random_uuid(),
  redemption_no text unique not null,
  customer_id uuid not null references public.customers(id),
  showroom_id uuid not null references public.showrooms(id),
  grams numeric(14,4) not null check (grams > 0),
  redemption_rate_per_g numeric(14,2) not null,
  credit_inr numeric(14,2) not null,
  -- jewellery invoice breakdown (priced separately in POS)
  item_description text not null,
  jewellery_gold_value_inr numeric(14,2) not null default 0,
  making_charges_inr numeric(14,2) not null default 0,
  stone_charges_inr numeric(14,2) not null default 0,
  jewellery_tax_inr numeric(14,2) not null default 0,
  jewellery_total_inr numeric(14,2) not null,
  amount_payable_inr numeric(14,2) not null,          -- jewellery_total - credit (>= 0)
  status public.redemption_status not null default 'awaiting_customer',
  code_hash text,
  code_expires_at timestamptz,
  code_attempts int not null default 0,
  pos_invoice_no text unique,
  created_by uuid not null references auth.users(id),
  customer_approved_at timestamptz,
  confirmed_by uuid references auth.users(id),
  confirmed_at timestamptz,
  invoiced_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text,
  reversed_at timestamptz,
  reversal_reason text,
  reversed_by uuid references auth.users(id),
  lots_consumed jsonb,
  created_at timestamptz not null default now(),
  check (credit_inr <= jewellery_total_inr)
);
create index on public.redemptions (customer_id, created_at desc);
create index on public.redemptions (showroom_id, status);

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id),
  showroom_id uuid not null references public.showrooms(id),
  preferred_at timestamptz not null,
  purpose text not null default 'redemption',
  notes text,
  status text not null default 'requested' check (status in ('requested','confirmed','visited','no_show','cancelled')),
  created_at timestamptz not null default now()
);

-- ---------- cash out (OFF by default) ----------
create table public.cash_out_requests (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id),
  grams numeric(14,4) not null check (grams > 0),
  rate_per_g numeric(14,2) not null,
  amount_inr numeric(14,2) not null,
  bank_account_id uuid not null references public.customer_bank_accounts(id),
  status public.request_status not null default 'pending',
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  payout_reference text,
  note text,
  created_at timestamptz not null default now()
);

-- ---------- adjustments (maker-checker) ----------
create table public.adjustment_requests (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id),
  grams numeric(14,4) not null check (grams <> 0),  -- signed
  reason text not null,
  requested_by uuid not null references auth.users(id),
  approved_by uuid references auth.users(id),
  status public.request_status not null default 'pending',
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  check (approved_by is null or approved_by <> requested_by)
);

-- ---------- complaints ----------
create table public.complaints (
  id uuid primary key default gen_random_uuid(),
  ticket_no text unique not null default ('CMP' || to_char(now(),'YYMMDD') || lpad((floor(random()*100000))::int::text,5,'0')),
  customer_id uuid not null references public.customers(id),
  category text not null check (category in ('payment','balance','redemption','kyc','cash_out','other')),
  message text not null,
  status text not null default 'open' check (status in ('open','in_progress','resolved','escalated','closed')),
  assigned_to uuid references auth.users(id),
  resolution text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- audit ----------
create table public.audit_log (
  id bigint generated always as identity primary key,
  actor uuid,
  action text not null,
  entity text not null,
  entity_id text,
  data jsonb,
  created_at timestamptz not null default now()
);
create index on public.audit_log (entity, entity_id);

-- ---------- number sequences ----------
create sequence public.order_seq;
create sequence public.invoice_seq;
create sequence public.redemption_seq;
