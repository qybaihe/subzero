Our staging environment started throwing intermittent errors on 2026-11-28. Please inspect `logs/app.log` alongside the configuration files in `src/config/` and write `TRIAGE.md` in the project root.

In `TRIAGE.md`, identify all three distinct recurring ERROR signatures in the log. For each one, name the exact error code/signature and the affected service, shard, or upstream dependency. Also note when the billing rate-limit errors began (timestamp), and trace the webhook signature failures to the specific config key in `src/config/` responsible for that behavior, including its current value and the file where it is set.

Keep the report concise and include a couple of example timestamps or request IDs per failure. Reply with a short summary once `TRIAGE.md` is written.
