# Architecture

GitHub Pages serves the Vite build. Relative asset paths allow hosting under a repository subdirectory. The build has no runtime service prerequisite.

| Location | Responsibility |
| --- | --- |
| `src/components` | React UI |
| `src/services` | External integrations, starting with the optional Supabase client |
| `src/types` | PostgreSQL row and mutation types |
| `src/utils` | Exact series identifier validation |
| `supabase/migrations` | Ordered database schema changes |
| `scripts/migration` | Reserved for a future one-time import |
| `scripts/backup` | Reserved for potential recovery tools after version 1 |

Supabase generates a UUID for every progress row. An optional decimal MangaUpdates ID is unique per user when present. A row without a MangaUpdates ID requires a manual title. For CSV import, a blank confirmed MangaUpdates link means the title has no provider connection. Keep its title, progress and preferred reading URL. A user can add a MangaUpdates ID later without changing the row's UUID.

PostgreSQL numeric preserves fractional chapters and rejects negative and nonfinite values. Each user can provide a reading URL and optionally record the latest chapter they verified manually. Validate HTTP(S) before rendering links. The trigger stamps every write in `updated_at`. The foreign key removes progress when its owning account is deleted.

## Reading views

- **All titles** shows every entry. Hide entries that are caught up only when a known available chapter is at or below their reading progress. Keep entries with unknown availability visible.
- **Recently read** sorts by `last_read_at`. Store that time when the user records reading progress. For imported records with an unknown reading time, leave it empty. Sort recently added entries separately by `created_at`.
- **Continue Reading** shows entries with a known chapter above the last read chapter. Sort by last read date, then title.
- **It's back!** shows entries with a source update within the user's recency window. The global caught-up filter can hide entries in this view. When recording a read, save `last_read_at` and the latest known source update timestamp in `last_updated_when_last_read` in the same write. The window is the difference between those timestamps, with a minimum of one day and a seven-day fallback when either timestamp is unknown. Use the MangaUpdates series update timestamp as an approximation when available. A manual check time records when the user verified availability. A title leaves the view when the window expires.

The public SDK key identifies the project. Supabase Auth supplies the user session. Column grants limit writable fields and RLS checks ownership on reads and writes. Verify isolation with two test users before enabling real progress writes.

MangaUpdates owns descriptive metadata. GitHub Actions refreshes a JSON catalog for each owner in the private `mangaupdates-catalog` Storage bucket, using linked IDs read from Supabase. The JSON stores titles, cover URLs, latest reported chapters, provider update dates and fetch timestamps. An authenticated reader can download only the catalog named for their own user ID. The privileged refresh credential stays in GitHub Actions. The tracker keeps a disposable IndexedDB cache. Store series IDs as text through PostgREST and during any one-time import. Google Sheets backup and Apps Script restoration are outside the version 1 scope.
