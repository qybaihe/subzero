I'm onboarding to this billing library (`src/`) and need an accurate reference before changing how invoice totals are calculated. Please read the source code and write `REPORT.md` in the project root answering these four questions precisely:

1. Which exact function computes late fees (and in which file), and what is its exact formula, including the daily rate, grace period, cap, and rounding?
2. In what order are `discount`, `tax`, and `lateFee` applied in `buildInvoice`, and which base amounts are taxed?
3. How is fractional/half-cent rounding handled per currency, specifically `USD` versus `JPY` (include tie-breaking behavior and the function names that implement it)?
4. Which config flag disables proration on plan upgrades, where is it defined, what is its default value, and what is charged when it is set to `false`?

Keep `REPORT.md` concise (under one page), cite the relevant files and function names, and reply with a brief summary when it's written.
