import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';
import {buildStandaloneOfflineHtml} from './scripts/build-offline-html.mjs';

function offlineWorkbenchPlugin(rootDir: string): Plugin {
  let devCachedHtml: string | null = null;
  let devInFlight: Promise<string> | null = null;

  const getOrBuildStandaloneHtml = async (): Promise<string> => {
    if (devCachedHtml) return devCachedHtml;
    if (!devInFlight) {
      devInFlight = buildStandaloneOfflineHtml(rootDir)
        .then((html) => {
          devCachedHtml = html;
          return html;
        })
        .finally(() => {
          devInFlight = null;
        });
    }
    return devInFlight;
  };

  return {
    name: 'mosfet-offline-workbench-html',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const rawUrl = req.url || '';
        const pathname = rawUrl.split('?')[0];
        if (req.method !== 'GET' || !pathname.endsWith('/offline-workbench.html')) {
          return next();
        }
        try {
          const html = await getOrBuildStandaloneHtml();
          res.statusCode = 200;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(html);
        } catch (err) {
          console.error('[offline-html] Dev on-demand build failed:', err);
          res.statusCode = 500;
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.end(
            `Offline HTML build failed: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      });
    },
    async closeBundle(error?: Error) {
      if (error) return;
      const distDir = path.resolve(rootDir, 'dist');
      const distOut = path.resolve(distDir, 'offline-workbench.html');
      if (fs.existsSync(distDir) && !fs.existsSync(distOut)) {
        const html = await buildStandaloneOfflineHtml(rootDir);
        fs.writeFileSync(distOut, html, 'utf-8');
      }
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      offlineWorkbenchPlugin(__dirname),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
