-- Apply AFTER the new approval and broadcast code is deployed.
-- The current live approve page and withdraw flow still approve with only a txId.
-- Applying this migration first is safe for the table shape, but the new code
-- must be live before clients are expected to sign. Keep deploy-then-migrate order.
--
-- Store the hash of the exact payload that was approved. Browser roles lose
-- direct access to transaction_approvals. Approvals stay short-lived.

alter table public.transaction_approvals
  add column if not exists payload_hash text;

alter table public.transaction_approvals
  alter column expires_at set default (now() + interval '2 minutes');

revoke all on table public.transaction_approvals from anon, authenticated;
