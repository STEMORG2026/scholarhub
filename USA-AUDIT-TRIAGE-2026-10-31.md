# USA audit of scholarhub, 2026-10-31 — verified triage

Tool: `Universal_Software_Auditor` **v2.28.8**, `deep` depth, ruleset `024ee53f…`.
Raw report: `USA-AUDIT-2026-10-31.md` (797 lines). Score **75.6/100** — band for
Beta / Growing is 60–85, so the score is *within band*.

**The scan is of commit `da0b262` — the tip at the time, one commit past the `v0.52.0` tag, not
the tree of today.** Five commits landed after it, all on 2026-11-16: `v0.53.0`, `v0.53.1`, `v0.54.0`, `v0.55.0` and the
e2e suite. So the report is a faithful description of the repository 22 days ago, and **three of
its findings were closed by work it never saw** — that is the single most useful thing in this
document, because a scanner re-run would silently drop them and leave the impression they were
never real.

Triaged 2026-11-16 against `v0.55.0`. Every finding below was checked against the current tree.
Checks that were *run* are marked with the command and its output; findings that could only be
reasoned about say so.

| | |
|---|---|
| Open findings | **35 distinct rules** — the report's summary says 2 FAIL + 34 MISSING = 36, but one of those is the same ADR finding under two IDs (`FND-005` and `ARCH-002`); the rest of this document counts it once |
| Verdicts | **7 real** (5 of them small or already-deferred) · **3 false positive** · **15 not applicable** · **3 closed since the scan** · **7 detector blind spot** = 35 |
| Judgement queue | 38 items — the 4 "assisted" ones are settled below; the rest are opinions with evidence |

---

## 1. The four "Immediate Action Required" items — one is invisible to the tool, one cannot apply, two are false positives

| Rule | Tool says | Verified reality |
|---|---|---|
| `INV-SEC-001` 🟠 HIGH | "Encrypted transport is backed by security headers" | **Not repo-actionable.** It is a static bundle with no server, no deployment and no TLS endpoint this repository owns — `release.yml` states the absence of a Pages site explicitly. Response headers belong to whoever hosts it. `index.html` carries no `http-equiv` CSP, and a `<meta>` CSP cannot express `frame-ancestors` or `report-to`, so it would be a partial control dressed as a fix. Unchanged from the 2026-10-09 triage. |
| `SEC-025` 🟠 HIGH | "Adaptive password hashing is present where auth exists" | **False positive.** No authentication, no accounts, no passwords. The only match is `AiSettings.jsx:93` — `type={reveal ? 'text' : 'password'}`, the mask on the reader's own API-key field. Nothing to hash. Unchanged from the 2026-10-09 triage; the rule fires on the word, not the concept. |
| `SUP-008` 🟠 HIGH | "Script-injection pattern at `conventions.yml:72,73`" | **False positive, and provably one this time.** Lines 72–73 *are the `env:` block*: `BASE: ${{ github.event.pull_request.base.sha }}` and `HEAD: …` sit under `env:`, and the `run:` step below uses `"$BASE..$HEAD"` as shell variables — the exact pattern the rule recommends. The regex matches `${{ }}` without checking its parent key. |
| `SUP-022` 🟠 HIGH | "SLSA provenance attestation file present" | **The control exists; the file does not, and does not need to.** `release.yml` runs `actions/attest-build-provenance@4d101475… # v4` over `scholarhub-dist.tar.gz` with `id-token: write` + `attestations: write`, so the provenance is Sigstore-signed and stored in GitHub's attestation API, where `gh attestation verify` reads it. The rule looks for `*.intoto.jsonl` **committed to the repo** — a file-shaped expectation for an API-stored artifact. The same applies to `SUP-024` (the signature is the attestation's, not a committed `.sigstore` bundle). `SUP-023` (a VSA) is genuinely absent and genuinely out of scope: there is no deployment to verify an artifact *into*. |

**So SPRINT 0 has no work in it.** Its two "stop the bleeding" items are a false positive, and a
header set that no repository-owned endpoint exists to carry.

---

## 2. Every open finding, checked

Legend: **REAL** · **FP** false positive · **N/A** not applicable to this project · **CLOSED**
true at scan time, fixed since · **BLIND** control exists, detector cannot see it.

