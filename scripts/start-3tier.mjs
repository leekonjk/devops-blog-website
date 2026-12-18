import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// Launches the local 3-tier stack. Every child process is started with an absolute
// executable path (the running Node binary) and a fixed argument list, never through a
// shell, so no argument can be interpreted as a shell command and no lookup in $PATH
// can pick up a different program.
const root = process.cwd();
const nodeBin = process.execPath;
const frontendDir = path.join(root, 'frontend');
const entryPath = path.join(frontendDir, 'dist', 'server', 'entry.mjs');
const forceHotDev = process.argv.includes('--dev');

// The Astro CLI installed in the frontend's own dependencies (what `npm run build/dev` runs).
const astroCli = path.join(frontendDir, 'node_modules', 'astro', 'bin', 'astro.mjs');

if (!forceHotDev) {
  const needsBuild = process.argv.includes('--build') || !fs.existsSync(entryPath);
  if (needsBuild) {
    console.log('Building production frontend bundle (no source maps or Vite dev endpoints)...');
    const build = spawnSync(nodeBin, [astroCli, 'build'], { cwd: frontendDir, stdio: 'inherit' });
    if (build.status !== 0) process.exit(build.status ?? 1);
  }
}

console.log(`Starting 3-Tier Blog Stack (${forceHotDev ? 'dev' : 'hardened production'} mode):`);
console.log('  Tier 3 (Database): SQLite at backend/data/blog.db (or PostgreSQL via DATABASE_URL)');
console.log('  Tier 2 (Backend):  http://127.0.0.1:4322 (private API)');
console.log('  Tier 1 (Frontend): http://localhost:4321\n');

const backend = spawn(nodeBin, ['--no-warnings', 'src/server.mjs'], {
  cwd: path.join(root, 'backend'),
  stdio: 'inherit',
  env: { ...process.env, PORT: '4322' },
});

// Same commands as the frontend's `npm run dev` / `npm run preview` scripts.
const frontendArgs = forceHotDev
  ? [astroCli, 'dev', '--host', '0.0.0.0', '--port', '4321']
  : [entryPath];
const frontend = spawn(nodeBin, frontendArgs, {
  cwd: frontendDir,
  stdio: 'inherit',
  env: {
    ...process.env,
    HOST: '0.0.0.0',
    PORT: '4321',
    BACKEND_URL: 'http://127.0.0.1:4322',
  },
});

function shutdown() {
  backend.kill();
  frontend.kill();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
