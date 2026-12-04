begin;

alter table public.reading_tracker
  drop constraint reading_tracker_pkey,
  alter column series_id drop not null,
  add column id uuid not null default gen_random_uuid(),
  add column manual_title text,
  add column created_at timestamptz,
  add column last_read_at timestamptz,
  add column last_updated_when_last_read timestamptz,
  add column manual_latest_chapter numeric,
  add column manual_latest_checked_at timestamptz;

alter table public.reading_tracker rename column series_id to mangaupdates_id;

alter table public.reading_tracker
  alter column created_at set default now(),
  add primary key (id),
  add constraint reading_tracker_user_mangaupdates_key unique (user_id, mangaupdates_id),
  add constraint reading_tracker_title_required
    check (mangaupdates_id is not null or nullif(btrim(manual_title), '') is not null),
  add constraint reading_tracker_valid_read_snapshot
    check (last_updated_when_last_read is null or
      (last_read_at is not null and last_updated_when_last_read <= last_read_at)),
  add constraint reading_tracker_valid_manual_latest_chapter
    check (manual_latest_chapter >= 0 and manual_latest_chapter < 'Infinity'::numeric),
  add constraint reading_tracker_valid_manual_check_time
    check (manual_latest_checked_at is null or manual_latest_chapter is not null);

grant insert (mangaupdates_id, manual_title, last_read_at, last_updated_when_last_read,
              manual_latest_chapter, manual_latest_checked_at),
      update (mangaupdates_id, manual_title, last_read_at, last_updated_when_last_read,
              manual_latest_chapter, manual_latest_checked_at)
on public.reading_tracker to authenticated;

commit;
