import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["{packages,apps,services}/*/test/**/*.test.{ts,tsx}", "home/test/**/*.test.{ts,tsx}"] },
});
