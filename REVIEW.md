# Review

Report only findings that clear this bar.

## What to report

A defect the change introduces and CI does not catch:

- A value that differs from Godot's for the same `.tscn`.
- A crash, hang, leak or lost error on a real input.
- A validator that rejects a scene Godot writes and loads.
- A bound without its engine `file:line` cite, or with the wrong tier (AGENTS.md).
- A broken AGENTS.md convention that no guard enforces.
- An untrusted value in a shell command, a path that escapes its root, or a widened webview CSP.
- A test that cannot fail, or that asserts rendered geometry under happy-dom.
- A line the change adds to a sheet, a document or a comment that records a limit of the feature it
  changes: "known limitation", "approximated", "not supported" or "stays in". The change fixes the
  gap, or the PR body names the open issue that owns it.

## What to skip

- Anything CI checks: ESLint, Prettier, `tsc`, `type-check:tests`, the conformance guards, `lint:scenes` and the golden images.
- A rule a script checks. CI and the push run each one:
  - The comment rules, a comment that names removed code, and a `@param` that names no parameter: `pnpm comments:check`.
  - A new export (a function, a class or a constant a wrapper builds) that fewer than three test cases beside it call: `pnpm exports:check`.
  - A shared helper without a `@canonical` tag, and a copy of a canonical helper: `pnpm exports:check`.
  - A `@canonical` tag on no export: `pnpm canonical --check`.
  - A new golden's header lines and its chapter entry: `pnpm check:goldens`.
  - A fixture scene's lint and its authored transforms: `scripts/lintFixtures.mjs`.
  - The webview size budget: `pnpm check:bundle-size`.
- Generated files, `pnpm-lock.yaml` and `scripts/vendor-godot-demos/text-resources/`.
- `.claude/rules/`, `.claude/skills/conventional-commits/` and `.claude/agents/ste-review.md`.
- Style and naming, unless a name states something false.
- Untouched code, unless the change makes it wrong.
- A finding without a concrete input.
- A missing issue number in a sheet, `GLOSSARY.md` or a code comment. Those carry no issue numbers.
  Accept a limit line when the PR body names its owning issue.
- A scope cut that names its owner. A scope cut is a line that puts work off, in an ADR, in another
  document under `docs/`, in the PR body or in an issue: an item of an `Out of scope` list, or a
  sentence with `not filed`, `follow-up`, `deferred`, `host input` or `a later issue`. Its line holds
  an issue number, or `no issue:` with the reason. `scripts/scope-cuts/` and `pnpm pr:state` check it.

## Severity

- 🔴 **Important**: a defect from "What to report". It blocks the merge.
- 🟡 **Nit**: a small real problem. Report at most five, and count the rest in the summary.
- 🟣 **Pre-existing**: a defect in touched code that the change did not cause. Report at most two.

## Evidence

- Name the triggering input and the wrong result.
- Cite every claim as a `file:line`, in the engine or here.
- Drop a finding that a guard, a test or a caller already handles.

## Coverage

- Read every hunk of the diff before you answer. A large diff is no reason to read part of it.
- End the summary with "Read every file.", or with the path of each file of the diff you did not read.

## Answer

- Give each finding its file, a line the diff shows, its severity and its text, without the emoji.
- Give one summary: the count per severity, and one line per Important finding.
- If a summary headed "Claude review" already exists, report Important findings only.
- Write to `.claude/rules/ste-rules.md`.
