# Godot's compute effects draw as fragment passes over group tiles

- Status: Accepted.
- Related: ADR-0076 (Godot's shaders run through one transpiler), ADR-0098 (a particles shader steps as one point pass drawn once per texel), ADR-0103 (a fog shader adds into its density maps as a texel pass).

## Context

Godot runs its glow blur (`copy.glsl`), its luminance reduction (`luminance_reduce.glsl`), its depth of field (`bokeh_dof.glsl`) and its best-fit normal table (`best_fit_normal.glsl`) as compute shaders. WebGL2 has no compute stage, no shared memory and no barrier. The translator keeps Godot's shader text and lowers each compute stage to fragment passes. A pass cost on SwiftShader, which CI renders on, decides whether the E2E gates hold.

## Decision

**The lowering draws a compute stage as fragment passes: one per barrier phase that fills a shared array, then one per image the stage stores into.**

- A shared array lives in a tile per work group, a texel per entry. The phases between barriers run in order, and a read of an entry from an earlier phase fetches its texel.
- A writer-major tile is an array texture, a layer per write. Its fill draws a fragment per invocation, colour `i` straight into layer `i`, so the phase runs once for all its writes and nothing copies.
- A read finds a writer-major entry's place from the bits of its index, where each part of the place is a sum over them. Otherwise it reads the place from a table of each entry's writer.
- An entry fill draws a fragment per entry, from its writer in a table, where some invocations skip their write.
- A store at the invocation's own texel draws a fragment per texel, with no tile.

**The glow blur draws as two separable fragment passes, not through the lowering.** `copy.glsl`'s glow loads a 16 by 16 cache per group and blurs it in shared memory (`copy.glsl:96-198`). Lowered, a level took three passes through four-layer 32-bit tiles and 31 reads a texel. The two passes build the same sums from the same clamped cache texels: 9 filtered reads into a 32-bit row target, then 9 fetches. The post-process GPU gate checks them against a reference of `copy.glsl`'s groups.

**The tone map reads each glow level from a texture of its own.** Godot's `gather_glow` reads the levels of one mipmapped `source_glow` (`tonemap.glsl:376-408`). The WebGL binding of `source_glow` gives each level a texture of one level, and a read whose level only the draw knows picks its texture in a branch. Godot's shader text is unchanged.

## Consequences

- On SwiftShader, a sample of any level of a mipmapped texture costs about 1.8 times a sample of a texture of one level. A fetch of a place from the writer table costs about 2.4 times the shifts and masks that compute it.
- On unit-csg-mesh-open-brush (955 by 756, SwiftShader, two cores), the lowered glow blur took 433 ms of a 633 ms frame, and a web E2E click timed out behind it. The two separable passes keep the frame within the E2E budget.
- The glow blur needs no copy of a level before the next level's blur, as each level is a render target of its own.
