-- Apply AFTER the new proof and transaction routes are deployed.
-- The current live transaction page still reads p2p_transactions with the anon key.
-- Applying this migration first will make that page show "Transaction not found".
--
-- Drop the world-readable SELECT policy. Browser roles lose direct table reads.
-- Buyer, seller, and community-owner access goes through authenticated server routes.

drop policy if exists "Parties can view their own transaction" on public.p2p_transactions;

revoke select on table public.p2p_transactions from anon, authenticated;
