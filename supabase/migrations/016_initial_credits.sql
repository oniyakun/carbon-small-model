-- Only new visitors receive this balance. Existing balances and ledger entries stay intact.
alter table public.devices alter column credits set default 20;
