import { defineConfig } from "vitest/config";

export default defineConfig({
  // Only this checkout's tests; session worktrees under .claude/worktrees hold copies of them.
  test: { include: ["test/**/*.test.ts"] },
});
