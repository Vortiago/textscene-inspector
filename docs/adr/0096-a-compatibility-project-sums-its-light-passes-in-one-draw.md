# A gl_compatibility project sums its light passes in one draw

- Status: Accepted.
- Related: ADR-0076 (Godot's shaders run through one transpiler), ADR-0088 (a specialisation constant folds into its own program), ADR-0094 (the directional atlas reads Godot's depth from a stored depth).

## Context

Godot draws a project whose `rendering/renderer/rendering_method` is `gl_compatibility` with the GLES3 scene shader (`drivers/gles3/shaders/scene.glsl`), not with the Forward+ template. Its light code, its scene data and its colour output differ from Forward+'s.

The GLES3 renderer lights a surface in passes (`rasterizer_scene_gles3.cpp:3183-3525`):

- The base pass lights the suns with no shadow, adds the ambient light and the fog, and lights the first shadowed sun.
- Each later shadowed sun draws the surface again in a pass of its own, with `DISABLE_LIGHT_DIRECTIONAL` and the other `DISABLE_*` defines. It adds its light with `BLEND_MODE_ADD`: one and one in the opaque pass, source alpha and one in the transparent pass (`:3257-3276`).
- Shadowed suns fill the light rows from the end: the sun of pass `p` is in row `MAX_DIRECTIONAL_LIGHTS - 1 - p` (`:1695-1702`).
- Each pass writes sRGB colour (`scene.glsl:2561`), so the blend adds sRGB values.

The defines of a pass come from the scene: the split mode of its sun's shadow, whether the fog is depth fog, and whether the fog scatters a sun. three draws one program per material.

## Decision

**The Compatibility template links the user's shader into `gles3/scene.glsl`, and one draw sums the colour of every light pass.**

- The base pass defines `BASE_PASS` and the defines of the first shadowed sun's pass.
- Each later pass is a second emit of the fragment stage with that pass's defines, in the same program. The frame colour folds the later passes' sRGB colour into the base pass's, with the base pass's alpha, so that the surface's own blend gives what Godot's two blends give. MIX and ADD add the later passes, SUB subtracts them, and PREMULT_ALPHA adds them times the alpha.
- The fold applies except where the blend cannot carry it. MUL multiplies the frame by the base pass alone, so a MUL surface draws its later passes in a second draw with Godot's `BLEND_MODE_ADD`, right after its own.
- Each scene-dependent define is a specialisation (ADR-0088): `directional_pass_<p>` holds the flags of pass `p`, `use_depth_fog` and `use_sun_scatter` hold the fog's. A frame that changes one emits the stages again.
- A later pass reads its shadow coordinates per fragment, from the interpolated `vertex_interp` and `normal_interp`, and its sun's own uniforms `directional_pass_<p>.<member>`. Godot computes them per vertex (`scene.glsl:775`). One vertex stage cannot write the coordinates of each pass.
- The frame decodes the summed sRGB colour to linear once (`sRGBTransferEOTF`, with no clamp), because the previewer's frame tone maps and encodes it again.
- A sun's shadow pass moves each caster as GLES3's does (`scene.glsl:794-797`), with `shadow_bias / 100` times the split's depth range (`rasterizer_scene_gles3.cpp:2136-2137`). The receiver adds no depth bias, and no caster flattens, as `scene.glsl` reads no `pancake_shadows`.
- The scene data follows `_setup_environment` (`rasterizer_scene_gles3.cpp:1506-1626`). With no Environment, the ambient light is zero and `use_ambient_light` is false (`:1622`). The fog members are RD's, with `fog_enabled` set from the Environment.

## Consequences

- A lit shader in a gl_compatibility project draws through Godot's GLES3 light code: the lit-sun golden is at 0 px over 2/255 against Godot 4.6.3, and the three-sun shadow golden at 75 px.
- One uniform holds a sun's caster bias, so each sun with one draws its casters into the atlas in a draw of its own.
- Each shadowed sun adds one emit of the fragment stage to the program. A scene with more shadowed suns compiles a longer program, but it draws once. A MUL surface under two or more shadowed suns draws twice.
- A later pass's shadow coordinates are interpolated differently from Godot's. Where the shadow edge crosses a large triangle, the edge can move by a fraction of a texel.
- Godot's alpha blend in a gl_compatibility project mixes sRGB values. The previewer's frame blends in linear, so a transparent surface differs. #2931 owns this.
- The base pass lights the surface from its omni and spot lights too, without their shadows (ADR-0127). Godot draws a shadowed one in a pass of its own. #2918 owns this.
- The Godot harness of the shader package runs a gl_compatibility scene with an Environment apart from one without, because GLES3 keeps the last Environment's ambient in a viewport with none (`:1622`).
