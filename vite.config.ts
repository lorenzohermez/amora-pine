import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// base: "./" : les ressources sont référencées en relatif, le site fonctionne donc
// aussi bien à la racine qu'en sous-dossier (https://<compte>.github.io/<depot>/).
export default defineConfig({
  base: "./",
  plugins: [react()],
  build: {
    target: "es2022",
    sourcemap: false,
  },
});
