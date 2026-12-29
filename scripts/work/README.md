# Work rules

The work rules are two ESLint rules that keep the cost of a pass over user input linear. A user
scene or shader sets the length of each list they read.

- `work/no-nested-scan` fails a scan (`find`, `includes`, `indexOf`, `some`, `filter` and the like)
  of a list from outside a loop, inside a loop or a per-element callback over user input. It reads
  all of `packages/textscene-core/src`.
- `work/nested-loop-spends-work` fails a loop over a list from outside, inside a loop over user
  input, that does not call `spendCompileWork`, `spendLinesOf` or `spendGeometryWork` in the part that
  runs each pass. It reads the shader compile code, and the polygon union and partition in
  `godot/math`.

A budget ends a pass whose cost no file size bounds. `withCompileWork` ends a shader's compile.
`GeometryWork.tryRun` ends the merge of one physics body of a tile layer, and the layer warns.

`nestedScan.test.mjs` and `nestedLoop.test.mjs` hold one table of the syntax forms each rule decides:
the loop, the key of a lookup, the list and the start of a scan.

In a `@perFrame` function, index a list of objects with `StampedSet` from `@textscene/utils/stampedSet`.
A `Set` that a frame clears allocates a new table each frame. `StampedSet` holds no string or number.
A file in `packages/textscene-core/src/shaders` cannot import it (ADR-0072).

## Forms the rules do not catch

Each rule reads one function. These forms pass, by design:

- A scan in another function that the loop calls. The rule sees a call, not the scan inside it.
- A list that grows through an alias or a callee, as `const a = seen; a.push(x)` or `fill(seen)`.
  Only a `push`, `unshift`, `splice`, `set`, `add`, index write, `length` write or `truncate` on the
  name itself grows it.
- A name in capitals, or an import named in capitals, is a constant table, even when another module
  grows it.
- A scan whose start a pass assigns to any computed place, as `start = start + step`, counts as a
  resumed scan that walks its text once.
- A recursion that scans once per call.
- A scan whose callback is a parameter, or that another call returns, as `list.filter(isWanted)`
  inside `function f(list, isWanted)`, or `list.find(byName(name))`. The rule reads it as a `find` by value.
- A scan whose callback is a member of a declared name or of `this`, as `list.filter(checks.isWanted)`.
  A member of a global, as `Number.isNaN`, counts as a callback.
- `work/nested-loop-spends-work` reads a loop's bound from `.length` reads in the bound, its start,
  its `const` values and call arguments. A bound that a function returns, as `i < count(list)`, passes.

These forms fail although they may be linear, and take an `eslint-disable` line that names the bound:

- A lookup keyed by an element value, as `byKey.get(item)`, since a list may hold one value many times.
- A for-of over a `Map` itself, as `for (const [key] of map)`. A walk of `map.entries()` or
  `map.keys()` has a distinct key each pass.
- A spend in a helper function that the loop calls.
