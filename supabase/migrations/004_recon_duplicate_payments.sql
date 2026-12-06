-- Count duplicate captured payments (logged in audit_log by confirm_payment) as refunds required.
do $$ declare d text; begin
  d := pg_get_functiondef('public.reconciliation(date)'::regprocedure);
  d := replace(d, $r$(select count(*) from public.orders where failure_reason like '%refund_required%')$r$,
    $r$((select count(*) from public.orders where failure_reason like '%refund_required%') + (select count(*) from public.audit_log where action = 'duplicate_payment'))$r$);
  execute d;
end $$;
