# Manhwa Tracker

A personal reading-progress tracker built with React, strict TypeScript, Vite and plain CSS. It uses email and password through Supabase Auth and displays the library as dark-mode cards with editable chapters and All, Last Read, Continue Reading and It’s Back! views.

With Node 24 and npm, run `npm ci` followed by `npm run dev`. Configure the Supabase public settings and create an owner account to use the library. Use `npm run lint` and `npm run build` before submitting changes.

- [Local development, authentication and Pages setup](docs/setup.md)
- [Data ownership and security](docs/architecture.md)
- [MangaUpdates API findings and browser test](docs/mangaupdates-api.md)
- [Implementation phases](docs/roadmap.md)
- [Database migration](supabase/migrations/20261204000100_create_reading_tracker.sql)
