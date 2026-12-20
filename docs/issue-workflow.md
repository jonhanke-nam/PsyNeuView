# Keeping the record on the issue

The issue is where the story of a piece of work lives. A pull request says
what changed in the code. The issue says why, what was decided, what the
pictures looked like, what shipped and what was left for later. Anyone
should be able to read one issue and know where things stand, without the
chat or the meeting it came from.

This page is the single source of truth for how that works. It applies to
everyone who works on the project: people, Claude sessions and builders
alike. The Mac app
([PsyNeuView-MacApp](https://github.com/jonhanke-nam/PsyNeuView-MacApp))
follows the same rules. Tracked as a process in #709.

## 1. Decisions

Design and scope decisions are written on the issue as a comment. Give the
date and who decided, by role ("the owner", "a maintainer"), not by name.
A decision made in a chat, a call or a review sheet isn't settled until it's
on the issue.

> **Decided 2026-12-20 (the owner):** the Run button stays on the left.
> Moving it is out of scope here.

## 2. The Picture log

Every design PDF or screenshot that gets reviewed goes into one comment on
the issue, called the **Picture log**. Add to that comment; don't start a new
one for each round. Each entry gives:

- the picture number,
- what it shows,
- the decision and its date,
- the PR that built it (once there is one).

```markdown
### Picture log

| # | Shows | Decision | PR |
|---|---|---|---|
| 1 | Toolbar with the new File menu | Approved, 2026-12-18 (the owner) | #945 |
| 2 | Settings opened from the PsyNeuView menu | Shorten the label, 2026-12-20 (the owner) | — |

![1. Toolbar with the new File menu](https://github.com/jonhanke-nam/PsyNeuView/releases/download/screenshots-review-2026-12-18/01-toolbar.png)
```

**Where the pictures live.** Upload them as assets on a prerelease, then
embed them with markdown:

```bash
gh release create screenshots-review-2026-12-20 --prerelease \
  --title "Screenshots for review, 2026-12-20" \
  --notes "Pictures for the issues' Picture logs." \
  01-toolbar.png 02-settings.pdf
```

The asset's address is
`https://github.com/jonhanke-nam/PsyNeuView/releases/download/<tag>/<file>`.
A PDF can't be shown inline, so link to it, and embed a PNG of its first page
if that helps.

**Check every picture before uploading. The repo is public.** Crop each
screenshot to the PsyNeuView window. Then look for anything private: other
apps or windows, personal paths (`/Users/<name>/…`), email addresses, names,
notifications. Crop or blur it, or retake the picture.

## 3. The closing comment

When a PR for the issue merges, whoever built it comments on the issue:

- **What shipped**, with the PR (`Shipped in #945.`).
- **Judgement calls**: anything decided while building that the issue didn't
  spell out.
- **What was left out**, each with the new issue it went to (see below).

Keep it short. A reader should know whether the issue is done without
opening the PR.

## 4. Left-out items and bugs noticed along the way

Anything left out of the work, and any bug noticed along the way, becomes a
new issue. Draft it first. The owner approves it before it's filed. Then link
it from the closing comment. Nothing should live only in a PR body or a chat.

## 5. CI catches

When CI catches a real bug, follow [CI catches](ci/catches.md#convention).
In short:

- **Every real catch** gets a row in [docs/ci/catches.md](ci/catches.md), the
  `ci-caught` label on the issue the PR is for, and a short comment on that
  issue: what was caught, the cause, and the fix with its commit.
- **Its own bug issue** only if the bug was already on `devel` or in a
  release, or if it wasn't fixed in that PR. A bug the PR itself made, and
  fixed before merging, is recorded on the PR's issue alone.
- **Flakes** (a test that fails without a bug behind it) get an issue with
  the `bug` and `testing` labels. A pass on re-run is not evidence of a flake;
  look at the failed run's report first.

## 6. After a release

After a release, candidate or final, each issue that shipped in it gets a
comment:

> Shipped in 0.42.0, through #945. Left open for the owner's review.

## 7. Closing

Only the owner closes issues, after reviewing the work. PRs say `Refs #N`,
never `Closes #N` or `Fixes #N` (which close the issue on merge), unless the
owner says otherwise for that issue.

## The PR checklist

The pull request template
([`.github/pull_request_template.md`](https://github.com/jonhanke-nam/PsyNeuView/blob/devel/.github/pull_request_template.md))
repeats the parts of this page that a PR touches, as a checklist.