| Rule | Sev | Verdict | Evidence |
|---|---|---|---|
| `INV-SEC-001` | 🟠 | N/A | No server, no deployment (see above). |
| `SEC-025` | 🟠 | FP | No auth; `AiSettings.jsx:93` is an API-key mask. |
| `SUP-008` | 🟠 | FP | `conventions.yml:72-73` *are* the `env:` block; `run:` uses `$BASE..$HEAD`. |
| `SUP-022` | 🟠 | BLIND | `release.yml:109` attests with OIDC; provenance lives in the attestation API. |
| `SUP-023` | 🟡 | REAL (deferred) | No Verification Summary Attestation. Nothing to verify an artifact *into*, since nothing is deployed; `actions/attest-build-provenance` produces the provenance `SUP-022` and `SUP-024` describe, and a VSA would assert a policy nothing here has. |
| `SUP-024` | 🟡 | BLIND | The attestation above **is** Sigstore-signed (`id-token: write`); there is no `.sigstore` bundle committed, because the signature is stored beside the attestation rather than in the tree. |
| `SEC-018` | 🟡 | N/A | Same as `INV-SEC-001`. |
| `REPO-006` | 🟡 | N/A | The app reads no environment variables. `grep -rn 'import.meta.env\|process.env' src scripts tests` → **one hit**, `E2E_PORT` in the browser test. An `.env.example` would document nothing. |
| `FND-011` | 🟢 | N/A | Same; no container, no devcontainer, no configuration to declare. |
| `FND-008` | 🟡 | CLOSED | `tests/e2e/browser/` exists as of `v0.54.0`. At `da0b262` there was no `tests/` directory at all — the finding was true then. |
| `TAS-003` | 🟡 | CLOSED | Same directory satisfies `tests/e2e/**`. |
| `TEST-007` | 🟡 | CLOSED | `tests/e2e/browser/eligibility.browser.mjs` — 6 Playwright journeys against the built app, now a required check. |
| `SUP-007` | 🟡 | **REAL** | Secret scanning exists only as a **local heuristic** in `githooks/pre-commit` (documented in that file as "NOT a substitute for real secret scanning"). Nothing in CI. See §3. |
| `FND-009` | 🟢 | BLIND | Coverage is configured — in `package.json`, not a config file: `node --test --experimental-test-coverage --test-coverage-lines=92 --test-coverage-branches=82 --test-coverage-functions=92`. The rule's pattern list is codecov/jest/vitest-shaped and does not include the native flags. |
| `TAS-005` | 🟢 | BLIND | Same evidence. Output is enforced, not merely produced. |
| `TEST-005` | 🟢 | BLIND | Same evidence — this is the *strongest* verdict, since the rule asks for enforced floors and the repo has them at 92 / 82 / 92. |
| `TAS-006` | 🟢 | N/A | It asks for `jest.coverageThreshold`. There is no jest. |
| `TAS-001` | 🟡 | N/A | 12 co-located `*.test.js` files. The rule requires `tests/unit/**` or the `*.unit.test.*` suffix; the tests exist, the naming does not match. |
| `TAS-002` | 🟡 | N/A | No database, queue or HTTP boundary to integrate against. |
| `TAS-010` | 🟡 | FP (false negative) | Failure is asserted by exit status and negative matching: **51** occurrences of `doesNotMatch` / `notEqual` / `notDeepEqual` / `rejects` across the co-located tests. The detector only knows `throws`. Documented in the 2026-10-09 triage; still true. |
| `TAS-004` | 🟢 | N/A | No API and no consumer to contract with. |
| `TAS-007` | 🔵 | REAL (deferred) | No mutation testing. Deferred in `v0.40.0` as a cost/benefit decision, not an oversight. |
| `TAS-008` | 🟢 | N/A | The rule asks for `forbidOnly`. `node --test` has no `.only`; `grep -rn '\.only(\|--test-only'` over `src tests githooks package.json .github/workflows` → **no hits**. Shrinkage is caught by consequence instead: the coverage floors, and the browser job's `pass N` count guard (`# pass 6` parsed, `< 1` fails). |
| `TAS-009` | 🔵 | REAL (small) | No retry budget is declared — because nothing retries. That is the right policy but it is unrecorded, and no flake rate has been measured. |
| `TAS-011` | 🔵 | N/A | `TEST-012` already passes ("test data comes from fixtures or factories"); fixtures are inline in the co-located tests and in `requirements.test.js`'s temp directories. The rule wants a `tests/fixtures/` directory. |
| `CICD-006` | 🟢 | N/A | No infrastructure. |
| `CICD-008` | 🟢 | N/A (deliberate) | No backend to receive a crash report, and the product's central promise is that reader data never leaves the device — shipping a crash reporter would contradict the thing the app is for. An `ErrorBoundary` is present and `WEB-006` passes. |
| `REL-003` | 🔵 | BLIND | Release notes are published: `gh release view v0.52.0` → name set, **body 3,119 chars**, 4 assets. Written by hand in `CHANGELOG.md` and the release page, not generated by the workflow the rule greps for. |
| `REL-004` | 🔵 | N/A | No staged rollout exists to gate; one static bundle, one version. |
| `DOC-006` | 🔵 | N/A | The onboarding path exists under other names: README *Quick start*, `CONTRIBUTING.md`, `AGENTS.md`. The rule wants a file called `ONBOARDING*`. |
| `WEB-003` | 🟢 | N/A | **No images are shipped.** `find src -type f \( -name '*.png' -o -name '*.webp' -o -name '*.svg' \)` → none; icons come from `lucide-react`. The 1.9 MB of PNGs in `docs/screenshots/` are documentation, never served, so LCP/CLS do not apply to them. |
| `WEB-005` | 🔵 | BLIND | Bundle size **is** monitored, and by a real gate: `ci.yml:110-113` fails the build when `dist/assets/index-*.js` exceeds **512,000 bytes** (the 500 kB limit plus rounding headroom). Hand-rolled in the workflow instead of the `size-limit` package, so the grep for `size-limit` finds nothing. |
| `CQ-013` | 🔵 | **REAL** | `eslint.config.mjs` has **no `complexity` rule** (verified by grep). The one open code-quality finding that is actually open. |
| `FND-005` / `ARCH-002` | 🔵 | REAL (deferred) | No `docs/adr/`. Decisions live in `CHANGELOG.md` and `AGENTS.md` at length. A preference, already declined once. |
| `FND-013` | 🔵 | N/A | `npm` scripts are the task runner and are the canonical entry point (`npm test`). A Makefile would be a second name for the same thing. |

