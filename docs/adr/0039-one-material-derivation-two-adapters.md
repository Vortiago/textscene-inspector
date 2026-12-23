# One StandardMaterial3D derivation, two adapters

- Status: Superseded by ADR-0076 for the 3D surface. A StandardMaterial3D and an ORMMaterial3D draw
  the shader text Godot writes for them, so nothing derives a three material from one. This record
  keeps why one derivation served two consumers. The uniform-versus-key rule and "Cast shadows are
  instance state" still hold.
- Related: ADR-0031 (resource slices: a slice's `decode.ts` owns Godot semantics and no consumer
  decodes), ADR-0038 (one owner for each program input), ADR-0081 (a sampler reads its own copy of
  the material texture).

## Context

Two consumers needed one decoded `StandardMaterial3D` in two shapes. The resource pipeline wanted a
`THREE.Material` it could cache and dispose. React wanted a JSX element, because only a diff of its
props makes a re-parse visible on a mounted material.

The two shapes differ in how a material class becomes an object. Everything before that step is one
question: which class the features need, and which three property each Godot value becomes. The
answer is a port of `BaseMaterial3D`, and a port that exists twice is corrected by different commits
and read by different tests. Two copies could drop an `anisotropy_flowmap` on one path only, and no
test compared the paths.

## Decision

One derivation gave the class and its properties as one value, and two adapters turned that value
into an object and into an element. An adapter held only the difference between the consumers.

ADR-0076 replaces the derivation. No three material class stands for a Godot material now, so no
rule maps Godot's features to three's classes.

## What draws a material

- `MATERIAL` (`resources/materials/material/kind.ts`) reads a StandardMaterial3D and an
  ORMMaterial3D as the properties the file writes.
- `shaders/material/materialSettings.ts` and `materialProperties.ts` pass them through Godot's
  setters. The result is a key and the values that are not in the key.
- `shaders/material/materialKey.ts` holds each member of Godot's `MaterialKey`
  (`scene/resources/material.h:359`) that the shader text reads. `baseMaterialShader.ts` beside it
  writes Godot's text for a key, and `materialParameters.ts` gives the parameters.
- `useMaterial` loads the material a reference names, and `useSurfaceShader` picks what draws it.
  `SurfaceMaterialSlot.tsx` mounts a referenced material, and `BaseMaterialSlot.tsx` one a component
  builds. Both draw through `r3f/spatialShader/SpatialShaderSlot.tsx`.

One program is one text, so the key decides a program as it does in Godot. The proof is a comparison
of the text with Godot's own for each recorded key
(`apps/textscene-three-godot-shaders/tests/materials/materialTexts.test.mjs`).

## The uniform-versus-key rule

This rule is for a three material the previewer builds itself, such as the material of a Control's
quad. A Godot key term becomes a key term there unless a uniform is observationally identical and
avoids a remount. The exception has a cost reason: a remount throws the material object away, and
the canvas lighting injection owns uniform objects for a canvas item's whole life (ADR-0038's last
consequence).

`CanvasItemMaterial::MaterialKey` (`scene/resources/canvas_item_material.h:55-71`) has three
computed fields (`:90-97`). An item the canvas template draws runs the CanvasItemMaterial's own text
(`shaders/canvas/canvasItemMaterialShader.ts`), where each field changes the text as in Godot. On
the previewer's own materials all three are divergences with a reason:

- **`light_mode`** is a **uniform**. Godot emits it into the `render_mode` line
  (`canvas_item_material.cpp:105-114`), so its three values are three programs. Here one injected
  fragment program branches on the `float` uniform `uLightMode`
  (`r3f/lighting2d/canvasItemLighting.ts`). `canvasItemLightingProps` returns the same props and the
  same `cacheKey` whatever the mode. A key would remount the material, and attach its uniform
  objects again, to change what a uniform changes correctly.
- **`blend_mode`** reaches three's program only through its **`opaque` composite**
  (`WebGLPrograms.js:262`), as one term of one boolean. MIX is the only mode that leaves `blending`
  at `NormalBlending`. The others take `CustomBlending`, share a program and differ in per-draw
  blend state (`canvasitemmaterial/build.ts`, ported from `material_storage.cpp:651-716`). In Godot
  each mode compiles its own program (`canvas_item_material.cpp:84-103`). The divergence is
  invisible, because a blend attachment is fixed-function state on both sides.
- **`particles_animation`** emits vertex code in Godot (`canvas_item_material.cpp:118-137`). Here
  the CPU applies it to the geometry: `flipbookCell` in `r3f/particlesFlipbook.ts` ports the
  shader's `floor`, `clamp` and `mod` chain, and `r3f/meshes/canvasMeshInstances.ts` builds each
  instance at the cell's size and offsets its UVs. The material never learns about it.

## Cast shadows are instance state, not material state

`cast_shadow` is `GeometryInstance3D` state, applied at shadow-pipeline time
(`servers/rendering/renderer_scene_cull.cpp:732`). It is in neither `MaterialKey`, and it
is not material state in Godot at any point.

It must not become material state here either. A `.tres` material is shared by each node
that references it, so to write one node's `cast_shadow` onto `material.shadowSide` would
change each other node's shadows. The state must reach the shadow pass without
touching the material the colour pass draws. `Object3D`'s per-mesh `onBeforeShadow` hook
does that: three passes the hook the depth material it built for that draw, and
reassigns that material's `side` per object before the hook fires.
`r3f/shadowCasting.ts` is the whole mapping and carries its own three and Godot citations
per effect. Each of the four values of `RS::ShadowCastingSetting`
(`servers/rendering/rendering_server.h:1494-1499`) carries a hook, not only the two that
the single boolean of `Object3D.castShadow` cannot express. Godot's shadow pass keeps the
material's own cull, while three flips FrontSide↔BackSide as its own acne mitigation, so
to honour the instance's setting means to reach the depth material in each case.

## Consequences

- A Godot material feature lands in `shaders/material/`, once, for an inline material, a `.tres`
  file and a glTF import.
- `decode.ts` of the StandardMaterial3D slice stays THREE-free, so the linter's import closure can
  reach the slice's `index.ts` (ADR-0031).
