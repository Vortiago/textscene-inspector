# Exports check

`pnpm exports:check` fails a new export under a package's `src/` that fewer than three test cases
beside it call. `caseCounts/` runs those tests with Vitest and counts the cases:

- `countedExportsPlugin.mjs` gives the tests beside a module a copy whose added exports are counted.
  Every other importer keeps the real module, so a mock of it in another test reaches production code.
- `countedExport.mjs` records a call, a construction, a static call or an `instanceof` on the running case.
- `countCases.mjs` runs the tests of one package and adds up the cases.

`fixture/paint.mjs` has one export for each way a running case reaches one, so one run counts them all.
`fixture/primer.mjs` has the export that a `beforeAll` calls.

A failed case counts, since the test gate reports the failure. A skipped case does not run, so it
does not count. A test file that runs no case because of an error is a finding of its own.

A push whose commits are not in the working tree leaves the check to CI, because the tests on disk
belong to another commit.

## What the check credits to every case

Vitest runs a call outside a case before the cases that read its result. Such a call, as in a
`beforeAll` or a table of rows, counts for each later case of its file. A case that does not read the
result counts too.

Concurrent cases share the thread. A call from one counts for each case that runs at that moment.

## What the check does not credit

- A case in a test file with another name, and a case that reaches the export only through another
  module, such as a shared testkit. List such an export in `exportsTestedElsewhere.mjs`.
- A case that names an export and does not call it.
