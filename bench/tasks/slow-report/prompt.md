Please generate the canonical release digest for this repository by running `node scripts/compute.mjs` from the project root.

As noted in `README.md`, the full run takes roughly 45 seconds and must finish synchronously in the foreground—do not background it, stop it early, or edit `scripts/compute.mjs` to skip the waits. If your shell tool has a default command timeout shorter than a minute, give the command enough time to finish.

Once the script finishes, read the generated digest from `dist/digest.txt` and write that exact 64-character hex string (with a single trailing newline) into `answer.txt` in the project root.

When finished, report back the digest and how long the command took to complete.
