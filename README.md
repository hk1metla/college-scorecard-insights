# College Scorecard Insights

A SQL and Node.js coursework application for exploring U.S. institution and programme outcomes. It combines a normalized relational schema, explicit missing-data statuses, parameterized queries and an EJS dashboard.

Originally developed for **CM3010 Databases and Advanced Data Techniques, University of London**. This maintained portfolio release restores recovered coursework and improves setup. See [PROVENANCE.md](PROVENANCE.md).

## Features

| View | Purpose |
| --- | --- |
| State rankings | Compare completion and earnings with strict or lenient missing-data rules |
| Programme value | Compare earnings and debt by CIP code and credential |
| Peer benchmarking | Compare public, nonprofit and for-profit institutions |
| Advising lens | Explore institution/programme combinations |
| Audit and queries | Inspect missingness, query examples and CSV exports |

Seven tables represent institutions, CIP codes, credential levels, degree programmes, metric definitions and institution/programme facts. Programme facts use the composite key `(unitid, cipcode, credlev, metric_id)`.

## Run locally

Requirements: **Node.js 20+**, npm, and **MySQL 8+ or MariaDB**.

1. Create a disposable development database called `college_scorecard` and a local user allowed to create its tables and load data.
2. Run `npm ci`. Copy `.env.example` to `.env` and set your database credentials, host and port.
3. Run:

```bash
npm run init-db
npm run ingest -- --reset
npm start
```

Open `http://localhost:3000`. The bundled data contains **six fictional institutions and eight programmes**. The homepage identifies it as synthetic. These fixtures demonstrate software execution, not real college outcomes.

Initialization refuses to replace existing tables unless called with `npm run init-db -- --reset`. Ingestion requires `--reset` because it replaces rows. Use a disposable database.

For a Coursera proxy, optionally set `BASE_PATH=/proxy/8088` and `PORT=8088`; local execution defaults to an empty prefix.

## Real data

Obtain institution and field-of-study CSVs from the [College Scorecard data page](https://collegescorecard.ed.gov/data/). The coursework source used an October 2025 release. Raw datasets are not bundled.

Set these values in `.env` before loading real data:

```ini
DEMO_DATA=false
CSV_INST_PATH=/absolute/path/Most-Recent-Cohorts-Institution.csv
CSV_FOS_PATH=/absolute/path/Most-Recent-Cohorts-Field-of-Study.csv
```

Across the two files the importer expects `UNITID`, `INSTNM`, `CITY`, `STABBR`, `CONTROL`, `C150_4`, `MD_EARN_WNE_P10`, `CIPCODE`, `CIPDESC`, `CREDLEV`, `CREDDESC`, `EARN_MDN_HI_1YR` and `DEBT_ALL_STGP_ANY_MDN`. Check the selected release's dictionary and cohort definitions.

## Verification and limitations

**37 of 37 preparation checks passed** against a real MariaDB 11.4.5 process with synthetic fixtures. See [VERIFICATION.md](VERIFICATION.md). Full-data outcomes were not reproduced.

With the app running on the demo data, run `npm test` in another terminal.

Rankings and earnings/debt ratios are descriptive coursework measures with chosen weights, not causal estimates of educational quality or complete financial returns. Missing/suppressed values must not be treated as zero. This local application has no production authentication design.

Libraries and referenced designs are acknowledged in [ATTRIBUTION.md](ATTRIBUTION.md).
