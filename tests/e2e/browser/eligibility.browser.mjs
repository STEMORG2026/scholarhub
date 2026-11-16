// The eligibility flow, clicked through in a real browser, against the built app.
//
// `tests/e2e/eligibility.e2e.test.mjs` proves the *decisions* end to end, but it
// calls the modules directly — it cannot catch the failures that live between the
// modules and the reader: a panel that never mounts, a confirm button bound to the
// wrong proposal, a comparison that is computed and never rendered, a lazy chunk
// that 404s from `dist/`, a dialog whose gate hides the verdict. The render smoke
// test cannot catch them either: `renderToStaticMarkup` is synchronous, so the
// lazy `import()` of the requirements file never resolves and the panel renders
// its fallback while looking healthy.
//
// So this drives the shipped bundle with a real browser and asserts what a reader
// sees. It runs against `dist/` (the script builds first), not a dev server, so a
// base-path or chunk-splitting mistake fails here rather than in production.
//
// This file is deliberately **not** named `*.test.mjs`: the default `node --test`
// discovery would pick it up and the canonical `npm test` chain would start
// requiring a browser. It runs through `npm run test:browser`.
//
//   npm run test:browser
//
// The browser is Playwright's Chromium: `npx playwright install chromium`.

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright';

// `tests/e2e/browser/` is three levels below the project root.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const PORT = Number(process.env.E2E_PORT || 4319);
const BASE = 'http://127.0.0.1:' + PORT;

// The same transcript the module-level journey uses, so a disagreement between
// the two suites is a disagreement about the extractor or the engine, not about
// two different fixtures.
const TRANSCRIPT = [
  'UNIVERSITY TRANSCRIPT',
  'CGPA: 3.62 / 4.0',
  'IELTS: 7.0 (L7.5 R7.0 W6.5 S7.0)',
].join('\n');

const TU_DELFT = 'Justus & Louise van Effen Excellence Scholarship';

let server;
let browser;
let page;

async function waitForServer(url, timeoutMs = 30000) {
  const started = Date.now();
  let lastError = null;
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
      lastError = new Error('HTTP ' + res.status);
    } catch (error) {
      lastError = error;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('the preview server never answered at ' + url + ' (' + (lastError && lastError.message) + ')');
}

