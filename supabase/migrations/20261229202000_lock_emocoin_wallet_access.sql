-- Apply AFTER the new EmoCoin claim, premium, and referral code is deployed.
-- The current live UI still reads balances and claims without a wallet session.
-- Applying this migration first does not break the current API by itself, because
-- those routes use the service role, but the new UI must be live before clients
-- are expected to sign. Keep the same deploy-then-migrate order as the other
-- wallet-proof changes.
--
-- There is no dedicated claim/premium/referral RPC. wallet_emo_coins and
-- wallet_referrals are already RLS-enabled with no anon policies. Revoke the
-- leftover table grants, and stop anon/authenticated from calling the related
-- free-transaction RPC, which trusts a claimed wallet address.

revoke all on table public.wallet_emo_coins from anon, authenticated;
revoke all on table public.wallet_referrals from anon, authenticated;

revoke execute on function public.check_and_consume_free_tx(text, numeric) from public, anon, authenticated;
grant execute on function public.check_and_consume_free_tx(text, numeric) to service_role;
