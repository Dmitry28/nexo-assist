# GitHub Workflow & Conventions

## Language

- **English** — everything on GitHub (PR titles/bodies, commit messages, issue text, review
  comments), all code and comments, `README.md`, `docs/PRODUCT.md` and all of `docs/llm/`.
  The repo is public; its readers are other developers.
- **Russian** — exactly three owner-facing docs, because the owner reads them while learning:
  [PRODUCT_PLAN.md](../../PRODUCT_PLAN.md), [PRODUCT_TECH.md](../../PRODUCT_TECH.md),
  [DEPLOY.md](../../DEPLOY.md). Nothing else.

## Branch Flow

- Branch off `dev`; never commit straight to `dev` or `main`.
- **Two branches, two roles:** `dev` is where everything integrates and is tested locally before
  a release; `main` is production — a push to it deploys. Nothing reaches `main` except a merge
  of `dev`.
- **Cut every branch from `dev`, never from another still-open branch** — otherwise this PR carries
  the other one's commits and its review. A step that genuinely cannot work without the previous
  one belongs in the same PR.
- PRs target `dev`. Promote `dev → main` only after the change was **run and tested locally** —
  that merge is the release, and it deploys to production.
- One PR may bundle several steps — keep them as separate, focused commits.
- **`* [new branch]` when pushing a branch you already pushed means the remote one is gone** —
  usually its PR merged and `--delete-branch` removed it, and the push re-creates it with commits
  already on `dev`. Check the PR state (`gh pr view <n> --json state`) before doing anything;
  if it did merge, re-cut from `origin/dev` and carry over only what is genuinely new.

## Commits & PR Text

- Message format → [../commands/git/rules/changes-message-format-rules.md](../commands/git/rules/changes-message-format-rules.md).
- Generate a commit with `/git-commit`, a PR description with `/pr-description`.
- The pre-commit hook (husky + lint-staged) runs ESLint `--fix` + Prettier on staged `.ts` and
  Prettier on staged docs/configs (globs: `lint-staged` in `package.json`).
- Correcting a PR or issue comment → **edit the existing one**, never post a second.
- Stage every file of the change, then check the commit with `git show --stat HEAD` — why:
  [commit-local-changes.md § After committing](../commands/git/commit-local-changes.md#after-committing).

## Calling the API

- Pass a multi-line body as a **file** (`gh pr create --body-file <path>`, `curl -d @<path>`) —
  never a heredoc or `-d "$(…)"`. Command substitution swallows the builder's failure: the request
  still fires, with an empty or mangled body.
- **An empty answer is not evidence of empty data** — a failed call behind `| jq` prints nothing, a
  wrong path yields `[]`, an ignored filter parameter returns everything, and a listing can omit a
  field the dedicated endpoint has. Check the raw body once before believing it, and never turn a
  failed call into a negative result: retry, then report what could not be fetched.

## Fresh-Eyes Review Gate

Before **every PR** and again before **every merge** (owner, 2026-11-28), review the result, the
PR with its comments and the task in isolation — a fresh, non-fork subagent given only the diff, the PR comments and
the task, judged by the [logic-review](logic-review.md) and [code-review](code-review.md)
criteria, with [workflow.md](workflow.md) fully followed. Then a separate pass over every `.md` the change
touches: correct, minimal, no duplication, nothing the AI already knows
([llm-skills-guide.md](llm-skills-guide.md)).

## PR Lifecycle

1. **Full pre-PR review**: the post-completion review
   ([workflow.md](workflow.md#post-completion-checklist) steps 4–6) over the whole branch
   (`origin/dev...HEAD`), then the [fresh-eyes gate](#fresh-eyes-review-gate) — the gate is that
   review in isolation plus the `.md` pass; both catch cross-step issues the per-step reviews miss. Then push **once** and open the PR against `dev`
   (`gh pr create --base dev`).
2. Wait for required CI checks (`gh pr checks <n> --watch`). Then re-read the PR title and body
   against the final diff ([format rules](../commands/git/rules/changes-message-format-rules.md)
   § 2), and treat every PR comment and review as a review finding
   ([workflow.md § Post-completion checklist](workflow.md#post-completion-checklist) steps 5–6):
   fix `[H]`, log the rest, reply with the verdict.
3. Run the [fresh-eyes gate](#fresh-eyes-review-gate) again on the final PR.
   **Give the owner the PR link and wait for the merge approval** (§ Approval) — owner's rule,
   2026-10-06: the link comes before every merge, even under a standing "merge after review".
   Then merge and delete the branch (`gh pr merge <n> --merge --delete-branch`).
4. **Release** (separate approval): test the change locally against `dev`, then promote —
   `gh pr create --base main --head dev` → merge. That push to `main` is what deploys.
   **Local live run first — mandatory** (owner, 2026-10-16): green tests are not enough. Run what
   the release changes against the real sites from your machine — the changed sources' real
   `fetch` on a big search, the watch path it touches — and put the numbers (listings, `complete`,
   `capped`, time) in the release PR's «Pre-release checks». Why: the 500-listing window passed
   every test, and only a live kufar walk showed HTTP 429 on page 5 (fixed in #168 before it
   shipped). Paid rungs stay off in that run (unset their keys).
   **Everything, every release** (owner, 2026-10-20): not only the changed path — also (a) every
   source's `sample` search through its adapter, free rungs only, and every watched-item form
   (live, gone), so a shared change cannot break a source nobody touched; and (b) the release
   build started locally (`npm run dev:docker`, the dev bot) and seen to boot (`Bot @… started`,
   `Daily watch scheduled`), and (c) the changed user flows driven through `npm run sim:bot`
   (testing.md § The Bot End to End) — the bot's replies quoted in the PR. The owner's tap in the
   real Telegram is then a last look, not the test.
   **Items before searches:** kufar-travel answers 429 to the same IP for ~30 min after a few of
   its 500-listing walks (measured 2026-10-20) — check the watched-item forms first, then the
   searches, or the item check fails for a reason that is not the change.

## Approval

Wait for explicit approval to **commit** and, separately, to **merge**. A broad "do what you
think is right" is not either one. Once the owner approves a diff, you commit it yourself
(`/git-commit`). Between the two gates, opening the PR needs no approval.

**Push once, at the end.** Owner's instruction, 2026-09-09, repeated 2026-10-06: commit locally
as you go and push a single time, right before opening the PR — not after each commit. Fixes after
the PR is open are committed together and pushed once too.
It keeps the PR from being read while it is still growing, and it avoids the failure noted above:
five same-day PRs pushed one at a time raced with their own merges twice, each time re-creating a
deleted branch that then had to be rebased and cleaned up.

The two gates exist for different reasons: a commit is what the owner reviews, and merging
into `main` **auto-deploys to production** — so merge approval is never implied by commit
approval. Merging a feature branch into `dev` deploys nothing, but still needs its own approval;
the `dev → main` promotion needs a separate one again, after local testing.
Report the CI result, then ask. `git push --force-with-lease` on your own unmerged branch is fine
(that is how a mistake stays out of `dev`'s history; plain `--force` is denied in settings);
force-pushing `dev` or `main` is not.

NOTE: `.claude/settings.json` prompts on push, merge and destructive commands, not on `git commit` —
it is allowed without a prompt on purpose (the prompts were noise). Commit approval is therefore a
rule you follow, not a gate the harness enforces: still show the diff and wait.
