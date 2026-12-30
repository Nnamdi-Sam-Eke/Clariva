/**
 * Runs the tests as if it were awkward days and time zones: month ends, leap day, new year, the hour
 * after local midnight in Lagos, the extreme zones, and daylight-saving changeovers.
 *
 *   npm run test:dates          only the test files that touch dates (fast)
 *   npm run test:dates -- --all the whole suite for every scenario (slow)
 *   npm run test:dates -- --skip 4 --limit 3   a slice of the scenarios (handy when one fails)
 *
 * Each scenario sets CLARIVA_TEST_NOW and TZ; see src/test/setup.js. Exits 1 if any scenario fails.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const SCENARIOS = [
  ['2026-12-08T12:00:00Z', 'UTC', 'ordinary day'],
  ['2027-01-31T12:00:00Z', 'UTC', 'end of a 31-day month'],
  ['2027-02-28T12:00:00Z', 'UTC', 'end of February'],
  ['2028-02-29T12:00:00Z', 'UTC', 'leap day'],
  ['2027-03-31T12:00:00Z', 'UTC', '31 March (next month has 30 days)'],
  ['2027-05-31T12:00:00Z', 'UTC', '31 May'],
  ['2027-08-31T12:00:00Z', 'UTC', '31 August'],
  ['2027-10-31T12:00:00Z', 'UTC', '31 October'],
  ['2027-09-01T12:00:00Z', 'UTC', 'first of the month'],
  ['2026-12-08T23:30:00Z', 'Africa/Lagos', 'Lagos, 00:30 local the next day'],
  ['2027-06-30T23:30:00Z', 'Africa/Lagos', 'Lagos, just past local midnight on a month end'],
  ['2027-12-31T23:30:00Z', 'Africa/Lagos', 'Lagos, new year'],
  ['2028-02-28T23:30:00Z', 'Africa/Lagos', 'Lagos, into a leap day'],
  ['2027-06-15T23:30:00Z', 'Pacific/Kiritimati', 'UTC+14'],
  ['2027-06-15T00:30:00Z', 'Pacific/Pago_Pago', 'UTC-11'],
  ['2027-03-14T12:00:00Z', 'America/New_York', 'US daylight saving starts'],
  ['2027-11-07T12:00:00Z', 'America/New_York', 'US daylight saving ends'],
  ['2027-01-10T12:00:00Z', 'America/New_York', 'stays that span the March changeover'],
  ['2027-09-05T12:00:00Z', 'America/New_York', 'stays that span the November changeover'],
];

function testFiles(dir = 'src') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return testFiles(full);
    if (!/\.test\.jsx?$/.test(entry.name)) return [];
    return /new Date\(|Date\.now|toISOString|getMonth|getDate/.test(fs.readFileSync(full, 'utf8')) ? [full] : [];
  });
}

const all = process.argv.includes('--all');
const flag = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? fallback : Number(process.argv[at + 1]);
};
const chosen = SCENARIOS.slice(flag('skip', 0), flag('skip', 0) + flag('limit', SCENARIOS.length));
const files = all ? [] : testFiles();
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const failures = [];

for (const [now, tz, label] of chosen) {
  const run = spawnSync(npx, ['vitest', 'run', ...files], {
    env: { ...process.env, CLARIVA_TEST_NOW: now, TZ: tz },
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
  const output = `${run.stdout}${run.stderr}`.replace(/\u001b\[[0-9;]*m/g, '');
  const summary = (output.match(/Tests\s+.*$/m) || ['no result'])[0].trim();
  const ok = run.status === 0;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${now}  ${tz.padEnd(20)} ${label}  —  ${summary}`);
  if (!ok) {
    failures.push(label);
    output.split('\n').filter((line) => /^\s*×|FAIL/.test(line)).slice(0, 6).forEach((line) => console.log(`        ${line.trim()}`));
  }
}

console.log(failures.length ? `\n${failures.length} of ${chosen.length} scenarios failed.` : `\nAll ${chosen.length} scenarios passed.`);
process.exit(failures.length ? 1 : 0);
