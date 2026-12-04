import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const readmeFiles = [
  "README.md",
  ...readdirSync("docs/readme")
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((f) => join("docs/readme", f)),
];

let errors = 0;

for (const file of readmeFiles) {
  const text = readFileSync(file, "utf8");
  for (const match of text.matchAll(/\]\(([^)]+)\)|(?:src|srcset)="([^"]+)"/g)) {
    const raw = match[1] ?? match[2];
    if (!raw || /^(https?:|mailto:|#|data:)/.test(raw)) continue;
    const clean = raw.split("#")[0];
    if (!clean) continue;
    const target = resolve(dirname(file), clean);
    if (!existsSync(target)) {
      console.error(`BROKEN LINK in ${file}: ${raw}`);
      errors += 1;
    }
  }
  if (/—|–/.test(text)) {
    console.error(`EM/EN DASH FOUND in ${file}`);
    errors += 1;
  }
}

if (errors > 0) {
  console.error(`Documentation check failed with ${errors} error(s).`);
  process.exit(1);
}

console.log(`Checked ${readmeFiles.length} README files: 0 broken links, 0 dash violations.`);
