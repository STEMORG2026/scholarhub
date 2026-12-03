# Branch protection — what is enforced on `main`, and how to check it

Checked into the repository in v0.42.0 because until then the strongest control in this
project was **invisible to anyone reading it**. The gate has been proved repeatedly by
attempting a direct push and reading the rejection, but that proof lived in terminal
scrollback, not in the repository.

## The rule

**Nothing reaches `main` except through a pull request that passes five checks:**

| Required check | Owned by | What it decides |
|---|---|---|
| `verify` | `ci.yml` | The canonical local command — `npm test`, then `npm run build`. |
| `Branching Strategy` | `conventions.yml` | The branch is `<type>/<slug>`. |
| `Conventional Commits` | `conventions.yml` | Every commit in the range is a Conventional Commit. |
| `Every action is pinned to a commit SHA` | `action-pins.yml` | No workflow references a mutable action tag. |
| `browser` | `browser.yml` | `npm run test:browser` — the built app clicked through in headless Chromium. |

**A required check must be one a workflow on `main` actually produces, and that workflow must
trigger on `pull_request`.** A required check that nothing produces never reports, so the pull
request waits for it forever — a whole-repository deadlock rather than a red build, with nothing
visibly broken. All five above satisfy this; check it by name before adding a sixth.

**`browser` carries one ordering trap the others do not.** The check is produced by `browser.yml`,
so a pull request whose head predates that file shows **no** `browser` check and cannot merge until
it is rebased onto `main`. Nothing is broken in that case — the required check is simply absent —
which is exactly the deadlock shape described above, arriving through a branch instead of a
missing workflow. The remedy is a rebase (or a re-run once the branch contains the file), and the
promotion was made in the order this file prescribes: expectation in
`scripts/check-branch-protection.mjs` first, the verifier watched failing with
`expected to include "browser"`, then the live ruleset changed, then the verifier green.

## Where it lives

A **ruleset** named `main-protection` (id `24695557`), not classic branch protection.
Both systems apply as a union when both exist, so having only one is deliberate: two
sources of truth for the same rule is two places for it to drift.

## What the ruleset enforces

| Rule | Setting | Why |
|---|---|---|
| `required_status_checks` | the **five** contexts in the table above, `strict_required_status_checks_policy: true` | CI can be red and a merge still succeed without this — the gate was advisory until v0.30.0. Each context is a **job** name, not a workflow name, so renaming a job requires updating the ruleset in the same change or the gate waits forever. |
| `pull_request` | `required_review_thread_resolution: true` | An unresolved review comment blocks the merge. |
| `deletion` | — | `main` cannot be deleted. |
| `non_fast_forward` | — | History cannot be rewritten under anyone who has cloned. |
| `bypass_actors` | `[]` | Nobody bypasses, including the owner. |

Deliberately **not** set:

- **`required_approving_review_count`** is `0`, and **`require_code_owner_review`** is
  `false`. With one maintainer, requiring an approval would block every merge — GitHub
  does not allow an author to approve their own PR. See `.github/CODEOWNERS`.
- **`required_linear_history`** is absent. It forbids merge commits, and this repository
  merged with merge commits for its first 20 releases. Setting it without changing the
  merge method is a self-inflicted outage that only surfaces at merge time, after CI is
  green.

## How to verify it

```bash
npm run check:protection
```

That script reads the **live** ruleset from the GitHub API and fails if it does not match
the table above. A document describing a control is a claim; a script that reads the
control is evidence, and this file would otherwise go stale the first time someone
adjusted a setting.

It is **not** part of `npm test`, because it needs the network and `gh` authentication — a
gate that fails when the network is down is a gate people learn to ignore. It is instead a
job in `.github/workflows/conventions.yml`, so it runs on **every pull request and every
push to `main`** rather than only when somebody remembers to type it. That job sets
`GH_TOKEN` from `GITHUB_TOKEN` and asserts nothing beyond reading the ruleset.

Run it in the same breath as the direct-push probe:

```bash
SHA=$(git commit-tree "$(git rev-parse origin/main^{tree})" -p "$(git rev-parse origin/main)" -m "gate probe")
git push origin "$SHA:refs/heads/main"
# expect: ! [remote rejected] ... (push declined due to repository rule violations)
#         remote: - Required status check "<one of the five>" is expected.
```

The probe uses a **dangling commit object**, so nothing in the working tree or on any
branch moves. `git push origin main` with nothing to push prints `Everything up-to-date`
and proves nothing, and the usual alternative — commit and `git reset --hard` afterwards
— is a destructive operation on the branch being protected.

_Snapshot taken 2026-11-16 (v0.55.0 added `browser`); the script is the source of truth, not this file._
