import fs from "node:fs";
import path from "node:path";
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";
import { componentTagger } from "lovable-tagger";

/**
 * Public path the built site is served from.
 * Unset (Lovable, local dev) stays at `/`. GitHub Pages sets
 * `VITE_BASE=/webvoltex/` so asset URLs include the project subpath.
 * An already-set process env var wins over `.env`.
 */
function normalizeBase(raw: string | undefined): string {
  const value = (raw ?? "").trim();
  if (value === "" || value === "/") return "/";
  const withLeading = value.startsWith("/") ? value : `/${value}`;
  return withLeading.endsWith("/") ? withLeading : `${withLeading}/`;
}

/**
 * Dev-only. Serves `.local-charts/` at `/local-charts/` so /camera-lab can
 * draw stills from a local chart dump. That directory is gitignored: the
 * charts are copyrighted and must not be bundled or committed.
 */
function localChartsDevServer(): Plugin {
  const root = path.resolve(__dirname, ".local-charts");
  return {
    name: "local-charts-dev",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/local-charts", (req, res, next) => {
        const url = decodeURIComponent((req.url || "/").split("?")[0]);
        const rel = url.replace(/^\/+/, "");
        const file = path.resolve(root, rel);
        if (!file.startsWith(root + path.sep) && file !== root) {
          res.statusCode = 403;
          res.end("forbidden");
          return;
        }
        if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
          next();
          return;
        }
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        fs.createReadStream(file).pipe(res);
      });
    },
  };
}

/** GitHub Pages has no SPA rewrite. A copy of index.html at 404.html serves deep links. */
function githubPagesSpaFallback(): Plugin {
  let outDir = "";
  return {
    name: "github-pages-spa-fallback",
    apply: "build",
    configResolved(config) {
      outDir = config.build.outDir;
    },
    closeBundle() {
      const indexPath = path.join(outDir, "index.html");
      if (!fs.existsSync(indexPath)) return;
      fs.copyFileSync(indexPath, path.join(outDir, "404.html"));
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const fileEnv = loadEnv(mode, process.cwd(), "VITE_");
  const base = normalizeBase(process.env.VITE_BASE ?? fileEnv.VITE_BASE);

  return {
    base,
    server: {
      host: "::",
      port: 8080,
      hmr: {
        overlay: false,
      },
    },
    // lovable-tagger is a dev-only editor plugin. Production builds (Pages and Lovable) skip it.
    plugins: [
      react(),
      mode === "development" && componentTagger(),
      mode === "development" && localChartsDevServer(),
      githubPagesSpaFallback(),
    ].filter(Boolean),
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
      dedupe: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime", "@tanstack/react-query", "@tanstack/query-core"],
    },
  };
});
