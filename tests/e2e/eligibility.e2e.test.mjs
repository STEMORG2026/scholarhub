// The eligibility comparison, end to end, against the real catalog and the real
// requirements file.
//
// Every other test in this repo stops at a boundary: `compare.test.js` feeds
// `compareGpa` hand-built rules, `requirements.test.js` spawns the validator, and
// `render-smoke.mjs` renders a view and throws the result away. Nothing asserted
// that a reader's real input produces a real verdict for a real record — so a
// break in the seam between them (a mapper that stopped mapping, a catalog id the
// requirements file keys differently, a rule kind the engine does not recognise)
// could pass every existing gate.
//
// This is a **journey**, not a unit test. It runs the same calls the panel makes,
// in the same order, over the files that ship:
//
//   transcript text -> extractGpa -> a confirmed value -> indexRequirements
//   -> requirementFor (inside compareAllGpa) -> verdicts -> summarise
//
// It is deliberately not a browser test: this project has no DOM in its toolchain
// and no test may add one to the first-load path. The component above these
// modules is a thin arrangement of state — the decisions live here, which is what
// the repo's "put anything worth testing in a plain .js module" rule buys.
//
// The assertions are named records, not counts alone. "3 met" is satisfied by any
// three; `tu-delft-van-effen` meeting a top-10% bar is the claim a reader acts on.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { extractGpa } from '../../src/ingest.js';
import { compareAllGpa, parseClassRank, UNKNOWN_REASONS, VERDICT_LABEL } from '../../src/compare.js';
import { indexRequirements, summarise } from '../../src/requirements.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (relative) => JSON.parse(readFileSync(join(ROOT, relative), 'utf8'));

const catalog = readJson('data/scholarships.json');
const requirements = readJson('data/requirements.json');
const index = indexRequirements(requirements);

// A transcript as a reader's own file would parse to after `readDocument`, with
// the label/value shapes the extractor supports.
const TRANSCRIPT = [
  'UNIVERSITY TRANSCRIPT',
  'CGPA: 3.62 / 4.0',
  'IELTS: 7.0 (L7.5 R7.0 W6.5 S7.0)',
].join('\n');

/** The confirmed GPA, read the way the panel reads it: a proposal, then a confirm. */
function confirmedGpaFrom(text) {
  const proposals = extractGpa(text);
  assert.ok(proposals.length > 0, 'the transcript yielded no GPA proposal at all');
  const proposal = proposals[0];
  // Nothing is proposed with less than a scale: an unscaled number cannot be
  // compared and the panel does not offer it as a comparison value.
  assert.equal(proposal.field, 'gpa');
  assert.equal(proposal.scale, 4, 'the scale was lost in extraction');
  return { value: proposal.value, scale: proposal.scale };
}

const meets = (result) => Object.entries(result).filter(([, r]) => r.verdict === 'meets').map(([id]) => id).sort();
const fails = (result) => Object.entries(result).filter(([, r]) => r.verdict === 'fails').map(([id]) => id).sort();

test('journey 1: a confirmed GPA produces a verdict for every shipped record', () => {
  const gpa = confirmedGpaFrom(TRANSCRIPT);
  assert.deepEqual(gpa, { value: 3.62, scale: 4 }, '3.62 / 4.0 was not read as 3.62 on a 4-point scale');

  const result = compareAllGpa(catalog, gpa, index);

  // Every record is answered, and no record is answered silently.
  assert.equal(Object.keys(result).length, catalog.length, 'a record was skipped');
  for (const [id, r] of Object.entries(result)) {
    assert.ok(VERDICT_LABEL[r.verdict], `${id} produced a verdict with no label: ${r.verdict}`);
    assert.equal(typeof r.sentence, 'string', `${id} produced no sentence`);
    assert.ok(r.sentence.length > 0, `${id} produced an empty sentence`);
    if (r.verdict === 'unknown') {
      assert.ok(UNKNOWN_REASONS.includes(r.reason), `${id} produced an undeclared reason: ${r.reason}`);
    } else {
      assert.equal(r.reason, null, `${id} is ${r.verdict} but carries a reason`);
    }
  }

  // The three records a 3.62/4 clears, by name. These are real sourced thresholds:
  // 3.1 (MEXT, Nepal mission), 2.64 (GKS, the /4 branch of four) and 3.0 (KAUST).
  assert.deepEqual(meets(result), ['gks-graduate', 'kaust-fellowship', 'mext-research-students']);
  assert.deepEqual(fails(result), [], 'nothing in this catalog has a threshold 3.62 fails on a 4-point scale');
});

