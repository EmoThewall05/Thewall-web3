-- Apply AFTER the gas-sponsorship session check is deployed.
-- The new /api/send route writes sponsor attempts here. If this table is not
-- present yet, the route falls back to in-memory limits so gasless sends keep
-- working between deploy and this migration.

create table if not exists public.gas_sponsor_hits (
  id bigint generated always as identity primary key,
  wallet text not null,
  ip text not null,
  action text not null,
  created_at timestamptz not null default now()
);

create index if not exists gas_sponsor_hits_wallet_created_idx
  on public.gas_sponsor_hits (wallet, created_at desc);

create index if not exists gas_sponsor_hits_ip_created_idx
  on public.gas_sponsor_hits (ip, created_at desc);

alter table public.gas_sponsor_hits enable row level security;

revoke all on table public.gas_sponsor_hits from anon, authenticated;
grant select, insert, delete on table public.gas_sponsor_hits to service_role;
grant usage, select on sequence public.gas_sponsor_hits_id_seq to service_role;
