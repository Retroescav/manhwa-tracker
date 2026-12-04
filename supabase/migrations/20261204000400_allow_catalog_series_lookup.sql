begin;

grant select (id, user_id, mangaupdates_id)
on public.reading_tracker to service_role;

commit;
