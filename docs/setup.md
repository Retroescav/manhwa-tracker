# Setup

Install Node.js 24 with npm and open a terminal at the repository root.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. To check and serve a production build locally, run `npm run lint`, `npm run build` and `npm run preview`. Generated assets are in `dist/`.

The tracker uses email and password from Supabase Auth. For a personal tracker, create the owner account in the Supabase dashboard. The temporary CSV review screen remains available at `/#review`.

The tracker downloads the owner's catalog from the private `mangaupdates-catalog` bucket after sign-in and caches it in IndexedDB. A browser with neither the private catalog nor direct API access can use **Load metadata cache**. Generate a fallback file in PowerShell with `./scripts/migration/refresh-catalog.ps1 -CsvPath importacao-supabase-pronta.local.csv`. The local dev server can read the ignored `catalog.local.json`, which stays outside the build.

## Connecting Supabase later

1. Once authorized, select a free Supabase project. Review the migration in `supabase/migrations/` and test it against a disposable Supabase database. Verify anonymous requests are denied, user A can manage A's progress, and user B cannot read or change A's row.
2. Copy `.env.example` to `.env.local`. Fill in the project URL and its `sb_publishable_` key. Restart Vite or rebuild after changing these values. A missing configuration leaves the client unavailable.
3. Choose an owner sign-in method in Supabase Auth before implementing the login screen. The Google provider can be disabled for version 1.
4. In Supabase Auth URL Configuration, set the Site URL to the final Pages application URL including its repository path. Allow the actual localhost development URL and intended production return URL. Keep the database password and service-role key outside all frontend environment files.

## GitHub Pages

1. Under repository **Settings → Secrets and variables → Actions → Variables**, add `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` from the local configuration. Use the publishable key with the `sb_publishable_` prefix.
2. Under repository **Settings → Pages → Build and deployment**, choose **GitHub Actions**. The workflow builds and deploys the site when changes reach `main`. It can also be run manually from **Actions** after the setup is complete.
3. Copy the published URL from the workflow and add it to **Authentication → URL Configuration** in Supabase as the Site URL and an allowed redirect. Keep the exact local URL allowed for password recovery during development.
4. Sign in on the deployed origin. The build includes only the app and public Supabase configuration.

## Automatic catalog refresh

1. Apply the private catalog migration to the intended Supabase project after authorization.
2. Create a Supabase secret API key and store it in GitHub under **Settings → Secrets and variables → Actions → Secrets** as `SUPABASE_CATALOG_SECRET`. This privileged key is only for the catalog workflow. Keep it out of the frontend, `.env.local` and repository variables.
3. Run **Refresh MangaUpdates catalog** from the Actions tab to verify the initial refresh. The workflow also runs once a day at 09:23 UTC. It reads linked IDs, spaces requests, and stops on access denial or throttling while keeping the previous catalog available.

## Provider ID lookup

The monthly workflow runs on the first day of the month at 08:37 UTC. The single-entry workflow takes one reading entry UUID. Both use the existing Supabase Actions secret. Search results must have a unique matching title before the worker records a provider ID. An absent or ambiguous match can be retried at the next monthly run. These workflows store provider identifiers only.

After review and authorization, deploy the workflows on main and apply the provider-ID migration to a Supabase project with Vault and pg_net available. In Supabase Vault set tracker_actions_dispatch_url to https://api.github.com/repos/OWNER/REPO/actions/workflows/lookup-added.yml/dispatches and tracker_actions_token to a fine-grained token scoped to that repository with Actions write access. Inserts then queue an asynchronous GitHub dispatch. If dispatch delivery fails, rerun the single-entry workflow with the entry UUID or allow the monthly run to reconcile the library.

## Multi-provider catalog refresh

After the source ID migration, the reviewed snapshot migration must be applied before enabling the updated daily refresh. The daily job reads saved links, includes legacy MangaUpdates IDs, and writes one owner-readable snapshot per entry and provider. The on-add job uses the same refresh for a single UUID. Failed provider requests retain the previous snapshot. The UI uses the newest dated chapter release and the highest reported chapter independently. MangaBaka supplies descriptive metadata. A catalog edit or final chapter count does not establish an English release. Existing private JSON catalogs remain readable as a fallback. The manual Check catalog provider access workflow exercises the MangaDex and MangaBaka adapters without Supabase credentials.

## MangaBaka discovery catalog

Explore and Recommendations use an owner-only catalog from the [official MangaBaka v2 SQLite dump](https://mangabaka.org/developers/dumps). Download the archive, verify its published SHA-256, and extract it locally. Keep the bundled license and [provider attributions](https://mangabaka.org/about/data-license). Only manga and manhwa discovery metadata is copied, not cover images or reading history.

Use Python 3 to generate an import outside the repository (the output path must be new):

    python scripts/import-baka.py /path/to/series.sqlite OWNER_UUID /path/to/catalog.sql

After authorization, apply the discovery migration first, then run the generated file using psql with an administrative connection. The transaction stages the complete snapshot, updates changed records and removes obsolete catalog records for that owner. It does not delete library entries or dismissals. Repeat with a newer dump to refresh discovery. Allow space for staging and database write activity in addition to the final catalog.

Recommendations use your library tags and negative feedback; global popularity breaks ties and supplies cold-start picks. MangaBaka chapter totals describe publication, not availability at a reader URL. Discovery defaults to safe and suggestive series; the shared content toggle switches every tab to erotica and pornographic series only. The library keeps unclassified manual and legacy entries accessible.
