"""Convert an official MangaBaka v2 SQLite dump into an atomic psql import."""
import argparse
import json
import re
import sqlite3
from pathlib import Path
from uuid import UUID

QUERY = """
select s.id, s.type kind, s.content_rating rating, s.total_chapters chapters,
  replace(replace(s.cover_url_template,'{width}','280'),'{format}','jpg') cover,
  (select title from series_titles where series_id=s.id
   order by (language='en') desc,is_primary desc,position limit 1) title,
  (select json_group_array(name) from (select distinct t.name from series_tags st
   join tags t on t.id=st.tag_id where st.series_id=s.id order by t.name)) tags,
  (select id from series_sources where provider='manga_updates' and series_id=s.id) slug,
  stats.popularity_global_current popularity
from series s left join series_stats stats on stats.series_id=s.id
where s.type in ('manhwa','manga') order by s.id
"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dump", type=Path)
    parser.add_argument("owner", type=UUID)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    with sqlite3.connect(args.dump.resolve().as_uri() + "?mode=ro", uri=True) as db:
        db.row_factory = sqlite3.Row
        rows = db.execute(QUERY)
        with args.output.open("x", encoding="utf-8") as out:
            out.write("\\set ON_ERROR_STOP on\nBEGIN;\nSET LOCAL standard_conforming_strings=on;\n")
            out.write("CREATE TEMP TABLE batch (LIKE public.baka_catalog INCLUDING CONSTRAINTS) ON COMMIT DROP;\n")
            count = 0
            for record in rows:
                row = dict(record, owner_id=str(args.owner))
                slug = row.pop("slug")
                row["mu"] = str(int(slug, 36)) if slug and re.fullmatch("[0-9a-z]{1,7}", slug, re.I) else None
                row["tags"] = json.loads(row["tags"])
                if not row["title"]:
                    raise ValueError(f"Missing title for {row['id']}")
                if count % 500 == 0:
                    batch = []
                batch.append(row)
                count += 1
                if len(batch) == 500:
                    write_batch(out, batch)
            if not count:
                raise ValueError("Empty catalog; no import generated")
            if len(batch) < 500:
                write_batch(out, batch)
            out.write("CREATE UNIQUE INDEX ON batch(id); ANALYZE batch;\n")
            out.write("LOCK TABLE public.baka_catalog IN SHARE ROW EXCLUSIVE MODE;\n")
            out.write(f"DELETE FROM public.baka_catalog c WHERE owner_id='{args.owner}' "
                      "AND NOT EXISTS (SELECT FROM batch b WHERE b.id=c.id);\n")
            fields = "title,kind,rating,tags,cover,mu,chapters,popularity".split(",")
            columns = ",".join(fields)
            incoming = ",".join("excluded." + field for field in fields)
            existing = ",".join("c." + field for field in fields)
            out.write("INSERT INTO public.baka_catalog AS c SELECT * FROM batch "
                      f"ON CONFLICT(owner_id,id) DO UPDATE SET ({columns})=({incoming}) "
                      f"WHERE ({existing}) IS DISTINCT FROM ({incoming});\n")
            out.write(f"DELETE FROM public.baka_tag_options WHERE owner_id='{args.owner}';\n")
            out.write("INSERT INTO public.baka_tag_options SELECT DISTINCT owner_id,rating in ('erotica','pornographic'),unnest(tags) "
                      "FROM batch WHERE rating IN ('safe','suggestive','erotica','pornographic');\nANALYZE public.baka_catalog; ANALYZE public.baka_tag_options;\nCOMMIT;\n")


def write_batch(out, rows):
    payload = json.dumps(rows, ensure_ascii=True).replace("'", "''")
    out.write(f"INSERT INTO batch SELECT * FROM json_populate_recordset(null::public.baka_catalog,'{payload}');\n")


if __name__ == "__main__":
    main()
