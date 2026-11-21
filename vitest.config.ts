import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
      exclude: ["e2e/**", "node_modules/**"],
    coverage: {
      provider: "v8",
      include: [
        "src/core/**/*.ts",
        "src/server/**/*.ts",
        "src/shared/**/*.ts",
        "src/commands/**/*.ts",
        "src/mcp/**/*.ts"
      ],
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 80,
        statements: 80
      }
    }
  }
});
