-- Apply AFTER the new /api/p2p-owner code is deployed.
-- The current live manage page still calls these RPCs with the anon key.
-- Applying this migration first will break owner join-request and trade decisions.
--
-- Owner RPCs stay SECURITY DEFINER. Browser roles lose EXECUTE.
-- The server calls them with the service role after a signed wallet challenge.

revoke execute on function public.owner_get_join_requests(uuid, text) from public, anon, authenticated;
revoke execute on function public.owner_respond_join_request(uuid, text, boolean) from public, anon, authenticated;
revoke execute on function public.owner_decide_p2p_transaction(uuid, text, boolean) from public, anon, authenticated;

grant execute on function public.owner_get_join_requests(uuid, text) to service_role;
grant execute on function public.owner_respond_join_request(uuid, text, boolean) to service_role;
grant execute on function public.owner_decide_p2p_transaction(uuid, text, boolean) to service_role;
