begin;

create table public.tracker_source_snapshots (
  entry_id uuid not null references public.reading_tracker(id) on delete cascade,
  provider text not null,
  external_id text not null,
  title text not null,
  cover text,
  highest_chapter numeric check (highest_chapter >= 0),
  release_chapter numeric check (release_chapter >= 0),
  released_at timestamptz,
  metadata_updated_at timestamptz,
  fetched_at timestamptz not null default statement_timestamp(),
  primary key (entry_id, provider),
  check ((release_chapter is null) = (released_at is null))
);
alter table public.tracker_source_snapshots enable row level security;
revoke all on public.tracker_source_snapshots from public, anon, authenticated;
grant select on public.tracker_source_snapshots to authenticated;
create policy read_own_snapshots on public.tracker_source_snapshots for select to authenticated
using (exists (select 1 from public.reading_tracker t where t.id = entry_id and t.user_id = (select auth.uid())));
grant select, insert, update on public.tracker_source_snapshots to service_role;

create function public.stamp_source_snapshot() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.fetched_at := statement_timestamp();
  return new;
end;
$$;
create trigger stamp_source_snapshot before insert or update on public.tracker_source_snapshots
for each row execute function public.stamp_source_snapshot();
commit;
