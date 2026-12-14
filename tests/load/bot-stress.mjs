/**
 * Simulated crawler / fake bot load-test generator for capacity & Kubernetes HPA demos.
 * Measures RPS, HTTP status breakdown (200/404/429/5xx), and p50/p95/max latencies.
 *
 * Usage:
 *   node tests/load/bot-stress.mjs --url http://127.0.0.1:4321 --concurrency 25 --duration 10
 */

function parseArg(name, fallback) {
  const idx = process.argv.indexOf(name);
  if (idx !== -1 && process.argv[idx + 1]) return process.argv[idx + 1];
  return fallback;
}

const TARGET_URL = String(parseArg('--url', 'http://127.0.0.1:4321')).replace(/\/+$/, '');
const CONCURRENCY = Math.max(1, Math.min(200, Number(parseArg('--concurrency', '20'))));
const DURATION_SEC = Math.max(2, Math.min(300, Number(parseArg('--duration', '10'))));
const MAX_ERROR_PCT = Number(parseArg('--max-error-pct', '2'));

const BOT_ROUTES = [
  '/',
  '/search?q=unity',
  '/search?q=docker',
  '/category/unity/',
  '/category/cloud-devops/',
  '/robots.txt',
  '/rss.xml',
  '/api/health', // Intentional stealth-404 probe to verify resilience under bot scanning
];

const statusCounts = new Map();
const latencies = [];
let networkErrors = 0;
let totalRequests = 0;

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

async function worker(deadlineMs, workerId) {
  let step = workerId;
  while (Date.now() < deadlineMs) {
    const route = BOT_ROUTES[step % BOT_ROUTES.length];
    step++;
    const t0 = performance.now();
    try {
      const res = await fetch(`${TARGET_URL}${route}`, {
        headers: { 'User-Agent': `DevForgeLoadBot/1.0 (worker-${workerId})` },
        signal: AbortSignal.timeout(8000),
      });
      await res.arrayBuffer();
      const dt = performance.now() - t0;
      latencies.push(dt);
      statusCounts.set(res.status, (statusCounts.get(res.status) || 0) + 1);
    } catch {
      networkErrors++;
    } finally {
      totalRequests++;
    }
  }
}

console.log(`Starting bot stress test -> ${TARGET_URL} (concurrency=${CONCURRENCY}, duration=${DURATION_SEC}s)`);
const startMs = Date.now();
const deadlineMs = startMs + DURATION_SEC * 1000;
await Promise.all(Array.from({ length: CONCURRENCY }, (_, i) => worker(deadlineMs, i)));
const elapsedSec = Math.max(0.001, (Date.now() - startMs) / 1000);

latencies.sort((a, b) => a - b);
const server5xx = [...statusCounts.entries()]
  .filter(([code]) => code >= 500)
  .reduce((acc, [, n]) => acc + n, 0);
const failCount = networkErrors + server5xx;
const errorPct = totalRequests > 0 ? (failCount / totalRequests) * 100 : 100;

const report = {
  target: TARGET_URL,
  durationSec: Number(elapsedSec.toFixed(2)),
  concurrency: CONCURRENCY,
  totalRequests,
  rps: Number((totalRequests / elapsedSec).toFixed(1)),
  statuses: Object.fromEntries([...statusCounts.entries()].sort((a, b) => a[0] - b[0])),
  networkErrors,
  errorPct: Number(errorPct.toFixed(2)),
  latencyMs: {
    p50: Number(percentile(latencies, 50).toFixed(1)),
    p95: Number(percentile(latencies, 95).toFixed(1)),
    max: Number(percentile(latencies, 100).toFixed(1)),
  },
};

console.log('LOAD_TEST_RESULT', JSON.stringify(report, null, 2));
if (errorPct > MAX_ERROR_PCT) {
  console.error(`Error percentage ${errorPct.toFixed(2)}% exceeded limit ${MAX_ERROR_PCT}%`);
  process.exit(1);
}
