// Verifies that site/src/data/rates.json contains the newest day Treasury has
// published. Run after the update job so a silently missed day fails the
// workflow instead of leaving the site stale.
//
// Usage: bun site/scripts/check-freshness.ts [path/to/rates.json]
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { parseYieldXml } = await import('../../api/src/utils/parse');

const TREASURY_XML_URL = 'https://home.treasury.gov/sites/default/files/interest-rates/yield.xml';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ratesPath = process.argv[2] ?? join(root, 'src', 'data', 'rates.json');

async function fetchTreasuryXml(): Promise<string> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(TREASURY_XML_URL, { signal: AbortSignal.timeout(30000) });
      if (!res.ok) throw new Error(`Treasury XML fetch failed: ${res.status}`);
      return await res.text();
    } catch (err) {
      lastError = err;
      if (attempt < 3) await new Promise(r => setTimeout(r, 15000));
    }
  }
  throw lastError;
}

const rates = JSON.parse(await readFile(ratesPath, 'utf8'));
if (!Array.isArray(rates) || rates.length === 0) {
  console.error(`Freshness check failed: ${ratesPath} is empty or not an array.`);
  process.exit(1);
}

const siteMax = rates.reduce(
  (max: string, row: { date?: string }) => (row?.date && row.date > max ? row.date : max),
  '',
);

const rows = parseYieldXml(await fetchTreasuryXml());
const treasuryMax = rows.reduce((max, row) => (row.date > max ? row.date : max), '');

if (!treasuryMax) {
  console.error('Freshness check failed: could not parse any dates from the Treasury XML.');
  process.exit(1);
}

if (treasuryMax > siteMax) {
  console.error(
    `Freshness check failed: Treasury has published ${treasuryMax}, but site data ends at ${siteMax}.`,
  );
  process.exit(1);
}

console.log(`Freshness OK: site data includes ${siteMax}; Treasury's latest is ${treasuryMax}.`);
