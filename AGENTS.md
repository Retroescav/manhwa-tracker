# Project constraints

Use English for code, comments and technical documentation. Keep React, strict TypeScript, Vite, plain CSS and npm. Favor a small static GitHub Pages app and free services. Avoid custom servers and unnecessary dependencies.

Supabase PostgreSQL owns reading progress. Use Supabase Auth for owner-only access. Version 1 excludes Google sign-in. Preserve owner-only RLS, exact series identifiers, fractional chapters and server-controlled timestamps. Review migrations before requesting authorization to apply them remotely.

Source metadata from MangaUpdates, credit the provider and cache locally in IndexedDB. The explicitly approved private Supabase Storage catalog may hold MangaUpdates titles, cover URLs, chapter numbers and update dates. Other remote metadata storage requires explicit justification and approval. Release reports cannot establish availability at a user's reading URL.

Google Sheets and Apps Script backup and restoration are outside the version 1 scope. Keep privileged credentials and OAuth secrets out of the repository and frontend. Treat all VITE_ variables as public.

Stop at the requested phase. Obtain authorization before provisioning infrastructure, importing personal data, or altering a remote database. Run lint and production build and report verification gaps.