---

## 3. What is actually worth doing, ranked by real consequence

**1. `SUP-007` — real secret scanning in CI.** The only finding here that guards a real failure
model: a credential in git history survives its deletion, and the local hook is explicitly a
heuristic (its own header says so, and it documents a near-miss where the first version failed to
match a planted key). The cost is now known rather than guessed: running the audit's own
recommendation over the history —

```
gitleaks detect --log-opts=--all     →  71 commits, 1 leak
  generic-api-key · src/chat.test.js:33 · "KEY = 'sk-test-…'"
```

— finds **one false positive**: `const KEY = 'sk-test-0123456789abcdef'`, a test fixture used to
assert that the key is sent in a header and never in the body. So adopting gitleaks needs one
`.gitleaksignore` fingerprint (or a rename to a sentinel the rule ignores) on day one, and that is
the honest price of the recommendation — a scanner that is not allowlisted is a scanner someone
deletes in week two.

**2. The 38-item judgement queue has never been touched.** Every row says `never` in *Last
reviewed*, and that column is what the tool uses to decide a review is overdue. This document
settles the four it could settle (§4). The other 34 are where the remaining real answers are.

**3. Accessibility is the largest unproven area.** `COMP-001/002/003`, `WEB-004/008` — 16 `<label>`,
23 `aria-label`, one `<main>`, one `<nav>`, 4 `alt` attributes, a documented focus trap in the
detail dialog, and a previously measured **8.15:1** contrast on the storage warning. That is
evidence of care, not of conformance: nothing runs axe or Lighthouse, so a regression is
invisible. The browser job added in `v0.54.0` is the natural host for it.

**4. `CQ-013`** — one rule in `eslint.config.mjs`, report-only at first, as the tool itself
suggests. Cheap; the codebase is small enough that it may report nothing.

**5. `CICD-004`** — no rollback is documented, because there is no deployment. `release.yml`
explains *why* there is none, and for a static bundle the procedure is `git revert` + re-release.
One paragraph, and it converts a blank into a decision.

