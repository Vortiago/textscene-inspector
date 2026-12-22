# Contributing

## Set up

Follow [Build from source](docs/development.md#build-from-source). `pnpm install` also enables the hooks in `githooks/` ([githooks/README.md](githooks/README.md)).

## Pick the work

1. Find or open an issue.
2. For a large change, wait for the maintainer to agree.

## Make the change

- Follow the conventions in [AGENTS.md](AGENTS.md). [ARCHITECTURE.md](ARCHITECTURE.md) has the structure.
- Put each test next to the file it tests.
- Write code and docs to the rules in [.claude/rules/](.claude/rules/).

## Check it

The git hooks check each commit and push. `pnpm check` runs the push checks before a commit. CI
runs the full gate on the pull request, or the document checks alone where only documents are new
since code that passed. "Checks" in [AGENTS.md](AGENTS.md) has the exceptions. `pnpm validate` runs
the full gate locally.

## Open the pull request

- Use a [Conventional Commits](https://www.conventionalcommits.org/) title, for example `fix(parser): read a negative index`.
- End the description with `Closes #<issue>`.
- Keep one change per pull request.

## Report a vulnerability

Follow [SECURITY.md](SECURITY.md), not a public issue.
