begin;

create table public.reading_tracker (
  user_id uuid not null references auth.users(id) on delete cascade,
  series_id text not null check (series_id ~ '^[1-9][0-9]*$'),
  last_read_chapter numeric not null default 0
    check (last_read_chapter >= 0 and last_read_chapter < 'Infinity'::numeric),
  reading_url text,
  updated_at timestamptz not null default now(),
  primary key (user_id, series_id)
);

create function public.stamp_reading_tracker() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := statement_timestamp();
  return new;
end;
$$;

create trigger stamp_reading_tracker before insert or update on public.reading_tracker
for each row execute function public.stamp_reading_tracker();

alter table public.reading_tracker enable row level security;
revoke all on public.reading_tracker from public, anon, authenticated;
grant select, delete on public.reading_tracker to authenticated;
grant insert (user_id, series_id, last_read_chapter, reading_url),
      update (last_read_chapter, reading_url) on public.reading_tracker to authenticated;

create policy own_reading_entries on public.reading_tracker
for all to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

commit;
