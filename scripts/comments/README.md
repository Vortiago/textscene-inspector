# Comment rules

`pnpm comments:check` fails a comment that a change adds or changes and that breaks the rules in
AGENTS.md "Comments". `commentRules.mjs` holds the rules. `commentRules.test.mjs` holds one table of
the cite forms that `retold-cite` decides.

## Forms `retold-cite` does not catch

- A cite with no line, as `label.cpp`, which names a file and cites no code.
- A cite of a file type other than `.c`, `.cc`, `.cpp`, `.h`, `.hh`, `.hpp`, `.inl`, `.mm`, `.java`,
  `.kt`, `.glsl` and `.inc`, as a script or a shader of a Godot project.
- Prose in a separate comment above or below a bare cite.
- A cite that the name of a project Godot does not ship opens in one clause, as
  `Mesa lp_bld_sample.c:948`. Its note may stay.
- Prose inside a code span beside a cite. The rule reads a code span as code.