**6. `DEP-002`** — production dependencies are clean (`npm audit --omit=dev` → **0
vulnerabilities**, enforced in `ci.yml`); development dependencies are not: **4** (3 moderate
`minimatch` via eslint, 1 high `zod` via `eslint-plugin-react-hooks`). Neither ships to a reader.
This is the correct trade-off and it is already encoded as one blocking check and one reporting
check; it is listed here so the number is not discovered later and treated as new.

---

## 4. The four "assisted" judgement items, settled with evidence

The tool says it can resolve these once allowed to run commands. They were run.

| Rule | Verdict | Evidence |
|---|---|---|
| `REPO-003` No secrets in git history | **PASS** | `gitleaks detect --log-opts=--all --redact` → 71 commits, 1 finding, the `src/chat.test.js` fixture above. No credential has ever been committed. |
| `DEP-002` No HIGH/CRITICAL advisories | **PASS for production, open for dev** | `npm audit --omit=dev` → 0; `npm audit` → 4 (1 high, dev-only). Same commands CI runs. |
| `ARCH-005` No circular imports | **PASS** | Import-graph walk over `src`: **25 modules, 30 relative imports, 0 cycles**. (An earlier attempt reported "0 cycles" from an empty graph because of a relative-vs-absolute path bug; the number above is from the corrected run.) |
| `DEP-005` Unused dependencies | **PASS** | All five production dependencies are imported: `react`/`react-dom` in the app, `@vitejs/plugin-react` in `vite.config.js`, `lucide-react` in `App.jsx` / `AiSettings.jsx` / `ErrorBoundary.jsx`, `vite` as the build tool. |

---

## 5. What the tool cannot see, and where this repo is stronger than 75.6 suggests

None of these are detectable by a static scan, and each is a real control:

- **The build is byte-reproducible.** `npm run build` twice, hashing every file in `dist/`:
  **7 files, identical**. `release.yml` packs with `--sort=name --mtime='@0'` and `gzip -n` for
  the same reason, and the checksum it publishes therefore means something. `SUP-017` is a
  judgement row; it is answered.
- **The merge gate verifies itself.** `.github/BRANCH-PROTECTION.md` states the policy,
  `scripts/check-branch-protection.mjs` reads the *live* ruleset, and `conventions.yml` runs that
  script on every pull request. Five required checks, `strict` policy, zero bypass actors.
  `SUP-012` asks whether the default branch is protected; the answer is auditable, in-repo, and
  checked by CI — which is more than the rule asks for.
- **Required review count is 0, deliberately.** Documented at `BRANCH-PROTECTION.md:52`: with one
  maintainer, requiring an approval blocks every merge, since GitHub does not let an author
  approve their own pull request. The compensating controls are the five required checks.
- **The linter runs at every tier.** `lint` is in `pre-commit`, in `pre-push` and in `verify`, and
  a missing tool is a failure rather than a skip.
- **Negative controls are the test discipline.** Every guard in this project was verified by
  planting its defect and watching it fail — the coverage floors, the `pass N` count guard, the
  secret-scan pattern, the bundle ceiling. `TAS-010` reports the opposite.

---

## 6. One-line summary

The report is accurate about the repository it scanned and wrong about what matters in it: its
SPRINT 0 contains no work (one false positive, one control that already exists in a shape it does
not read), three of its test-layout findings were fixed by five commits it never saw, and its one
genuinely valuable recommendation — real secret scanning in CI — arrives with a false-positive
allowlist cost it could not have known about, which is exactly what running it reveals.

**Status: triaged; `SUP-007` acted on in v0.56.0** — gitleaks over the full history, gating
`verify`. Its predicted cost was one allowlist entry and the real cost was a different one: the
first full run reported the same fixture twice, at `src/chat.test.js:27` and at this document's own
line 98 where it is quoted, so a commit-pinned `.gitleaksignore` fingerprint would have needed two
entries and a third after any edit to either file. v0.56.0 allowlists the sentinel in
`.gitleaks.toml` instead. Everything else here is untouched: axe in the browser suite, `CQ-013`, a
rollback paragraph, and re-running the scan to get a diff against a 6-commit-newer tree.
