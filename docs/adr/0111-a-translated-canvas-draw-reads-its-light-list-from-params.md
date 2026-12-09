# A translated canvas draw reads its light list from Params

- Status: Accepted.
- Amends: ADR-0105 (translated canvas rects draw in Godot's batches). Its per-instance light read goes.

## Context

Godot's rect, nine-patch and primitive variants read each instance's light list from the flat varying `varying_C`, and its light count and shadow mask from `varying_B.x` (`canvas.glsl:336-339`, `:641`, `:772`, `:807`). The attributes variant reads the same values from its push constant `Params` (`canvas.glsl:322-324`).

ANGLE wraps each dynamic array index in a clamp, and a software rasteriser loads each light row once per lane when the index is per pixel. A uniform index loads the row once. On lavapipe, the lit dungeon spent most of its GPU time in these per-pixel loads (ADR-0105).

## Decision

**Every variant of a translated canvas draw reads its light list, light count and shadow mask from `Params`, as Godot's attributes variant does.**

- `templateText` edits Godot's text: the `Params` block holds `flags` and `lights` in every variant, and the fragment stage reads them in place of `varying_C` and the light bits of `varying_B.x`.
- An item writes its light list into `Params` of each of its draws when the list changes (`writeDrawLights`). This is the one writer: the attributes variant's per-draw hook and the instance records carry no list.
- `Params` words already break a joined batch, so two items with other light lists draw apart. A run of items with one list still joins.
- Neither stage declares or writes `varying_C`. The light-list edits keep the line count, so they move no later line of `canvas.glsl` or `canvas_uniforms_inc.glsl` off Godot's number. The record's light words stay zero.

## Departures from Godot

- Godot batches items with other light lists and reads each instance's list per pixel. The translated canvas draws each light list apart. Reason: a per-pixel index into the light array costs a gather per lane on a software rasteriser and a clamp on ANGLE. Cost: more draws where neighbouring items take other lists. The pixels are the same.

## Consequences

- The lit dungeon on lavapipe at 1152x648, three rounds each: a still frame falls from 357 to 239 ms, and a frame with 23 moving lights and 7 moving items from 253 to 153 ms.
- Draws a frame rise from 221 to 294 on the still dungeon, and from 290 to 342 while it moves. Program switches stay at 44. The frame CPU time stays within the run-to-run spread (17 to 23 ms still, 22 to 28 ms moving).
- No new program variant: each lit draw compiles one program, as before.
