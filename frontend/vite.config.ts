import fs from "node:fs";
import path from "node:path";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import svgr from "vite-plugin-svgr";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, __dirname, "");

  const developmentCertificate = path.resolve(
    __dirname,
    "certs",
    "aulia-care-dev.pfx"
  );

  // AULIA_DEV_HTTP=1 (local demo script) serves plain HTTP on localhost.
  const https =
    env.AULIA_DEV_HTTP !== "1" && fs.existsSync(developmentCertificate) && env.AULIA_TLS_PASSWORD
      ? {
          pfx: fs.readFileSync(developmentCertificate),
          passphrase: env.AULIA_TLS_PASSWORD,
        }
      : undefined;

  const backendUrl =
    process.env.AULIA_BACKEND_URL ||
    env.AULIA_BACKEND_URL ||
    "http://localhost:3000";

  return {
    root: ".",

    plugins: [
      react(),

      VitePWA({
        registerType: "autoUpdate",

        // The installed application must work with the Docker development
        // server too: without this, Vite serves no manifest nor service
        // worker and an "installed" Aulia Care only reopens the browser.
        devOptions: {
          enabled: true,
          type: "module",
          navigateFallback: "index.html",
        },

        includeAssets: ["images/favicon.png", "apple-touch-icon.png", "images/loader/*.gif"],

        workbox: {
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          // API calls and live updates always go to the server.
          navigateFallbackDenylist: [/^\/api\//, /^\/socket\.io\//],
        },

        manifest: {
          id: "/",
          name: "Aulia Care",
          short_name: "Aulia Care",
          description: "Aulia Care — gestion hospitalière intelligente et centralisée",
          lang: "fr",
          dir: "ltr",
          categories: ["medical", "health", "business"],

          theme_color: "#0A1D3A",
          background_color: "#0A1D3A",

          // Its own window, like a desktop application (never a browser tab).
          display: "standalone",
          display_override: ["standalone", "minimal-ui"],
          orientation: "any",
          launch_handler: { client_mode: "focus-existing" },

          scope: "/",
          start_url: "/?source=app",

          icons: [
            { src: "pwa-192x192.png", sizes: "192x192", type: "image/png", purpose: "any" },
            { src: "pwa-512x512.png", sizes: "512x512", type: "image/png", purpose: "any" },
            { src: "pwa-512x512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
            { src: "apple-touch-icon.png", sizes: "180x180", type: "image/png" },
          ],
        },
      }),

      svgr({
        svgrOptions: {
          icon: true,
          exportType: "named",
          namedExport: "ReactComponent",
        },
      }),
    ],

    server: {
      host: "0.0.0.0",
      port: 5173,

      https,

      allowedHosts: true,

      proxy: {
        "/api": {
          target: backendUrl,
          changeOrigin: true,
        },

        "/socket.io": {
          target: backendUrl,
          changeOrigin: true,
          ws: true,
        },
      },
    },

    build: {
      // Docker publishes the monorepo-level directory. Vercel imports the
      // frontend as its own project, so its output must stay inside that root.
      outDir: process.env.VERCEL ? "dist" : "../dist-frontend",
      emptyOutDir: true,
    },
  };
});
