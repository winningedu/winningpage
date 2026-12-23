import { configDefaults, defineConfig, mergeConfig } from "vitest/config";
import base from "./vitest.base.ts";

export default mergeConfig(
  base,
  defineConfig({
    test: {
      name: "dom",
      environment: "jsdom",
      include: configDefaults.include,
      exclude: ["**/*.test.ts", "**/*.test.mjs"],
    },
  }),
);
