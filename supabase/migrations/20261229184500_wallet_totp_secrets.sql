-- Per-wallet TOTP secrets. Browser clients never read these tables.
-- Access is service-role only through /api/auth/totp after a wallet signature.

create table if not exists public.wallet_totp_secrets (
  wallet_address text primary key,
  secret_ciphertext text,
  confirmed_at timestamptz,
  pending_ciphertext text,
  pending_created_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint wallet_totp_secrets_wallet_format
    check (
      wallet_address ~ '^0x[a-f0-9]{40}$'
      or wallet_address ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'
    )
);

create table if not exists public.wallet_totp_used_challenges (
  nonce text primary key,
  wallet_address text not null,
  action text not null,
  expires_at timestamptz not null,
  used_at timestamptz not null default now()
);

create index if not exists wallet_totp_used_challenges_expires_at_idx
  on public.wallet_totp_used_challenges (expires_at);

alter table public.wallet_totp_secrets enable row level security;
alter table public.wallet_totp_secrets force row level security;
alter table public.wallet_totp_used_challenges enable row level security;
alter table public.wallet_totp_used_challenges force row level security;

revoke all on table public.wallet_totp_secrets from public, anon, authenticated;
revoke all on table public.wallet_totp_used_challenges from public, anon, authenticated;
grant select, insert, update, delete on table public.wallet_totp_secrets to service_role;
grant select, insert, update, delete on table public.wallet_totp_used_challenges to service_role;
