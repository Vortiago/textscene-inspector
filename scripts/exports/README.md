# Exports check

`pnpm exports:check` fails a new export under a package's `src/` that fewer than three test cases
beside it call. `exportCases.mjs` counts the cases, and `exportCases.test.mjs` holds one table of the
syntax forms it decides: the case call, its body, its table and the names it reads.

## Forms the check counts as enough

A count too low would fail a tested export, so a case whose runs only a run knows meets the floor:

- An `it.each` or `describe.each` table that is not an array literal, holds a spread, or that the
  file grows.
- Cases that a loop, a `forEach` or a helper function of the test file declares.

## Forms the check does not credit

- A case in a test file outside the export's folder, and a case that reaches the export only through
  another module, such as a shared testkit. List such an export in `exportsTestedElsewhere.mjs`.
- A case whose body is a call that returns a function, as `it('a', makeCase(mix))`.
- A name that a declaration in a scope above it hides, even when the declaration is a mock of the
  same export.
