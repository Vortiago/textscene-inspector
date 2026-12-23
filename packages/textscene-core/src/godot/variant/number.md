# The float grammar

`number.ts` transcribes the number grammar of Godot's own tokenizer
(`variant_parser.cpp`). This file records each clause with its source line and
the result measured on 4.6.3.

## `FLOAT_PATTERN_SOURCE`: one finite float component

The pattern is `-?\d+(?:\.\d*)?(?:[eE][-+]?\d*)?`, from `get_token`
(`variant_parser.cpp:420-481`). It is anchored, so `1.2.3` or a lone `-` fails,
and the caller throws or warns and falls back.

| Clause              | Source                                                                                            | Measured                                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `-?`                | `-` is consumed at :420. `+` is not, because a digit must follow (:424).                          | `+3` fails the load with `Unexpected character` (:506).                  |
| `\d+`               | Required: `.` starts neither a digit nor an identifier.                                           | `.5` fails the load. `5.` loads as 5.                                    |
| `(?:\.\d*)?`        | `READING_INT` takes one `.` into `READING_DEC` (:442), with zero or more digits.                  |                                                                          |
| `(?:[eE][-+]?\d*)?` | `READING_EXP` (:466-472) takes one sign and zero or more digits, and `as_double` reads the token. | `1e`, `1e-` and `5.e2` load as 1, 1 and 500. `6.1e-` loads as 61.        |

The mantissa is `\d+(?:\.\d*)?`, not `\d+\.?\d*`. The second form splits a digit
run in O(n) ways, so a long run with a non-matching tail in untrusted input
backtracks quadratically (ReDoS).

The pattern is finite by choice, and narrower than Godot. It refuses `inf`,
`-inf`, `inf_neg` and `nan`, so a decoder falls back to its default (`allFinite`
in `number.ts` says why). `parseVector2` and `parseOptionalRect2` also test the
result of `matchedFloat`. The linter uses `TSCN_FLOAT_PATTERN_SOURCE`.

## `numberTokenValue`: the double a number token gives

An INT token goes through `as_int`, which saturates past int64 (`ustring.cpp:2651-2668`). A FLOAT token
goes through `built_in_strtod` (`ustring.cpp:2365`), which is not correctly rounded.
`godot/string/strtod.ts` ports it. `parseFloat` gives another number in these cases:

| Case                                                       | Source     | Measured                                                                          |
| ---------------------------------------------------------- | ---------- | --------------------------------------------------------------------------------- |
| The exponent less the number of decimals is less than -308 | :2559-2568 | `1e-308` loads as 1e-308. `1.5e-308`, `100e-310` and `1e-320` load as 0.          |
| The first 18 digits are zeros                              | :2474-2476 | `0.00000000000000001` loads as 1e-17. One more zero after the point loads as 0.   |
| No digit follows the `e`                                   | :2526-2528 | The decimals keep no scale: `6.1e-` loads as 61, and `61.25e-` as 6125.           |
| The mantissa is 0 and the exponent is more than 308        | :2559-2568 | `0e999` loads as `nan`.                                                           |
| The exponent does not fit an int32                         | :2530-2533 | The exponent wraps: `1e4294967296` loads as 1.                                    |
| The text has 16 digits or more, or an exponent             |            | The last bit can differ.                                                          |

A text of at most 16 characters with no exponent is the same number in both, so `parseFloat` reads it.
It is the common case of a packed array.

## `TSCN_FLOAT_PATTERN_SOURCE`: one float component as the linter reads it

The pattern is the finite grammar plus the four non-finite spellings of
`NON_FINITE_FLOATS`. `_parse_construct` (`variant_parser.cpp:552-596`) accepts a
number or a `stor_fix` identifier. The writer puts every real component through
`rtos_fix`:

| Type          | Line       |
| ------------- | ---------- |
| `Vector2`     | :2040      |
| `Rect2`       | :2048      |
| `Vector3`     | :2056      |
| `Vector4`     | :2064      |
| `Plane`       | :2072      |
| `AABB`        | :2076      |
| `Quaternion`  | :2080      |
| `Transform2D` | :2090      |
| `Basis`       | :2104      |
| `Transform3D` | :2119      |
| `Projection`  | :2135      |
| `Color`       | :2145      |
| Packed arrays | :2459-2549 |

An `i` composite uses `itos` and has no non-finite spelling.

The split matches `floatOr` (`parser/valueParsers.ts`) versus `v.float` for
scalars: Godot refuses none of these spellings, so the linter reports none.

The alternation comes from the keys of `NON_FINITE_FLOATS`, so it reads exactly
what `parseGodotFloat` reads:

- The longest key comes first, because the alternation is leftmost-first and
  `inf` would shadow `inf_neg`.
- The keys hold no regex metacharacter.
- The fixed-length alternatives cannot start where the numeric branch starts,
  so the match stays linear.
- The pattern has no capture group: callers wrap it in `(…)` and read
  `match[1..arity]`.
