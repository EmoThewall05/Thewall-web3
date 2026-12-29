-- Per-wallet TOTP secrets. Browser clients never read this table.
-- Access is service-role only through /api/auth/totp after a wallet signature.

create table if not exists public.wallet_totp_secrets (
  wallet_address text primary key,
  secret_ciphertext text not null,
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint wallet_totp_secrets_wallet_format
    check (
      wallet_address ~ '^0x[a-f0-9]{40}$'
      or wallet_address ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'
    )
);

alter table public.wallet_totp_secrets enable row level security;
alter table public.wallet_totp_secrets force row level security;

revoke all on table public.wallet_totp_secrets from public, anon, authenticated;
grant select, insert, update, delete on table public.wallet_totp_secrets to service_role;
