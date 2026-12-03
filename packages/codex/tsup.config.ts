import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/mcp-server.ts"],
  format: ["esm"],
  platform: "node",
  target: "node22",
  sourcemap: true,
  clean: true,
  dts: false,
  noExternal: [/^@subzero\//, /^@modelcontextprotocol\//, "zod"],
});
