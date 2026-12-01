# A gl_compatibility sky bakes the GLES3 radiance cube

- Status: Accepted.
- Related: ADR-0076 (Godot's shaders run through one transpiler), ADR-0096 (a gl_compatibility project sums its light passes in one draw).

## Context

A surface in a gl_compatibility project reads the sky's light from a cube, `radiance_map`, not from Forward+'s octmap layers (`scene.glsl:2216-2280`). GLES3 makes the cube in `_update_sky_radiance` (`rasterizer_scene_gles3.cpp:913-1037`):

- The sky shader's `mode_cubemap` draws the six faces into a raw cube, tone mapped and in sRGB.
- `filter_radiance` copies mip 0 and filters each other mip with GGX samples from the raw cube's mips (`cubemap_filter.cpp:128-216`).
- Both cubes are RGB10_A2, so each texel holds 0 to 1. The cube holds the sky's energy, and a surface multiplies the read by the background energy again.
- An incremental sky filters one mip per frame, over `mipmap_count` mips, and Automatic picks real time for any sky that reads `TIME` or `POSITION`, at any radiance size (`:674-689`).

The sky's background and its `RADIANCE` reads use the octmap layers in the previewer.

## Decision

**A sky in a gl_compatibility project bakes the GLES3 cube beside its octmap layers, and its surfaces read the cube.**

- `CubeRadiance` draws the faces with the GLES3 sky template, generates the raw mips, and filters each mip with a port of `cubemap_filter.glsl`.
- The cubes are HalfFloat, because three allocates no RGB10_A2 target. The face pass and the filter clamp what they write to 0 and 1.
- Each bake, filter step and light change of the layers runs on the cube too. The sky's update plan follows GLES3's mode and mip count.
- The program defines `USE_RADIANCE_MAP` in the base pass when the render's sky has a cube, as Godot binds the cube only then.

## Consequences

- A gl_compatibility sky bakes twice: the octmap layers for the background, and the cube for the surfaces. The raw and the filtered cube of 256 hold about 4.2 MB each in HalfFloat, against about 2.1 MB each in RGB10_A2.
- An incremental sky's octmap layers past the cube's mip count are not filtered again after the first bake. Only the background's `RADIANCE` reads them.
