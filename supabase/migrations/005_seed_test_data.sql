-- TEST ONLY: placeholder showrooms and a demo rate (already applied). Demo staff/customer users were
-- created separately; remove them before any production use.
insert into public.showrooms (code, name, city, address, redemption_enabled) values
 ('KOL1','[MDJ Kolkata Showroom 1 - name pending]','Kolkata','[address pending]', true),
 ('KOL2','[MDJ Kolkata Showroom 2 - name pending]','Kolkata','[address pending]', false),
 ('DEL1','[MDJ Delhi Showroom 1 - name pending]','Delhi','[address pending]', false),
 ('DEL2','[MDJ Delhi Showroom 2 - name pending]','Delhi','[address pending]', false);
insert into public.gold_rates (buy_rate_per_g, redemption_rate_per_g, note, source)
values (12850, 12420, 'DEMO rate for testing only', 'demo');
