import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
// @ts-expect-error plain JS module shared with the production server
import { handleApi } from "./server/api.mjs";

/** Serves /api/state from the dev server too, so `npm run dev` syncs like `npm start`. */
const api = (): Plugin => ({
  name: "abr-api",
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (!(await handleApi(req, res))) next();
    });
  },
});

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  if (env.DATABASE_URL) process.env.DATABASE_URL = env.DATABASE_URL;
  return {
    plugins: [react(), tailwindcss(), api()],
    resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
    server: { port: 8000, strictPort: true },
  };
});
