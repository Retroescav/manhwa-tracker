begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('mangaupdates-catalog', 'mangaupdates-catalog', false, 1048576, array['application/json']);

create policy read_own_mangaupdates_catalog
on storage.objects for select to authenticated
using (
  bucket_id = 'mangaupdates-catalog'
  and name = (select auth.uid())::text || '/catalog.json'
);

commit;
