import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(repoRoot, "dist-release");
const HOSTS = ["dsh", "pi", "mcp", "kimi", "codex"];
const BUNDLED_DEPS = [/^@subzero\//, /^@modelcontextprotocol\//, /^zod$/];

function copyEntry(src, dest) {
  cpSync(src, dest, { recursive: true });
}

async function main() {
  execFileSync("pnpm", ["-r", "build"], { cwd: repoRoot, stdio: "inherit" });
  mkdirSync(outDir, { recursive: true });
  const work = mkdtempSync(join(tmpdir(), "subzero-pack-"));
  const artifacts = [];

  try {
    for (const host of HOSTS) {
      const pkgDir = join(repoRoot, "packages", host);
      const manifest = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
      const stage = join(work, host);
      mkdirSync(stage, { recursive: true });

      const entries = new Set([...(manifest.files ?? []), "package.json", "README.md"]);
      for (const entry of entries) {
        const src = join(pkgDir, entry);
        if (!existsSync(src)) continue;
        copyEntry(src, join(stage, entry));
      }
      cpSync(join(repoRoot, "LICENSE"), join(stage, "LICENSE"));

      if (manifest.dependencies) {
        for (const key of Object.keys(manifest.dependencies)) {
          if (BUNDLED_DEPS.some((re) => re.test(key))) {
            delete manifest.dependencies[key];
          }
        }
        if (Object.keys(manifest.dependencies).length === 0) {
          delete manifest.dependencies;
        }
      }
      writeFileSync(join(stage, "package.json"), JSON.stringify(manifest, null, 2) + "\n");

      const output = execFileSync("npm", ["pack", "--pack-destination", outDir], {
        cwd: stage,
        encoding: "utf8",
      }).trim().split("\n").at(-1);
      const target = join(outDir, `subzero-${host}.tgz`);
      rmSync(target, { force: true });
      renameSync(join(outDir, output), target);
      artifacts.push({ host, file: target, bytes: statSync(target).size });
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }

  console.log(JSON.stringify(artifacts, null, 2));
}

await main();
