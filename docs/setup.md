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
