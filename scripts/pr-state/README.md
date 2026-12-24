# The state file of a pull request

`pnpm pr:state --pr <n> --out <file>` writes the state of a pull request to a file and fails while a
review finding, a repeated kind of fault or a case of the family is open. You keep three tables in that
file. Each run writes the report above them again and leaves your part as it is. The first run writes
the empty tables.

Run it on a clean working tree, and keep the file outside the repository. It runs the tests that the
tables name, also a test that starts Godot.

## When it fails

- No Claude and no Codex review passed on the head. A Claude review counts when the `claude-review` label
  starts it. A `/claude-review` comment runs on the commit of the default branch, so it does not count.
- The body gives an added limit line no owner.
- A scope cut names no owner in the body, in an added line of a document or in an issue that the pull
  request closes.
- The head on GitHub is not the local one, or the working tree has a change.
- `--base` is not `<branch>` or `origin/<branch>` of the branch that the pull request goes into.
- A changed text file that REVIEW.md covers has no local review of its present text.
- One of the three tables leaves a finding, a repeated kind of fault or a case of the family open.
- The tables change while the command runs their tests.

The report lists the checks and the startup failures of the head, but they do not make it fail. A run that
`workflow_run` starts, such as Labeler, uses the commit of the default branch: check it in GitHub Actions.

## The family

One row for each case of the engine code that the change ports: an overload, a light type, an import
form, or an input of a sort or of a cache key. Write the table before the code: `pnpm pr:state --out <file>`
writes the empty one with no pull request. A change that ports no engine code has one row, which says why
with `does not apply:`.

```markdown
## Family

| Case | Source | Covered by |
| --- | --- | --- |
| LOD of the surface | render_forward_clustered.cpp:869 | `packages/a/src/run.test.ts > the merge rule > splits on the LOD` |
| Sky | sky.cpp:12 | does not apply: the sky draws alone |
| Decal | decal.cpp:3 | #1788 |
```

`Covered by` holds a test that passes, `does not apply:` with the reason, or the issue that owns the case.

## The review findings

One row for each comment that Claude, Codex or the owner left on the diff, by the id at the end of its
link. A finding of `pnpm review:local` takes the reference that its report prints: the commit, the base
and a hash of the finding. An important finding and a pre-existing one need a row. A nit of a local
review needs none: the report lists it. A nit of the GitHub review has a row, and can be `left`.

```markdown
## Review findings

| Comment | Finding | Kind | Outcome | Proof |
| --- | --- | --- | --- | --- |
| 4985001866 | A run ignores its LOD | merge rule | fixed | 46cbf032 |
| 4985002490 | A run ignores its light mask | merge rule | fixed | 46cbf032 |
| 4985003794 | A block takes short words | block size | declined | `packages/a/src/block.test.ts > refuses short words` |
| 0292412a-11484922-5e884898 | A map keeps a scene | memory | filed | #12, on main at `packages/a/src/map.ts:67` |
| 4985002485 | The same LOD fault | merge rule | duplicate | 4985001866 |
| 4985004410 | A long name | name | left | It is the name that three gives it |
```

- `fixed` names a commit that the pull request adds after the one the reviewer read. A fix is a new commit:
  after an amend or a rebase the branch no longer holds that one, and the row fails. A new branch with the
  name of an old one has its log too, so delete that log in `.review-local/` before the first review.
- `declined` names a test that passes, or a measurement, which is a command, a colon and its number:
  `` `pnpm ref:diff scenes/a.tscn`: 0 px over 2/255 ``.
  A script of the `ref:` or `perf:` group, `test:perf` and `check:bundle-size` count as one. A reason
  alone does not decline a finding.
- `filed` names the issue and the line that holds the fault on main, in the commit of main that the branch
  grows from. Fix a fault on a line that the pull request adds, or next to one that it removes without a
  new one in its place. Such a fault is filed only when a Claude review calls it pre-existing. A legacy
  format or a rare case gets no issue. Write `no issue:` and that reason in its place:
  `` no issue: only a TileMap of format 1, on main at `packages/a/src/map.ts:67` ``.
