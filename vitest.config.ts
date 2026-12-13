import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      // The files copied from the web app import each other as "@/…" (see web/README.md).
      "@": path.resolve(__dirname, "web"),
    },
  },
  test: {
    include: ["{src,test}/**/*.test.ts"],
    environment: "node",
  },
});
