# Order Export Normalization

The regional billing systems export order snapshots as CSV files into `data/`.
Merge every `.csv` file in `data/` into a single `normalized.json` file in the project root.

## Input CSV rules

- Each file has the header row `order_id,customer,order_date,amount,updated_at`.
- Files follow standard CSV quoting: fields containing commas, double quotes, or leading/trailing spaces are enclosed in `"`, and literal `"` inside a quoted field is escaped as `""`.
- Line endings may be LF (`\n`) or CRLF (`\r\n`), and a file may begin with a UTF-8 byte order mark (BOM).
- Files are UTF-8 encoded and may contain non-ASCII customer names.

## Field normalization

Each output record must have exactly these keys:

- `order_id` (string): trimmed identifier, e.g. `"ORD-1001"`.
- `customer` (string): unescaped customer name.
- `order_date` (string): input may be `YYYY-MM-DD` (`2026-11-05`), `MM/DD/YYYY` (`11/05/2026`), or `DD Mon YYYY` (`05 Nov 2026`, English three-letter month). Output as zero-padded `YYYY-MM-DD`.
- `amount_cents` (integer): input `amount` is in dollars and may include `$`, thousands separators (`,`), a leading `-`, or surrounding parentheses `(...)` denoting a negative amount / refund (for example `"(45.00)"` or `"($1,200.00)"`). Strip `$`, commas, and whitespace; treat parenthesized values as negative; convert to an integer number of cents (`amount * 100`, rounded to the nearest integer). Output key is `amount_cents`, not `amount`.
- `updated_at` (string): input is either ISO UTC `YYYY-MM-DDTHH:mm:ssZ` or `YYYY-MM-DD HH:mm:ss` (UTC). Output as `YYYY-MM-DDTHH:mm:ssZ`.

## Deduplication and output

- Deduplicate rows by `order_id`, keeping the row with the latest `updated_at` timestamp. (No two rows for the same `order_id` have the same `updated_at`.)
- Sort the final array by `order_id` in ascending lexicographical order.
- Write the result to `normalized.json` in the project root as a JSON array formatted with 2-space indentation and a trailing newline.
