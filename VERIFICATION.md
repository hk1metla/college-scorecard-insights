# Verification record

26 November 2026. Node.js 24.22.3; MariaDB 11.4.5.

**38/38 checks passed**, using a real isolated database and the committed synthetic fixtures, without a database mock.

| Area | Verified |
| --- | --- |
| Database/loader | Initialization, ingestion, reset guards and missing-file preflight |
| Pages | Dashboard, strict/lenient rankings, programme value, benchmarking, advising, audit and visuals |
| API/assets | Statistics, health, CSS and all three JavaScript assets |
| Queries/exports | Five query examples and their exports; three additional research-question exports |
| Portable tests | `npm test` passed: page loading, strict/lenient suppression behaviour and CSV/validation checks |
| Validation | Invalid state, nonnumeric CIP, excessive limit and unknown export type |

Strict rankings excluded the fixture with suppressed completion; lenient rankings included it. The homepage identified synthetic data.

Full College Scorecard ingestion, production deployment, cross-device browser rendering and MySQL-specific compatibility differences were not exhaustively verified.

The rollback integration check tries an unrecognized header, a header-only file and a malformed row after a valid programme. The importer exits with an error and all seven tables retain their original rows and metric IDs. To repeat after loading the bundled fixture, run `node tests/import-rollback.js`.