before(async () => {
  if (!existsSync(join(ROOT, 'dist', 'index.html'))) {
    throw new Error('dist/index.html is missing — run `npm run build` (or `npm run test:browser`) first');
  }

  const viteBin = join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  server = spawn(
    process.execPath,
    [viteBin, 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
    { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  // Keep the tail of the server output: a `--strictPort` collision and a crashed
  // preview look identical from the outside, and an empty error message is the
  // most expensive kind to debug.
  let log = '';
  server.stdout.on('data', (d) => { log += d; });
  server.stderr.on('data', (d) => { log += d; });
  server.on('exit', (code) => { if (code !== 0) log += '\npreview exited with code ' + code; });

  try {
    await waitForServer(BASE);
  } catch (error) {
    throw new Error(error.message + '\n--- vite preview output ---\n' + log, { cause: error });
  }

  try {
    browser = await chromium.launch();
  } catch (error) {
    throw new Error(
      'Chromium did not launch. Install it with `npx playwright install chromium`.\n' + error.message,
      { cause: error },
    );
  }
  page = await browser.newPage();
  page.setDefaultTimeout(15000);
});

after(async () => {
  if (page) await page.close().catch(() => {});
  if (browser) await browser.close().catch(() => {});
  if (server && !server.killed) server.kill('SIGTERM');
});

test('the built app renders the shipped catalog', async () => {
  const response = await page.goto(BASE, { waitUntil: 'networkidle' });
  assert.equal(response.status(), 200);
  assert.match(await page.title(), /ScholarHub/);

  const catalog = JSON.parse(readFileSync(join(ROOT, 'data', 'scholarships.json'), 'utf8'));
  const cards = page.locator('.scholarship-card');
  assert.equal(await cards.count(), catalog.length, 'the discover view did not render every record');
  // The lazy chunks behind the app resolved from `dist/`, not from a dev server.
  assert.equal(await page.locator('vite-error-overlay').count(), 0);
});

test('a reader records a class position, attaches a transcript, and confirms the GPA', async () => {
  await page.getByRole('button', { name: 'My profile' }).click();
  await page.getByPlaceholder('e.g. top 8%, or 8 of 120').fill('8 of 120');

  // The document is supplied in memory: no fixture file on disk, and the same
  // text file a reader would export from a transcript.
  await page.setInputFiles('#ingest-file', {
    name: 'transcript.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from(TRANSCRIPT, 'utf8'),
  });

  // The panel says what it read, then proposes a value with its evidence.
  await assert.doesNotReject(async () => {
    await page.getByText(/Read transcript\.txt/).waitFor();
  });
  const gpaProposal = page.locator('li.proposal', { hasText: '3.62 / 4' });
  assert.equal(await gpaProposal.count(), 1, 'no GPA proposal was offered for 3.62 / 4.0');

  await gpaProposal.getByRole('button', { name: 'This is right' }).click();

  // The confirmed value is shown as a chip, and the comparison strip appears.
  const chip = page.locator('.confirmed-chip', { hasText: 'GPA' });
  await chip.waitFor();
  assert.match(await chip.innerText(), /3\.62\s*\/\s*4/);
  assert.match(await chip.innerText(), /from transcript\.txt/);
});

test('the comparison strip counts what the catalog actually supports', async () => {
  const strip = page.locator('.gpa-compare');
  await strip.waitFor();

  const head = await strip.locator('.gpa-compare-head').innerText();
  // 3 records with a comparable figure + the 4 rank bars a top-6.67% position
  // answers = 7. The 43 that cannot be checked are counted, not hidden.
  assert.match(head, /^\s*Your GPA and class position against the catalog/);
  assert.match(head, /7 met · 0 not met · 43 not checkable/);

  // The lede separates four facts that a single "unknown" count would collapse.
  const lede = await strip.locator('.gpa-compare-lede').innerText();
  assert.match(lede, /25 weigh academic performance but publish no threshold/);
  assert.match(lede, /2 state no GPA threshold of their own/);
  assert.match(lede, /12 set no bar themselves and name who does/);
  assert.match(lede, /1 of 50 records here have not been sourced at all/);
});

test('the verdict reaches the record itself, with the provider wording', async () => {
  await page.getByRole('button', { name: 'Discover' }).click();
  // The card's action is an unnamed-by-aria button (`View details`), so it is
  // scoped to the card for the record being asserted rather than clicked by index.
  await page
    .locator('.scholarship-card', { hasText: TU_DELFT })
    .getByRole('button', { name: 'View details' })
    .click();

  const dialog = page.getByRole('dialog');
  await dialog.waitFor();

  // The row is labelled with what was actually compared — a class position, not a
  // GPA — and the verdict is the real one for a top-6.67% reader against a top-10%
  // bar.
  assert.match(await dialog.innerText(), /Your class position/);
  assert.match(await dialog.innerText(), /Requirement met/);
  assert.match(
    await dialog.innerText(),
    /Your recorded position, top 6\.67%, is within the top 10% this programme asks for\./,
  );
  // The provider's own sentence travels with the verdict.
  assert.match(await dialog.innerText(), /The provider writes:/);

  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
});

test('a record with no comparable figure says so instead of showing a verdict', async () => {
  await page
    .locator('.scholarship-card', { hasText: 'KTH Scholarship' })
    .first()
    .getByRole('button', { name: 'View details' })
    .click();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();

  const text = await dialog.innerText();
  assert.match(text, /Not checkable/);
  assert.match(text, /publishes no threshold for academic performance/);
  assert.doesNotMatch(text, /Requirement met|Requirement not met/);

  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
});

test('the confirmed value survives a reload, because it was written to this device', async () => {
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'My profile' }).click();

  const chip = page.locator('.confirmed-chip', { hasText: 'GPA' });
  await chip.waitFor();
  assert.match(await chip.innerText(), /3\.62/);

  // And the position is still in the profile field, unparsed, as the reader typed it.
  assert.equal(await page.getByPlaceholder('e.g. top 8%, or 8 of 120').inputValue(), '8 of 120');
});
