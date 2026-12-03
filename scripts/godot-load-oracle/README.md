# Godot load oracle

The oracle loads each `.tscn` and `.tres` file of a folder in Godot 4.6.3 and prints one line per file. The line holds the first parse error Godot prints, or `loads` and the node tree. Where Godot prints an error and loads the file all the same, the line holds both, split by `|`. Each file loads in its own headless process, so no resource cache carries over from one file to the next.

```sh
node scripts/godot-load-oracle/loadOracle.mjs <folder>
```

Godot must be on the path. The oracle measures the rows of `packages/textscene-core/src/resources/loadFailure/godotLoadRows.test.ts`.

`headingFamilySweep.mjs <folder>` writes the cases of the heading and line-count sweep into a new or empty folder. The cases cover line endings, string escapes, a key split from its value, and a heading refused at each token. Load the folder with the oracle to measure them.

`headingControlCodeSweep.mjs <folder>` writes 80 cases into a new or empty folder: a NUL, a tab, the code 1 and a CR at each of ten places in a child heading. Each case comes twice, once to read the tree and once with a refused heading after it to read the line. `headingControlCodes.test.ts` holds Godot's result for each case.

`headingValueKindSweep.mjs <folder>` and `headingRefusalSweep.mjs <folder>` write their cases into a new or empty folder, with the `real.tres` file the scenes name. `headingSweepScene.mjs` holds the scene they share, which has a heading of each kind. The first sweep puts each kind of value in a field of each kind of heading. The second puts a refusal at each token kind, on the heading's own line and on a later line. It also leaves each kind of heading never closed, with no `]` or with an open string, before a heading, a body line or the end of the file. `headingValueKinds.test.ts` and `headingRefusals.test.ts` hold Godot's result for each case.

`headerLeadSweep.mjs <folder>` writes 26 cases into a new or empty folder: a scene and a resource, each with one kind of text before its header, such as a BOM, a body line or a comment. `headerLeads.test.ts` holds Godot's result for each case.

`firstTagSweep.mjs <folder>` writes test files into a new or empty folder. The cases vary the first tag's name, format and resource reference. They also vary the text after the first tag. Some files have no tag. Others start with a tag that spans several lines.

`firstTag.test.ts` holds Godot's results for selected cases. The oracle copies `real.gd` into the project for Godot to read.

`blankLineSweep.mjs <folder>` writes 32 cases into a new or empty folder: a tab or the code 1, 8 or 31 at eight places. Godot skips each one, and `blankLines.test.ts` holds that result. The places are:

- after a heading's `]`
- alone on a body line
- between a key and its value
- before a key
- around its `=`
- after a value on its key's line
- after a value on the next line
- after a value over several lines

`emptyValueSweep.mjs <folder>` writes 21 cases into a new or empty folder: a `key =` with no value in a node, in a sub-resource and in a last sub-resource. Its next line is a key, a heading, a `]` or the end of the file, with or without a blank line between. `emptyValues.test.ts` holds Godot's result for each case.

`stringEscapeSweep.mjs <folder>` writes 60 cases into a new or empty folder: each of 30 string escapes in a heading name and in a body string. It also writes `str_to_var.txt`, the same 30 escapes as one string each. `stringEscapes.test.ts` holds Godot's result for each case, through each reader of a string.

`strToVarOracle.mjs <file>` runs `str_to_var` in Godot on each line of a file such as `str_to_var.txt`. A line holds a case name, a tab and a text. The oracle prints the name and the string's code points, or the type of any other value.

`valueThenHeadingSweep.mjs <folder>` writes 57 cases into a new or empty folder: a value of each of 11 kinds before a heading on its line, with and without a space between. Two more read a `SubResource` by a number id and a string id. Two more put the value on the line below its key, and over two lines. 30 more put a value of each of 6 kinds over several lines, with a heading after it that is whole, has no `]`, has a field with no value, has an open string, or escapes a newline in a string before a refused heading. One more puts that last heading after a one-line value. `valueThenHeading.test.ts` holds Godot's result for each case.
