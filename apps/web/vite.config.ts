import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  base: "/",
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  plugins: [react(), tailwindcss()],
  build: {
    emptyOutDir: true,
    // Cove serves fonts from the Local Service. Even small fonts must stay
    // external because the document policy disallows data URLs for fonts.
    assetsInlineLimit: (file) => /\.(woff2?|ttf|otf)$/i.test(file) ? false : undefined,
    outDir: path.resolve(import.meta.dirname, "../../services/local-service/internal/webassets/content/dist"),
    rollupOptions: {
      input: ["index.html", "assets/diagram.html"],
      output: {
        assetFileNames: "assets/[name][extname]",
        chunkFileNames: "assets/chunk-[name].js",
        entryFileNames: (entry) => entry.name === "diagram" ? "assets/diagram.js" : "assets/app.js"
      }
    }
  }
});
