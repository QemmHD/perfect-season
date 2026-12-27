import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `vite build` makes the static site for GitHub Pages (and Vercel).
// `vite build --mode artifact` makes one self-contained page that loads React
// from cdnjs (the artifact host only allows scripts from a few CDNs).

/** Build id shown in Settings and compared against version.json to find new deploys. */
function buildVersion(): string {
  let sha = process.env.GITHUB_SHA ?? '';
  if (!sha) {
    try {
      sha = execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    } catch {
      sha = 'local';
    }
  }
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '.');
  return stamp + '-' + sha.slice(0, 7);
}

/** Adds sw.js (offline + auto-update) and version.json to the web build. */
function pwa(version: string): Plugin {
  return {
    name: 'perfect-season-pwa',
    apply: 'build',
    enforce: 'post',
    transformIndexHtml() {
      return [{ tag: 'meta', attrs: { name: 'ps-build', content: version }, injectTo: 'head' }];
    },
    generateBundle(_options, bundle) {
      // Codex (OpenAI): every draft can start offline. Archive data follows
      // the first UT open in each sport. Registry-only tables load on demand.
      // Classify the source modules so chunk renaming cannot drop a dependency.
      const groups: Record<string, string[]> = { nba: [], nfl: [], soccer: [] };
      const online: string[] = [];
      const own: string[] = [];
      for (const [file, o] of Object.entries(bundle)) {
        if (file === 'index.html' || file.endsWith('.map')) continue;
        const src = o.type === 'chunk' ? o.moduleIds.map(id => id.replace(/\\/g, '/').split('?')[0]) : [];
        const sport = Object.keys(groups).find(key => src.length && src.every(id =>
          id.endsWith('/data/cards-' + key + '.json') || id.endsWith('/data/season-references-' + key + '.json') ||
          (key === 'nfl' && id.endsWith('/data/nfl-combine.json'))));
        const url = './' + file;
        if (sport) {
          // The first file signals that the sport has been opened, even for
          // legacy installs that precached the references but never the cards.
          if (src.some(id => id.endsWith('/data/cards-' + sport + '.json'))) groups[sport].unshift(url);
          else groups[sport].push(url);
        } else if (src.length && src.every(id => /\/data\/(?:numbered-|astra\/eligibility-)(nba|nfl|soccer)\.json$/.test(id))) {
          online.push(url);
        } else own.push(url);
      }
      const shell = ['./', './manifest.webmanifest', './icon-180.png', './icon-192.png', './icon-512.png'];
      const sw = readFileSync('pwa/sw.js', 'utf8')
        .replace('__VERSION__', version)
        .replace('__PRECACHE__', JSON.stringify([...shell, ...own]))
        .replace('__GROUPS__', JSON.stringify(groups))
        .replace('__ONLINE__', JSON.stringify(online));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: sw });
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version }) + '\n' });
    },
  };
}

export default defineConfig(({ mode }) => {
  const artifact = mode === 'artifact';
  const version = buildVersion();
  return {
    base: './',
    // Astra: load the large roster files through JSON.parse. Every JSON
    // import uses its default export. This avoids millions of parsed JS
    // nodes when a phone opens a new sport or the build verifies a roster.
    json: { stringify: true },
    plugins: [react({ jsxRuntime: 'classic' }), ...(artifact ? [viteSingleFile()] : [pwa(version)])],
    define: { __APP_VERSION__: JSON.stringify(version), __SOCCER__: JSON.stringify(!artifact) },
    // Claude 2026-11-01: the artifact build is one IIFE, which can't hold soccer's lazily loaded data
    // (a top-level await in engine/soccer-raw.ts): it swaps in a stub and plays NBA/NFL only
    resolve: artifact
      ? {
          alias: [
            { find: /^\.\/sport-raw$/, replacement: fileURLToPath(new URL('./src/engine/sport-raw.artifact.ts', import.meta.url)) },
            { find: /^\.\/soccer-raw$/, replacement: fileURLToPath(new URL('./src/engine/soccer-raw.artifact.ts', import.meta.url)) },
            { find: /^(\.\.?\/)+soccer-lazy$/, replacement: fileURLToPath(new URL('./src/soccer-lazy.artifact.ts', import.meta.url)) },
          ],
        }
      : undefined,
    test: { globals: true, environment: 'node', testTimeout: 30000, hookTimeout: 120000, exclude: ['**/node_modules/**', '.claude/**', 'dist/**'] },
    // icons and launch images are for the installed web app, not the single-page artifact
    publicDir: artifact ? false : 'public',
    build: artifact
      ? {
          outDir: 'dist-artifact',
          rollupOptions: {
            external: ['react', 'react-dom', 'react-dom/client'],
            output: { format: 'iife', globals: { react: 'React', 'react-dom': 'ReactDOM', 'react-dom/client': 'ReactDOM' } },
          },
        }
      : // Claude 2026-11-01: es2022 for the top-level await that keeps soccer data out of the main chunk
        // (iOS Safari 15+)
        { outDir: 'dist', target: ['es2022', 'safari15', 'chrome89', 'firefox89', 'edge89'] },
  };
});
