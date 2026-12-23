# Diagnostics are grounded in the engine source, never in the class reference

- Status: Accepted
- Related: ADR-0001 (unified slice, React-free linter), `linter/rangeAdvisory.ts`,
  `linter/validators/v.ts`, `godot/classdb/propertyDescriptor.ts`.

## Context

A magnitude threshold written from intuition, or from a sentence in Godot's class
reference, under a name like `EXTREME_LIGHT_ENERGY_MAX`, `LARGE_OMNI_RANGE` or
`MIN_RECOMMENDED_TRAVEL`, cites no source line and is often narrower than what the
engine accepts.

Such thresholds are measurably wrong. A bound of `0.1-0.3` on
`VehicleWheel3D.suspension_travel` would come from `doc/classes/VehicleWheel3D.xml`: "Try a
value between 0.1 and 0.3 depending on the type of car." The `.cpp` binds that property
`PROPERTY_HINT_NONE`, and `set_suspension_travel` assigns without a clamp, so the engine
states no range. Godot's own `truck_town` demo, the canonical VehicleBody3D example,
ships `2.0` on each of its wheels, so that advisory would fire on each wheel of the
reference implementation of the node it polices. A slice test written from the same
misreading would assert a warning for the value the demo uses.

A bound of `0.1-5` on `spot_attenuation` and `omni_attenuation` is also wrong: the engine
hints `"-10,10,…,or_greater,or_less"`. Thresholds of this kind would fire on the official Godot
demo projects in the vendored corpus.

Hint bounds are not grounds for an error either. A `PROPERTY_HINT_RANGE` constrains the
editor's inspector widget. A `.tscn` that carries a value outside it still loads and
runs. `set_volume_db` only `ERR_FAIL`s on NaN, and the `ERR_FAIL_INDEX` of
`Light3D::set_param` guards the parameter index, not the value. Both read like
enforcement and enforce nothing.

## Decision

Two taxonomies are in play, with different names. A **bound tier** is what a property's
bound may produce: **error**, **warning** or **nothing**. A **severity** is what a
reported diagnostic carries: `error`, `warning` or `info` (the `Severity` type in
`linter/types.ts`, the one GLOSSARY.md defines). A bound tier never produces an `info`.
`info` exists only as a severity, fixed by a rule's `EmitGrounding` kind (see "How it is
enforced").

The engine source puts each property of a slice in one of three bound tiers. The fourth
row below is not a bound tier, and a slice must not declare it on a property. It is the
shared post-pass that runs over each int slot, described under "A binding-layer
conversion" below.

| Bound tier | Grounding | Severity |
| --- | --- | --- |
| **error** | The setter refuses or alters the value: an `ERR_FAIL*`, or a clamp/mask that silently changes what was written. | error |
| **warning** | The value lies outside what the property's own UI-control hint permits: `PROPERTY_HINT_RANGE`, `PROPERTY_HINT_LAYERS_*` or `PROPERTY_HINT_FLAGS` in its `ADD_PROPERTY`. | warning |
| **nothing** | `PROPERTY_HINT_NONE`, no hint, both hint ends open, or a bound that exists only in the class-reference prose. | no rule |
| **conversion**, shared, never declared by a slice | The Variant binding narrows the literal on the way IN, so the setter never sees what was written: `_to_int` truncating `5.5` to 5 (`variant.h:369-370`). | warning |

These rules decide the row of a property:

- **`,or_greater` opens the max end, and `,or_less` opens the min end.** An open end
  never produces a diagnostic. When both ends are open, the property gets none.
- **The hint is source, not prose.** It lives in the `.cpp` and states what the editor
  UI permits, which is reliable enough to warn on. The narrative advice of the class
  reference is not, and it never grounds a diagnostic on its own.
- **A hint is not enforcement.** It gives a warning, never an error. Only the setter's
  own behaviour can justify an error.
- **A binding-layer conversion is not the setter's behaviour either.** `_to_int` runs
  before the setter, which receives the narrowed int. `set_hframes` only sees the 5 that
  `hframes = 5.5` became. Measured on 4.6.3, that file loads and stores 5 with no engine
  complaint. The stored value still differs from the written one, so it is worth a
  warning. The error row is for what the setter itself does. This applies to each int
  slot, so it belongs to the shared `storedNotWritten` (`linter/validators/intSlot.ts`),
  not to a property. It runs after each bound, so a value that is both fractional and
  out of range reports the error.
