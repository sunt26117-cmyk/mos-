import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const defaultRootDir = path.resolve(__dirname, '..');

function escapeInlineScript(js) {
  const safe = js
    .replace(/<\/script/gi, '<\\/script')
    .replace(/<!--/g, '<\\!--');
  // 编译期自检：确保转义后依然是合法 JS 且不含 HTML5 注释/闭合脚本触发序列
  new Function(safe);
  if (/<!--|<\/script/i.test(safe)) {
    throw new Error('Inline script still contains unsafe HTML5 script tokens');
  }
  return safe;
}

function escapeInlineStyle(css) {
  return css.replace(/<\/style/gi, '<\\/style');
}

/**
 * 将整个 React + Tailwind 应用打包为可直接离线双击运行的单文件 HTML 模板
 * @param {string} [rootDir]
 * @returns {Promise<string>}
 */
export async function buildStandaloneOfflineHtml(rootDir = defaultRootDir) {
  const tempOutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mosfet-offline-html-'));

  try {
    await build({
      root: rootDir,
      mode: 'production',
      configFile: false,
      publicDir: false,
      base: './',
      logLevel: 'warn',
      plugins: [react(), tailwindcss()],
      resolve: {
        alias: {
          '@': rootDir,
        },
      },
      build: {
        outDir: tempOutDir,
        emptyOutDir: true,
        cssCodeSplit: false,
        assetsInlineLimit: 100_000_000,
        sourcemap: false,
        minify: true,
        rollupOptions: {
          input: path.resolve(rootDir, 'index.html'),
          output: {
            format: 'iife',
            inlineDynamicImports: true,
            entryFileNames: 'bundle.js',
            assetFileNames: 'bundle.[ext]',
          },
        },
      },
    });

    let jsCode = '';
    let cssCode = '';

    /** @param {string} dir */
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (entry.name.endsWith('.js')) {
          jsCode += fs.readFileSync(full, 'utf-8') + '\n';
        } else if (entry.name.endsWith('.css')) {
          cssCode += fs.readFileSync(full, 'utf-8') + '\n';
        }
      }
    };
    walk(tempOutDir);

    if (!jsCode.trim()) {
      const files = fs.readdirSync(tempOutDir);
      throw new Error(`Offline build produced no JS bundle in ${tempOutDir} (files: ${files.join(', ')})`);
    }

    return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>MOSFET 车载 12V 稳态 WCCA 选型台（离线单文件版）</title>
  <style>${escapeInlineStyle(cssCode)}</style>
  <script id="__MOSFET_EMBEDDED_PROJECT_STATE__" type="application/json">null</script>
</head>
<body>
  <div id="root"></div>
  <script>window.__MOSFET_OFFLINE_STANDALONE__=true;</script>
  <script>${escapeInlineScript(jsCode)}</script>
</body>
</html>
`;
  } finally {
    fs.rmSync(tempOutDir, { recursive: true, force: true });
  }
}

async function runCli() {
  const standaloneHtml = await buildStandaloneOfflineHtml(defaultRootDir);
  const publicOutFile = path.resolve(defaultRootDir, 'public', 'offline-workbench.html');
  const distDir = path.resolve(defaultRootDir, 'dist');
  const distOutFile = path.resolve(distDir, 'offline-workbench.html');

  fs.mkdirSync(path.dirname(publicOutFile), { recursive: true });
  fs.writeFileSync(publicOutFile, standaloneHtml, 'utf-8');
  if (fs.existsSync(distDir)) {
    fs.writeFileSync(distOutFile, standaloneHtml, 'utf-8');
  }

  const kb = (Buffer.byteLength(standaloneHtml, 'utf-8') / 1024).toFixed(1);
  console.log(`[offline-html] Generated ${path.relative(defaultRootDir, publicOutFile)} (${kb} KB)`);
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMainModule) {
  runCli().catch((err) => {
    console.error('[offline-html] Failed:', err);
    process.exit(1);
  });
}
