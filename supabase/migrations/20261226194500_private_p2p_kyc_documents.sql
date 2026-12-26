-- Make owner KYC ID documents and selfies private.
-- Browser clients must use server-issued signed upload/read URLs.
-- submit_owner_kyc is intentionally unchanged.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'p2p-kyc-documents',
  'p2p-kyc-documents',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
)
on conflict (id) do update
set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Drop any existing anon/authenticated policies for this bucket so public
-- URLs and direct client uploads/downloads cannot reach KYC objects.
do $$
declare
  pol record;
begin
  for pol in
    select policyname
    from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and (
        coalesce(qual, '') ilike '%p2p-kyc-documents%'
        or coalesce(with_check, '') ilike '%p2p-kyc-documents%'
      )
  loop
    execute format('drop policy if exists %I on storage.objects', pol.policyname);
  end loop;
end $$;
