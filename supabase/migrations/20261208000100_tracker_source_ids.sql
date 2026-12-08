begin;

create table public.tracker_source_ids (
  entry_id uuid not null references public.reading_tracker(id) on delete cascade,
  provider text not null,
  external_id text not null check (external_id <> ''),
  primary key (entry_id, provider)
);
alter table public.tracker_source_ids enable row level security;
revoke all on public.tracker_source_ids from public, anon, authenticated;
grant select on public.tracker_source_ids to authenticated;
create policy read_own_source_ids on public.tracker_source_ids for select to authenticated
using (exists (select 1 from public.reading_tracker t where t.id = entry_id and t.user_id = (select auth.uid())));
grant select, insert, update on public.tracker_source_ids to service_role;
grant select (manual_title) on public.reading_tracker to service_role;

create extension if not exists pg_net;
create function public.dispatch_tracker_lookup() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  endpoint text;
  token text;
begin
  select decrypted_secret into endpoint from vault.decrypted_secrets where name = 'tracker_actions_dispatch_url';
  select decrypted_secret into token from vault.decrypted_secrets where name = 'tracker_actions_token';
  if endpoint ~ '^https://api\.github\.com/repos/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/actions/workflows/lookup-added.yml/dispatches$'
     and token is not null then
    perform net.http_post(url := endpoint,
      headers := jsonb_build_object('Authorization','Bearer ' || token,'Content-Type','application/json'),
      body := jsonb_build_object('ref','main','inputs',jsonb_build_object('entry_id',new.id::text)));
  end if;
  return new;
end;
$$;
revoke all on function public.dispatch_tracker_lookup() from public, anon, authenticated;
create trigger lookup_new_reading_entry after insert on public.reading_tracker
for each row execute function public.dispatch_tracker_lookup();
commit;