- **A bit mask is two bound tiers, not one.** Where a setter stores `p_flags & MASK`, a
  bit outside the mask is dropped, which is the error row's "silently changes what was
  written". A bit inside the mask but absent from the `PROPERTY_HINT_FLAGS` list is kept
  unaltered and is only unreachable from the inspector, which is the warning row.
  `autowrap_trim_flags` is both: the mask keeps 224, and the hint offers 192. Membership
  is not a range, so neither bound tier can be a min/max bound. `maskedBitField` exists
  for this shape.

Each threshold carries the governing `file:line` in a comment beside it. A constant
named for a feeling and not a source (`EXTREME_*`, `LARGE_*`, `SMALL_*`,
`*_RECOMMENDED`) does not pass review without that citation.

### A derived check cites the capture, and a setter fact cites the source

The hint and the Variant type are in the ClassDB capture
(`ClassDB.class_get_property_list`, taken by `pnpm nodes:properties`), so the linter reads
them there for every class. A key no hand validator answers takes the check its
**property descriptor** implies (`linter/descriptorValidator.ts`). A warning bound read from
a capture row cites the capture, the class that declares the row and the key:
`ClassDB 4.6.3: Camera3D.near`. That cite stands in for the `file:line` of the
`ADD_PROPERTY`, which states the same hint.

The capture cannot report what a setter does. An error still needs the `file:line` of the
`ERR_FAIL*`, the clamp or the dropped write, so it comes from a **hand row**
(`PropertyFacts.setter`), never from the capture. A hand row states only what ClassDB cannot
report: the setter's refusal, the C++ width, a message and the enum constant names. A hand
row restates no hint.

Two capture facts decide the check before the hint does:

- **The setter's argument type governs.** The loader converts a value to the type the
  setter takes (`class_db.cpp:1677`, `binder_common.h:175`), so the capture records
  `setter_type` where it differs from the property's: `Curve._data` is declared INT, and
  `_set_data` takes an Array.
- **A property bound with no setter drops its write.** `ClassDB::set_property` returns true
  and stores nothing (`class_db.cpp:1655-1659`), so the capture records `has_setter: false`
  and the check accepts every value. Godot writes such a row from its getter, so a refusal
  would fire on Godot's own files.

A RID slot gets no check. A `.tscn` holds only the default `RID()`, because the value is a
runtime handle.

### File scope is declared, not grounded

`legacy-format-version` cites no engine rule, because there is none. The text loader
compares the header's format version in three places, and each one is `>`:
`if (format_version > FORMAT_VERSION)` refuses a file as `ERR_FILE_UNRECOGNIZED`
(`resource_format_text.cpp:1141`, `:1331`, `:1369`). That file has no less-than
comparison and no `DISABLE_DEPRECATED` branch, and the Variant parser's tolerance for
Godot-3 spellings (`PoolByteArray`, `variant_parser.cpp:1410`) is not gated on the
version either. Godot 4.6.3 opens a `format=2` file and parses it with the current
grammar.

