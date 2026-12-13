import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    reporters: ["default"],
    testTimeout: 120000,
    hookTimeout: 120000,
    // The integration suite drives a real SQLite database through the service
    // layer, so it has to run in one process rather than racing itself.
    fileParallelism: false,
  },
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
});
