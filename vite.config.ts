import { defineConfig } from "vite-plus";

export default defineConfig({
  lint: {
    options: {
      typeAware: true,
      typeCheck: true,
    },
  },
  pack: {
    entry: { index: "src/core/index.ts", cli: "src/cli.ts" },
    tsconfig: "tsconfig.build.json",
    dts: true,
  },
  run: {
    tasks: {
      build: { command: "vp pack" },
      check: { command: "vp check" },
      test: { command: "vp test run" },
      demo: { command: "node examples/demo.ts", cache: false },
    },
  },
});
