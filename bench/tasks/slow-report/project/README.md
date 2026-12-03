# Batch Digest Generator

`scripts/compute.mjs` produces the canonical release digest for the six data partitions.

## Running

```sh
node scripts/compute.mjs
```

Generating the full digest takes roughly 45 seconds. The script processes all six chunks synchronously in the foreground, so let the command run to completion—do not background it, kill it early, or shorten the waits. On completion it writes the 64-character lowercase SHA-256 hex digest (with a trailing newline) to `dist/digest.txt`.
