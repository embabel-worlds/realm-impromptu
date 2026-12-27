import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@embabel/realm-types": fileURLToPath(new URL("./tests/realm-types.ts", import.meta.url)) },
  },
  test: { globals: true, include: ["tests/**/*.test.ts"] },
});
