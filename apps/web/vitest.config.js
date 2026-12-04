import { defineConfig } from "vitest/config";
import { transformWithOxc } from "vite";

export default defineConfig({
  plugins: [{
    name: "pjoin-jsx-in-js",
    enforce: "pre",
    transform(code, id) {
      if (!id.includes("/src/") || !id.endsWith(".js")) return null;
      return transformWithOxc(code, id, { lang: "jsx", jsx: { runtime: "automatic" } });
    },
  }],
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{js,jsx,mjs}", "config/*.test.mjs"],
    restoreMocks: true,
  },
});