test('journey 1: each record explains itself, and the four "no number" facts stay apart', () => {
  const result = compareAllGpa(catalog, confirmedGpaFrom(TRANSCRIPT), index);

  // A rank bar with no rank recorded asks for the missing input instead of
  // guessing — and this is the comparison that runs backwards, so an invented
  // answer would flatter the reader.
  assert.equal(result['tu-delft-van-effen'].verdict, 'unknown');
  assert.equal(result['tu-delft-van-effen'].reason, 'unresolvable');
  assert.match(result['tu-delft-van-effen'].sentence, /top 10/);
  assert.match(result['tu-delft-van-effen'].sentence, /class position/);

  // The award sets no bar of its own and names who does.
  assert.equal(result['chevening-scholarship'].reason, 'delegated');
  assert.match(result['chevening-scholarship'].sentence, /UK university/);

  // Checked, and the page publishes nothing — distinct from "nobody looked".
  assert.equal(result['gates-cambridge'].reason, 'not-published');

  // The provider states there is no threshold.
  assert.equal(result['pec-pg-brazil'].reason, 'no-requirement');

  // A criterion is weighed, but no figure is published.
  assert.equal(result['kth-scholarship'].reason, 'criterion-only');

  // The one record with no sourced entry at all, and it must say so rather than
  // borrow a number from anywhere.
  assert.equal(result['csc-government-scholarship'].reason, 'not-recorded');

  // The two that sound alike and must not read alike.
  assert.notEqual(
    result['pec-pg-brazil'].sentence,
    result['csc-government-scholarship'].sentence,
    '"no threshold exists" and "we did not record one" share a sentence',
  );
});

test('journey 2: a class position answers the rank bars, and the boundary is not inverted', () => {
  const gpa = confirmedGpaFrom(TRANSCRIPT);

  // What the profile field accepts, and what it refuses.
  const rank = parseClassRank('8 of 120');
  assert.equal(rank, 6.67, '8th of 120 is the top 6.67%, not 8%');

  const withRank = compareAllGpa(catalog, gpa, index, rank);
  // A position unlocks the two top-10% bars (and, at this distance, the 33 and
  // 35 percent ones too — asserted below).
  for (const id of ['tu-delft-van-effen', 'eth-excellence-scholarship']) {
    assert.equal(withRank[id].verdict, 'meets', `${id} must meet a top-10% bar in the top 6.67%`);
    assert.match(withRank[id].sentence, /top 6\.67%/);
  }
  // No *rank* bar is left waiting for a rank once one is recorded. Exactly one
  // record stays `unresolvable`, and for an unrelated reason: Fulbright publishes
  // "60% aggregate", which cannot be compared against a 3.62/4 GPA without a
  // conversion the provider never states. Naming it here keeps the count honest —
  // asserting "gone entirely" would be false, and silently allowing any number of
  // leftovers would hide a rank rule that failed to pick the value up.
  const stillUnresolvable = Object.entries(withRank)
    .filter(([, r]) => r.reason === 'unresolvable')
    .map(([id]) => id)
    .sort();
  assert.deepEqual(stillUnresolvable, ['fulbright-foreign-student']);
  assert.equal(meets(withRank).length, 7, 'the rank added fewer than the four records it can answer');

  // The whole point of a backwards comparison, measured on real thresholds:
  // DAAD EPOS wants the upper third (33), MS² the best 35%. A reader at 33.33%
  // is OUTSIDE 33 and INSIDE 35, so the two must disagree.
  const at3333 = compareAllGpa(catalog, gpa, index, 33.33);
  assert.equal(at3333['daad-epos'].verdict, 'fails', '33.33% is not inside the upper third');
  assert.equal(at3333['ms2-emjm'].verdict, 'meets', '33.33% is inside the best 35%');

  // Move the reader down and MS² turns over as well — the bar discriminates on
  // both sides rather than passing everyone.
  const at40 = compareAllGpa(catalog, gpa, index, 40);
  assert.equal(at40['ms2-emjm'].verdict, 'fails');
});

test('journey 3: the summary strip counts exactly what the comparison produced', () => {
  const gpaOnly = compareAllGpa(catalog, confirmedGpaFrom(TRANSCRIPT), index);
  const strip = summarise(gpaOnly);

  assert.equal(strip.meets, 3);
  assert.equal(strip.fails, 0);
  assert.equal(strip.unknown, catalog.length - 3);
  // The histogram is a partition of the unknowns, not a separate tally: a reason
  // counted twice (or a verdict counted under a reason) would pass a spot check
  // and mislead the one line a reader reads first.
  const byReason = Object.values(strip.byReason).reduce((a, b) => a + b, 0);
  assert.equal(byReason, strip.unknown, 'the reason histogram does not partition the unknowns');
  assert.equal(strip.unknown + strip.meets + strip.fails, catalog.length, 'the strip lost a record');
});
