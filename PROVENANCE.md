# Source and portfolio changes

Base archive: `cm3010copy-small.zip`, recovered from the author's coursework backup.

SHA-256: `33dd6eecc80a8e8ee26eb225f51081b4ce5bc4f9a92539f9e86215af0551c9a6`

It contained 24 source/configuration files: the application, importer, SQL schema, EJS views/partials, frontend assets, attribution and lockfile. Compared with the recovered `Updated Code Final.zip` and earlier stage-alignment archive, it also included query examples, CSV exports and a health route. Version labels alone were not treated as proof of completeness.

The original project supplies the schema, analytical queries, ranking logic, missingness handling and dashboard.

## AI-assisted preparation, November 2026

- Replaced embedded database credentials with shared environment configuration.
- Made Coursera proxy paths optional and kept query handling compatible with Express 5.
- Required explicit resets and checked input files before ingestion replaces rows.
- Kept invalid numeric data distinct from unavailable values.
- Added labelled synthetic fixtures, setup instructions, verification notes and HTTP checks.
- Excluded private environment files, installed dependencies, raw datasets and unrelated coursework.

This is a maintained portfolio release, not an unchanged historical submission. Original design/library attribution is retained in `ATTRIBUTION.md`.