- `duplicate` names a finding whose row is `fixed`, `declined` or `filed`. Both are on one commit, or the
  fix came after both. The same finding on a commit that holds the fix is no duplicate, because the fix
  did not hold. A fault that you cannot file is no duplicate of a filed one either.
- `left` is for a finding that Claude calls a nit, and gives the reason. Do not push for nits alone: each
  push needs a new review, and each review finds new nits. Fix them with the next important or
  pre-existing finding.

`Kind` is what a check could find: `merge rule`, `nested render`, `memory`. Give two findings one kind
when one check would find both. The kind `text` is for the words of a comment or a document. It needs no
check, because no test reads them.

## The checks

One row for each kind with two faults or more, of which the pull request fixes at least one. A declined
finding, a duplicate and a nit that is left are no fault of their own.

```markdown
## Checks

| Kind | Check |
| --- | --- |
| merge rule | `packages/a/src/run.test.ts > the merge rule` |
```

The check is a suite with at least one passed case for each fixed fault of its kind. The pull request adds
or extends it after the last fault that it did not find, a duplicate included. For a lint rule or a
script, name its test. A named test that fails is a fault of the state file, whatever row names it.

## The local review

`pnpm review:local` starts one `/code-review` for each group of changed files, with the bar, the model and
the effort that `.github/workflows/claude-review.yml` has at the base. A session reads files and git, starts reviewer
agents, and has the one fetch that brings it `REVIEW.md`. It edits no file and writes nothing on GitHub.
It runs no hook and no inline command of the branch.

A session loads the project instructions, settings, skills and agents of the checked-out branch, and each
can change what the session does or may do. The command trusts the ones of the base, and stops when the
branch changes a `.claude` folder, an `AGENTS.md`, a `CLAUDE.md` or a `CLAUDE.local.md`. Read those changes. If you trust them,
run the command again with `--trust-branch`.

The command logs each finished group in `.review-local/`, with git's hashes of each file where its diff
starts and at the reviewed commit. `pr:state` fails while a changed text file that REVIEW.md covers has no
finished review of its present text. Run `pnpm review:local` after the last commit, before you ask for a
Claude or a Codex review.

A session also names, for each test that the diff adds or changes, a change of the code that makes the test
fail. A test with no such change is an important finding.

The first review of a file reads its whole change. After a fix, the next run reads only what changed in
the file since its last review, and asks what the fix breaks or leaves half fixed. A second review of a
whole file finds something new each time in code that the fix did not touch, so it never ends. A fix is a
new commit: after an amend the run reads from the last review that the branch still holds. When main
changes the file too, a merge of main starts its review again. The command first prints the important and
the pre-existing findings of earlier reviews, since a fix can close one of them alone. You are done when
each important and each pre-existing finding is fixed, declined with its proof or filed, and no file waits
for a review. A nit needs no fix.

### With no sign-in of `claude`

When `claude auth status` shows no sign-in, every session ends with an error. Review the groups in
subagents of your own session:

1. Run `pnpm review:local --prompts`. It writes the prompt of each group in `.review-local/` and prints
   the path of each. It stops while an answer that a subagent saved for this commit waits for `--answers`.
2. Start a `local-review` subagent for each prompt, all at once, with the path of its prompt as its task.
   Each subagent saves its answer beside its prompt.
3. When every subagent has ended, run `pnpm review:local --answers`. It logs each group whose answer reads,
   and removes each answer that it refuses.
4. If a group failed, do the step that `--answers` prints for it.
5. If you did step 4, go back to step 3.

The `local-review` agent has the model and the effort of the GitHub review, and its prompt holds the
bar. `--prompts` stops for a changed `.claude` folder too. The `/code-review` skill follows REVIEW.md
only in a session that starts in the repository. So the subagent reads REVIEW.md from the default branch,
and checks each finding of the skill against it.

The Bash of a subagent runs any command, and it has the Write tool. Only the words of its agent and its prompt keep it
to reads and the one write of its answer. The sessions of the command find more: on one change with 12
known faults, they found 8 and the subagents found 3.
