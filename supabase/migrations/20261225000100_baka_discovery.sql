begin;

create table public.baka_catalog (
  owner_id uuid not null references auth.users on delete cascade,
  id integer not null,
  title text not null,
  kind text not null check (kind in ('manga','manhwa')),
  rating text not null,
  tags text[] not null,
  cover text,
  mu text,
  chapters numeric check (chapters >= 0),
  popularity integer,
  primary key (owner_id,id)
);
create index baka_catalog_mu on public.baka_catalog(owner_id,mu) where mu is not null;
create index baka_catalog_tags on public.baka_catalog using gin(tags);
create index baka_catalog_browse on public.baka_catalog(owner_id,(rating in ('safe','suggestive')),popularity,id);
create table public.baka_tag_options (
  owner_id uuid not null references auth.users on delete cascade,
  adult boolean not null,
  tag text not null,
  primary key(owner_id,adult,tag)
);
alter table public.baka_tag_options enable row level security;
revoke all on public.baka_tag_options from public, anon, authenticated;
grant select on public.baka_tag_options to authenticated;
create policy read_tag_options on public.baka_tag_options for select to authenticated using (owner_id=(select auth.uid()));
alter table public.baka_catalog enable row level security;
revoke all on public.baka_catalog from public, anon, authenticated;
grant select on public.baka_catalog to authenticated;
create policy read_catalog on public.baka_catalog for select to authenticated using (owner_id=(select auth.uid()));

alter table public.reading_tracker add column mangabaka_id integer;
create unique index tracker_baka_identity on public.reading_tracker(user_id,mangabaka_id);
grant insert(mangabaka_id) on public.reading_tracker to authenticated;
grant select(mangabaka_id) on public.reading_tracker to service_role;
update public.reading_tracker r set mangabaka_id=s.external_id::integer
from public.tracker_source_ids s
where s.entry_id=r.id and s.provider='mangabaka' and s.external_id ~ '^[1-9][0-9]{0,8}$'
and not exists (select 1 from public.tracker_source_ids other join public.reading_tracker t on t.id=other.entry_id
where t.user_id=r.user_id and other.provider=s.provider and other.external_id=s.external_id and other.entry_id<>r.id);

create table public.baka_dismissals (
  user_id uuid not null references auth.users on delete cascade,
  series_id integer not null,
  primary key(user_id,series_id)
);
alter table public.baka_dismissals enable row level security;
revoke all on public.baka_dismissals from public, anon, authenticated;
grant select,insert,delete on public.baka_dismissals to authenticated;
create policy own_dismissals on public.baka_dismissals to authenticated
using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));

create function public.baka_matches() returns table(entry_id uuid,series_id integer)
language sql stable security invoker set search_path='' as $$
  with identities as materialized (
    select r.id, r.user_id, coalesce(r.mangabaka_id, case when s.external_id ~ '^[1-9][0-9]{0,8}$'
      then s.external_id::integer end) as baka,
      case when r.mangabaka_id is null and s.external_id is null then r.mangaupdates_id end as mu
    from public.reading_tracker r left join public.tracker_source_ids s
      on s.entry_id=r.id and s.provider='mangabaka'
  )
  select i.id,b.id from identities i join public.baka_catalog b on b.owner_id=i.user_id and b.id=i.baka
  union all
  select i.id,b.id from identities i join public.baka_catalog b on b.owner_id=i.user_id and b.mu=i.mu;
$$;
revoke all on function public.baka_matches() from public,anon;
grant execute on function public.baka_matches() to authenticated;

create function public.baka_discover(search_text text, selected_tags text[], adult boolean, recommend boolean, page_number integer)
returns setof public.baka_catalog language sql stable security invoker set search_path='' as $$
  with owned as materialized (
    select distinct series_id as id from public.baka_matches()
  ), affinity as (
    select tag,sum(weight) as score from (
      select unnest(c.tags) as tag,1 as weight from owned o join public.baka_catalog c on c.id=o.id where recommend
      union all
      select unnest(c.tags),-2 from public.baka_catalog c join public.baka_dismissals d on d.user_id=c.owner_id and d.series_id=c.id where recommend
    ) signals group by tag
  ), profile as materialized (select jsonb_object_agg(tag,score) as weights from affinity)
  , candidates as materialized (
    select c.* from public.baka_catalog c
    where c.owner_id=(select auth.uid()) and (c.rating in ('safe','suggestive'))=(not adult)
      and (not adult or c.rating in ('erotica','pornographic'))
      and (cardinality(selected_tags)=0 or c.tags @> selected_tags)
      and (search_text='' or strpos(lower(c.title),lower(search_text))>0)
      and not exists(select from owned o where o.id=c.id)
      and (not recommend or not exists(select from public.baka_dismissals d where d.series_id=c.id))
    order by c.popularity nulls last,c.id
    limit case when recommend then 2401 else 25 end
    offset case when recommend then (greatest(page_number,0)::bigint/100)*2400 else greatest(page_number,0)::bigint*24 end
  )
  select c.* from candidates c cross join profile
  order by case when recommend then c.id=(select boundary.id from candidates boundary
    order by boundary.popularity nulls last,boundary.id limit 1 offset 2400) end asc,
    case when recommend and weights is not null then coalesce((select sum((weights->>tag)::integer) from unnest(c.tags) tag),0)/sqrt(greatest(cardinality(c.tags),1)) end desc,
    c.popularity nulls last,c.id
  limit 25 offset case when recommend then (greatest(page_number,0)%100)*24 else 0 end;
$$;
create function public.baka_tags(adult boolean) returns setof text
language sql stable security invoker set search_path='' as $$
  select t.tag from public.baka_tag_options t where t.adult=$1 order by t.tag;
$$;
revoke all on function public.baka_discover(text,text[],boolean,boolean,integer),public.baka_tags(boolean) from public, anon;
grant execute on function public.baka_discover(text,text[],boolean,boolean,integer),public.baka_tags(boolean) to authenticated;
create function public.baka_library() returns table(entry_id uuid,title text,cover text,chapters numeric,rating text)
language sql stable security invoker set search_path='' as $$
  select distinct on (m.entry_id) m.entry_id,c.title,c.cover,c.chapters,c.rating
  from public.baka_matches() m join public.baka_catalog c on c.id=m.series_id and c.owner_id=(select auth.uid())
  order by m.entry_id,c.id;
$$;
revoke all on function public.baka_library() from public,anon;
grant execute on function public.baka_library() to authenticated;
commit;
