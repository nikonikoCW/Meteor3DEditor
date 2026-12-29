import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  build: {
    lib: {
      entry: "index.js",
      formats: ["es"],
      fileName: () => "meteor3d-gaussian-splat.js",
    },
    rollupOptions: {
      external: /^three(\/|$)/,
    },
  },
});
