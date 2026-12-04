# Roadmap

1. **Foundation.** Static shell, build tooling, database migration, client configuration and API investigation.
2. **Authentication and progress.** Choose a Supabase Auth sign-in method for the owner, verify RLS against a disposable project and implement per-user list, add, edit and delete operations.
3. **Metadata.** Resolve browser access and release authentication first. Add credited series search, details and expiring IndexedDB caching. Label reported chapters by source.
4. **Initial migration.** With authorization, preview and validate a one-time CSV import. Resolve duplicates and ambiguous series IDs before writing progress.

## After version 1

Revisit whether to add Google Sheets backup and restoration through Apps Script.
