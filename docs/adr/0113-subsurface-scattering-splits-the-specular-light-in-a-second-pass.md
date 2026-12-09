# Subsurface scattering splits the specular light in a second pass

- Status: Accepted.
- Related: ADR-0076 (Godot's shaders run through one transpiler), ADR-0106 (translated templates carry listed edits of Godot's text), ADR-0112 (Godot's compute effects draw as fragment passes over group tiles).

## Context

Godot's subsurface scattering blurs only the diffuse light of a scattering surface. Its colour pass draws every opaque surface under `MODE_SEPARATE_SPECULAR` into two targets: the diffuse light with the signed strength in alpha, and the specular light (`scene_forward_clustered.glsl:2956-2973`). After the sky, `subsurface_scattering.glsl` blurs the diffuse target horizontally and then vertically, and `specular_merge.glsl` adds the specular light back (`render_forward_clustered.cpp:2303`, `ss_effects.cpp:1749`). three draws each opaque surface into one colour target, and WebGL2 cannot give three's own programs a second output without a program per target layout.

## Decision

**The frame keeps its one colour pass. A second pass draws the specular light of the scattering surfaces only, and the diffuse light is the frame's colour less that specular light.**

- At the end of the world render's opaque list, the frame's colour and depth are copied into the scattering buffers.
- The specular pass draws each opaque surface that scatters over the copied depth, with an equal depth passing and no depth write. It writes the specular light, fogged as Godot fogs it, and the signed strength.
  - A StandardMaterial3D surface draws its own program, which a state flag turns to the specular output after the opaque fragment.
  - A translated surface whose shader names SSS_STRENGTH draws its template's colour variant under `MODE_SEPARATE_SPECULAR`. Its output is `specular_buffer`'s light and `diffuse_buffer`'s strength.
- A fragment pass writes the frame's colour less the specular light, with the strength, as the diffuse target.
- Godot's own `subsurface_scattering.glsl` and `specular_merge.glsl` run through the translator. The merge writes the world target.
- A registry of live scattering materials lets a frame with none skip the scene walk and the module load.
- The screen-space effects layer mounts when the project's scattering quality is not Disabled. Godot's default is Low, so every 3D scene mounts it, with or without an Environment.
- The scattering runs before the back-buffer copies and the depth restore, in Godot's order (`render_forward_clustered.cpp:2298-2345`).

## Consequences

- The frame's colour less the specular light equals Godot's diffuse target where both passes round alike. RGBA16F rounding leaves 1/255 at a few thousand pixels of the golden, and none over 2/255.
- A scene with scattering surfaces draws them twice. A scene with none draws nothing more.
- Under `msaa_3d`, WebGL 2 draws no scattering: it cannot read the samples of a multisampled depth, which Godot averages (`resolve.glsl:44-49`). The renderer feature table gates it, so a WebGPU backend can draw it.
- A `transparent_bg` viewport draws no scattering, as in Godot (`render_forward_clustered.cpp:1930`).
