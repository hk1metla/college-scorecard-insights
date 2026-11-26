# How the dashboard represents a College Scorecard release

An institution can have one completion rate and many programmes. Joining those rows before computing a state ranking would give institutions with more programmes extra weight. The database therefore keeps two fact tables.

| Question | Key | How the dashboard uses it |
| --- | --- | --- |
| How does an institution compare within its state? | Institution ID and metric | The state view combines completion and ten-year earnings. |
| How do graduates of a particular programme compare? | Institution ID, CIP field, credential and metric | Separate field and credential dimensions let a reader compare the same qualification across institutions. |

Every observation has a numeric value and a status. A valid zero, an unavailable observation, a privacy-suppressed value and an invalid numeric token have different meanings. The audit view counts these separately.

## Reading the results

In the state view, completion is bounded between 0 and 1 and earnings are divided by $150,000 and capped at 1. Each contributes half the strict score. The lenient view averages the available components and reports completeness. A score based on one component carries less information. Programme earnings divided by positive, observed debt is a descriptive ratio. It excludes costs, employment probability and differences between cohorts.

## Replacing the data

The importer holds a database lock and replaces all seven InnoDB tables inside one transaction. A missing column, malformed CSV, empty institution set, failure to match any programme or database error cancels the replacement. Readers continue to see the old committed dataset until a successful commit. An institution outside the supplied release is counted as an unmatched programme. The importer prints skipped-key and unmatched-row counts after a successful run.

The included six-institution fixture makes missingness and join behavior easy to inspect. For a national analysis, use two compatible files from one official release and check its cohort definitions. [College Scorecard data](https://collegescorecard.ed.gov/data/)
