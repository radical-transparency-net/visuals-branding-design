import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  base: "./",
  plugins: [react()],
  resolve: {
    alias: {
      "@radical-transparency/rt-plot/mermaid": path.resolve(__dirname, "../rt-plot/src/mermaid.ts"),
      "@radical-transparency/rt-plot": path.resolve(__dirname, "../rt-plot/src/index.ts"),
    },
  },
  build: {
    outDir: "../../cartography/playground",
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 1800,
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, "index.html"),
        mermaidDemo: path.resolve(__dirname, "mermaid-demo.html"),
      },
      output: {
        manualChunks: {
          mermaid: ["mermaid"],
          codemirror: [
            "@codemirror/view",
            "@codemirror/state",
            "@codemirror/language",
            "@codemirror/lang-yaml",
            "@codemirror/commands",
            "@codemirror/theme-one-dark",
          ],
        },
      },
    },
  },
});