The linter declines it regardless. That is a decision about this tool's scope, not a
report about the engine. Version 3 gave ext/subresources their string ids ("Version 3:
New string ID for ext/subresources, breaks forward compat.", `resource_format_text.h:44`).
On a `format=2` file the reference rules read integer ids as dangling, and each bound is
judged against a grammar the file predates. Those diagnostics would be wrong, not only
noisy, so the file gets one info and nothing else.

Two consequences, both load-bearing:

- **It informs, never errors.** The file loads, and the claim is about this tool's scope,
  not about the engine: a `previewer-limitation`, which `severityFixedBy` fixes at
  **info**. An error would misstate the engine and would fail `lint:scenes` on content
  Godot accepts.
- **The current end is unbounded on purpose.** `FORMAT_VERSION = 4`
  (`resource_format_text.h:46`) is the accepted ceiling, and `FORMAT_VERSION_COMPAT = 3`
  (`:48`) is the saver's default. One 4.6.3 saver writes both. It chooses per file on
  whether a `PackedVector4Array` or a >64-byte `PackedByteArray` is present
  (`resource_format_text.cpp:1724-1732`, `:1770`, `:1798`). Neither is legacy. The
  vendored Godot demo projects (`scenes/demos`, `scenes/isometric`) ship both spellings
  side by side, and 4.6.3 opens either. A header that declares no format is current too
  (`} else { format_version = FORMAT_VERSION; }`, `:1147-1148`). A ceiling check would
  fire on current files as soon as a later engine raises `FORMAT_VERSION`, so there is
  none.

### Usage flags decide whether there is anything to ground

Before you ask which bound tier a property belongs to, ask whether it reaches a `.tscn`.
`_validate_property` and the usage flags answer that, and they are easy to misread in
both directions: as a removal that is not one, and as a hiding that is not one. A
property that never serialises needs no validator, and one that does must not be
reported as impossible. Three rules:

- **`PROPERTY_USAGE_NONE` removes storage.** The property is never written, so it gets
  no validator. That alone is not `registerUnavailable`. To model a key as removed is to
  claim a scene that carries it is wrong, and only a setter guard that refuses the write
  supports that claim. `SpinBox.exp_edit` and `FileDialog.dialog_text` are the cases
  where both hold.
- **`usage ^= PROPERTY_USAGE_STORAGE` can add storage back.** The XOR is a toggle, not a
  clear, so a property that reads as hidden in one configuration serialises in another.
  A key Godot writes in that mode must not be reported.
- **`PROPERTY_USAGE_NO_EDITOR` is `PROPERTY_USAGE_STORAGE`** (`object.h:132`), so it
  serialises. It hides a property from the inspector and does nothing else.
  `SpringBoneCollision3D.bone` and the `settings/<i>/…` bone indices carry it and are
  validated.

No guard can hold this rule. To verify a usage-flag reading means to read engine source
at test time, which `scripts/godot-source-decoupling.test.mjs` forbids, so the rule is
written here. A docblock on a registry method is not enough: `SpringBoneSimulator3D` and
`ChainIK3D` reached opposite verdicts on similar keys with the docblock in place.

### Which release decides

An error means that no supported Godot 4.x release accepts the value. A `.tscn` records
no engine version, so a bound that moved between releases follows the newer one:
`Viewport.canvas_item_default_texture_filter` has `PARENT_NODE` from 4.7, and the error
ceiling rises with it, even though the `ERR_FAIL_INDEX` of 4.6.3 refuses that value.
Otherwise the linter reports an error on a scene a supported editor wrote, which is the
failure this ADR prevents.

The tier moves the same way. `GPUParticles3D.transform_align` is an enforced 0-3 in
4.6.3 and a bare assignment in 4.7.2, so no release refuses it and only the hint bounds
it: a warning. A release that removes a guard lowers the tier. A release that adds one
does not raise it, because the older release still stores the value.

Citations stay 4.6.3-relative unless the comment names the release. The
`HINT_PREDATES_CAPTURE` of `hintImplementationParity` holds each value accepted ahead of
the ClassDB capture, and it empties when the capture is retaken.

## How it is enforced

A convention decays. The guards below hold. Each one closes one way that a diagnostic
can reject a value with nothing behind it.

**Each validator declares its kind.** A `PropertyValidator`, by hand or derived from a
property descriptor, carries one of three tags.
`formatOnly` rejects only values that never reach the property: text the tokeniser
refuses, or a whole value of a type that `can_convert_strict` (`variant.cpp:536-830`)
does not convert into the slot, which `PackedScene` then drops silently at
`packed_scene.cpp:492`, so no citation is possible or needed. `grounding` rejects a real
value, and names the `file:line` that says so. A value the setter receives is a real
value, and so is an element inside a container. `Array::assign` refusing an element
(`array.cpp:260-261`) or a hint naming the element type is a `grounding`, never
`formatOnly`. No validator carries both tags. `intSlot` reads an INT slot, where the authority is the
conversion itself, so the citation is always `variant.h:360-377`. The `v` DSL sets one by
construction: each combinator is either a `shape(…)` or takes a `Grounding`, and
`markIntSlot` adds the third. A hand-rolled validator carries none until its author
chooses, and `boundGrounding.test.ts` fails on it.

`intSlot` is a classification only for a validator with no bounds of its own. Otherwise
a bounded combinator would inherit a citation that vouches for a type conversion, not for
its range. It also records the slot's `width`, because the refusable set depends on it.
`4294967296` is unstorable in an int32 slot and stored exactly in an int64 one. The setter's
signature dictates the width. A `BitField<T>` keeps the bits of its enum (`variant.h:501`), so a
32-bit enum reads at `'uint32'`, though `BitField<T>` itself holds 64 bits. No property has a
`BitField<T>` of a 64-bit enum such as `Mesh.ArrayFormat`. ClassDB's property list has no width, so
`intWidths.generated.ts` holds the widths other than int32 from `--dump-extension-api`.
`intWidths.guard.test.ts` holds each integer slot of a ClassDB property to that table.

**A float bound compares at the width of the setter's argument.** An official build passes a
`float` or a `real_t`, so Godot rounds the literal to float32 before the guard reads it. The
validator rounds the literal and the bound alike: `-1e-46` stores 0, and a floor of 0 accepts it. A
setter that takes a `double` keeps the literal, so the validator compares the double. ClassDB's
`--dump-extension-api` tells the two apart, and `doubleProperties.generated.ts` holds the double ones.
`ValidatorRegistry` asks each float validator for the width of its slot, so no row states one.
`floatWidths.guard.test.ts` finds a validator that has one width for every slot. A guard that compares
a float with a double constant can refuse the constant itself: float32 stores `0.01` below the double,
so `CSGPolygon3D.spin_degrees` refuses it (`csg_shape.cpp:2681`). A row states the end as the C++ does,
and `v.float` makes it exclusive. A clamp stores the constant instead (`xr_server.cpp:126`), so its row
says `clamps` and the constant passes.

**The stored value and the alteration finding are two questions.** The shared integer reader
(`godot/variant/intReader.ts`) answers what Godot stores. An INT literal wraps to the slot's
width (`T(_data._int)`, `variant.h:367-368`), so `Vector2i(4294967296, 5)` stores `(0, 5)`, and the
renderer draws that. A FLOAT literal converts only inside the width's range, because the
conversion is undefined outside it (`variant.h:369-370`). `statedFromFloat` answers whether the
file states the stored number: an INT literal outside the band the slot round-trips is an alteration,
an error. It gives no number for an altered literal, so a bound cannot pass it and the alteration
finding is the only one reported. A scalar 32-bit slot round-trips both spellings of a bit pattern,
because some getters write it unsigned. An array element and a component of `Vector2i`, `Vector3i` and
`Rect2i` do not: Godot writes each from an `int32_t` (`variant_parser.cpp:2044-2060`, `:2428`), so
`statedElement` calls `4294967295` there an alteration of the -1 it stores.

The guard counts hand-rolled validators, not only those built through the DSL. A sweep
keyed on the DSL alone reads zero while a hand-rolled validator ships an invented bound.
For example, `set_visibility_aabb` assigns a negative extent unaltered, so a hand-rolled
`GPUParticles3D.visibility_aabb` validator that rejects one ships an invented bound.

**A format-only claim is measured.** `boundGrounding` can only read the tag, so
`formatOnlyCorpus.ledger.test.mjs` tests what the tag claims. It runs every validator
that cites no `grounding` over a hand-cited corpus of literals Godot reads and stores
(`scripts/compare-docs/formatOnlyCorpus.data.mjs`). The corpus is keyed by the Variant
type the ClassDB capture records for the setter's argument. A literal stored as written may draw no diagnostic. A converted literal may draw the
converted-spelling warning, and no error. The corpus is data written at authoring time,
because no test may read the Godot checkout.

**Each advisory threshold carries a `cite`.** `RangeThreshold.cite` is required, so the
compiler rejects an uncited arm. `rangeAdvisoryGrounding.test.ts` then checks that the
string names a source location and does not restate the rule's own opinion. Arms are the
other population outside the sweep, and the one where invented thresholds ship.

**A rule's severity is fixed by its grounding kind.** A semantic rule declares an
`EmitGrounding` per reported name, and `severityFixedBy` maps the kind to the severity.
A ported `get_configuration_warnings()` row is a **warning**. An `engine-inert` claim
(the engine reads the value and leaves it inert) is an **info**. A
`previewer-limitation` is an **info**. A `linter-failure` is an **error**. The three
scopes that describe the file, not the engine (`dangling-reference`,
`unresolvable-path`, `file-integrity`), are **warnings**. Only the `engine` kind is left
to its cite, since a refusal and a hint sit on the same kind. `emitsGrounding.test.ts`
holds each declared severity to that map, and `groundedArm` (`linter/ruleArms.ts`) derives
the severity from it for every kind but `engine`. A rule reports only through its declared
arms, so a report cannot carry a severity its rule does not declare.

**A bound cites each end separately when the ends differ.** `enforced` and `hinted` each
take `{ min, max }`, because a floor with an `ERR_FAIL_COND` and a ceiling with only a
hint are two different claims and must produce two different severities.

## Consequences

- A rule that only restates a preference is deleted, not widened. A rule left with no
  check loses its `linter.ts`, its test and its barrel import. A speculative rule is
  worse than none.
- The vendored corpus is the acceptance test for this ADR. It holds official Godot demo
  projects, so a diagnostic they trigger is evidence against the rule until the source
  says otherwise. Errors stay confined to the deliberate `edge-*` negative fixtures.
- Some properties are quieter than a scene author might like. That is the point. A
  warning that fires on the engine's own demos trains people to ignore warnings.
- The tests are part of the blast radius. Where a slice test disagrees with the source,
  the test is wrong, because a threshold and the test that asserts it are written from
  the same misreading.
