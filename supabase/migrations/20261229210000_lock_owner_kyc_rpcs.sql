-- Apply AFTER the new KYC routes and KYC page are deployed.
-- The current live KYC page still calls get_owner_kyc_status and submit_owner_kyc
-- with the anon key. Applying this migration first will break owner KYC submit
-- and status checks on the live site.
--
-- Browser roles lose EXECUTE. The server calls these RPCs with the service role
-- after a signed wallet session. owner_decide_p2p_transaction is unchanged, so
-- unverified owner decisions still fail silently.

revoke execute on function public.submit_owner_kyc(text, text, text, text, text, text) from public, anon, authenticated;
revoke execute on function public.get_owner_kyc_status(text) from public, anon, authenticated;

grant execute on function public.submit_owner_kyc(text, text, text, text, text, text) to service_role;
grant execute on function public.get_owner_kyc_status(text) to service_role;
