// Codex (OpenAI) · local, isolated Playwright coverage for match framing, owner
// previews and two signed clients. npm run qa:phone [-- fit touch football season gallery admin online].
// In the existing Review build, exercise this before merging. Normal npm test,
// release builds and Pages have no dependency on a system browser.
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const args = process.argv.slice(2);
const review = args.includes('--review');
if (review && (process.env.GITHUB_ACTIONS !== 'true' || process.env.GITHUB_EVENT_NAME !== 'pull_request')) process.exit(0);
const root = fileURLToPath(new URL('../../', import.meta.url));
const artifacts = review || !process.env.PS_QA_ARTIFACTS ?
  mkdtempSync(path.join(tmpdir(), 'perfect-season-')) : path.resolve(process.env.PS_QA_ARTIFACTS);
const env = { ...process.env, PS_QA_FIXTURES: path.join(artifacts, 'fixtures'), PS_QA_ARTIFACTS: artifacts };
delete env.PS_QA_BUILD_ROOT;
const want = args.filter(key => !key.startsWith('--'));
const cases = ['fit', 'touch', 'football', 'season', 'gallery', 'admin', 'online'];
if (want.some(name => !cases.includes(name))) throw Error('Choose from ' + cases.join(', '));
const selected = key => !want.length || want.includes(key);
async function run(script, params = [], overrides = {}) {
  console.log('Phone QA ·', path.basename(script), ...params);
  const code = await new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [script, ...params], {
      cwd: root, env: { ...env, ...overrides }, stdio: 'inherit', timeout: 360000,
    });
    p.once('error', reject);
    p.once('exit', resolve);
  });
  if (code !== 0) throw Error(script + ' exited ' + (code ?? 'on signal or timeout'));
}

if (review) await run('node_modules/typescript/bin/tsc', ['--noEmit']);
const host = '127.0.0.1';
const server = await createServer({ root, logLevel: 'error', server: { host, hmr: false, open: false } });
try {
  await server.listen();
  env.PS_QA_URL = 'http://' + host + ':' + server.httpServer.address().port + '/';
  console.log('Local phone QA artifacts', artifacts);
  if (selected('football')) await run('scripts/qa/astra-football.mjs');
  if (selected('touch')) await run('scripts/qa/astra-motion.mjs');
  if (selected('fit')) await run('scripts/qa/screen-fit.mjs', [], { PS_MATCH_ONLY: '1' });
  if (selected('season') || selected('admin') || selected('gallery')) {
    await run('scripts/qa/fixtures.mjs', ['make', '--profiles', 'standard']);
  }
  if (selected('season')) await run('scripts/qa/astra-season.mjs');
  if (selected('gallery')) await run('scripts/qa/astra-gallery.mjs');
  if (selected('admin')) {
    await run('scripts/qa/astra-admin.mjs', [], { PS_ADMIN_WIDTH: '320' });
  }
  if (selected('online')) await run('scripts/qa/online.mjs', ['nba', 'nfl', 'soccer']);
} finally {
  await server.close();
  if (process.env.PS_QA_INLINE === '1' || (review && process.env.GITHUB_HEAD_REF === 'feature/astra')) {
    const { reviewImages } = await import('./report.mjs');
    await reviewImages(artifacts, [
      ...['soccer','nfl','nba'].flatMap(sport =>
        ['opponent','error'].map(name=>'season-'+sport+'-'+name)),
      'season-soccer-setup','season-nfl-setup','season-soccer-champion','season-soccer-game',
      'touch-nba-393-charge','touch-soccer-393','astra-nfl-844x390-keeper','astra-nfl-320x568-keeper'
    ]);
  }
}
