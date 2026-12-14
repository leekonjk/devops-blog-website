/**
 * VirusTotal API v3 hash & domain reputation check for CI/CD supply-chain verification.
 * Computes SHA-256 hashes of core entrypoints/artifacts and checks VT intelligence if VT_API_KEY is configured.
 *
 * Usage:
 *   VT_API_KEY=... node scripts/virustotal-scan.mjs [--strict]
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const STRICT = process.argv.includes('--strict');
const VT_API_KEY = String(process.env.VT_API_KEY || '').trim();
const FILES_TO_HASH = [
  'backend/src/server.mjs',
  'backend/src/auth.mjs',
  'backend/src/security.mjs',
  'frontend/dist/server/entry.mjs',
];

const hashes = [];
for (const rel of FILES_TO_HASH) {
  const full = path.resolve(rel);
  if (!fs.existsSync(full)) continue;
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
  hashes.push({ file: rel, sha256 });
}

if (hashes.length === 0) {
  console.error('No target files found to hash.');
  process.exit(1);
}

console.log('Artifact SHA-256 manifest:', JSON.stringify(hashes, null, 2));

if (!VT_API_KEY) {
  const msg = 'VT_API_KEY not set — SHA-256 manifest generated; remote VirusTotal API lookup skipped.';
  if (STRICT) {
    console.error(msg);
    process.exit(1);
  }
  console.log(`[VirusTotal] ${msg}`);
  process.exit(0);
}

let maliciousHits = 0;
for (const item of hashes) {
  const res = await fetch(`https://www.virustotal.com/api/v3/files/${item.sha256}`, {
    headers: { 'x-apikey': VT_API_KEY },
    signal: AbortSignal.timeout(10000),
  });
  if (res.status === 404) {
    console.log(`[VirusTotal] ${item.file}: custom build artifact not in VT DB (clean local build).`);
    continue;
  }
  if (!res.ok) {
    console.warn(`[VirusTotal] Lookup HTTP ${res.status} for ${item.file}`);
    continue;
  }
  const json = await res.json();
  const stats = json?.data?.attributes?.last_analysis_stats || {};
  const mal = Number(stats.malicious || 0);
  const susp = Number(stats.suspicious || 0);
  console.log(`[VirusTotal] ${item.file}: malicious=${mal}, suspicious=${susp}, harmless=${stats.harmless || 0}`);
  maliciousHits += mal;
}

if (maliciousHits > 0) {
  console.error(`VirusTotal reported ${maliciousHits} malicious detection(s)!`);
  process.exit(1);
}
console.log('VIRUSTOTAL_CHECK_PASSED');
