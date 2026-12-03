import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts", "src/mcp-server.ts"],
  format: ["esm"],
  platform: "node",
  dts: true,
  sourcemap: true,
  clean: true,
  target: "node22",
  noExternal: [/^@subzero\//, /^@modelcontextprotocol\//, "zod"],
});
