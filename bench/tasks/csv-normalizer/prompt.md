We exported four order CSV batches into `data/` from different regional billing systems, and their formatting is inconsistent (mixed line endings, quoted commas, different date layouts, currency symbols, and parenthesized refunds). Some orders appear in more than one batch.

Read `FORMAT.md` for the exact normalization rules. Write a small standalone script (Node.js or Python 3 standard library only, no third-party packages) in the project root that reads all four CSV files in `data/` and produces `normalized.json` in the project root.

Run your script so `normalized.json` is actually generated, and sanity-check the deduplication and cent conversions. When done, report back the script filename, how many raw data rows were read, and how many unique orders were written to `normalized.json`.
