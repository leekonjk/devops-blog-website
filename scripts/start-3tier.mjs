import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const frontendDir = path.join(root, 'frontend');
const entryPath = path.join(frontendDir, 'dist', 'server', 'entry.mjs');
const forceHotDev = process.argv.includes('--dev');

if (!forceHotDev) {
  const needsBuild = process.argv.includes('--build') || !fs.existsSync(entryPath);
  if (needsBuild) {
    console.log('Building production frontend bundle (no source maps or Vite dev endpoints)...');
    execSync(`${npmCmd} run build`, { cwd: frontendDir, stdio: 'inherit', shell: true });
  }
}

console.log(`Starting 3-Tier Blog Stack (${forceHotDev ? 'dev' : 'hardened production'} mode):`);
console.log('  Tier 3 (Database): SQLite at backend/data/blog.db (or PostgreSQL via DATABASE_URL)');
console.log('  Tier 2 (Backend):  http://127.0.0.1:4322 (private API)');
console.log('  Tier 1 (Frontend): http://localhost:4321\n');

const backend = spawn('node', ['--no-warnings', 'src/server.mjs'], {
  cwd: path.join(root, 'backend'),
  stdio: 'inherit',
  env: { ...process.env, PORT: '4322' },
});

const frontendArgs = forceHotDev ? ['run', 'dev'] : ['run', 'preview'];
const frontend = spawn(npmCmd, frontendArgs, {
  cwd: frontendDir,
  stdio: 'inherit',
  shell: true,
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
