# 3D preview lighting mirrors Godot's editor, not its runtime

- Status: Accepted
- Related: ADR-0006 (viewport-mode seam), ADR-0008 (invisible render intent),
  `r3f/TscnCanvas.tsx`, `r3f/environment/WorldEnvironmentScope.tsx`, `nodes/3d/worldenvironment/`,
  `resources/environment/`.

## Context

An invented baseline light (a fixed `ambientLight intensity={0.4}` plus a
`directionalLight position={[5,5,5]}` on top of the scene's own lighting) matches
neither of Godot's two answers.

**At runtime Godot adds nothing.** A scene with no lights and no `WorldEnvironment`
renders against the default clear colour with no ambient: near-black. A previewer that
copies this shows the user nothing.

**In the editor Godot adds a preview sun and a preview environment, and yields each one
on its own to a scene that supplies its own.** The Godot documentation
(`introduction_to_3d.html`) states that a 3D scene without a WorldEnvironment node or a
DirectionalLight3D gets a preview of what it is missing. The mechanism is in
`editor/scene/3d/node_3d_editor_plugin.cpp`, the same in 4.4 and in the 4.6.3 this
project targets:

```cpp
void Node3DEditor::_node_added(Node *p_node) {
  if (EditorNode::get_singleton()->get_scene_root()->is_ancestor_of(p_node)) {
    if (Object::cast_to<WorldEnvironment>(p_node))        { world_env_count++; … }
    else if (Object::cast_to<DirectionalLight3D>(p_node)) { directional_light_count++; … }

bool disable_light = directional_light_count > 0 || !sun_button->is_pressed();
bool disable_env   = world_env_count > 0        || !environ_button->is_pressed();
```

There are two independent counters, keyed on node **type** alone. `visible` is not read,
OmniLight3D and SpotLight3D do not count, and nodes inside instanced sub-scenes do count,
because they sit under the scene root. The preview sun is a white, energy-1.0
`DirectionalLight3D` with shadows on at euler `(-60°, 150°, 0)`. The preview environment
is `BG_SKY` over a `ProceduralSkyMaterial` with `sky_top_color = Color(0.385, 0.454, 0.55)`
and `ground_bottom_color = Color(0.2, 0.169, 0.133)`.

The yield condition is documented engine behaviour, not a product decision for this
previewer.

## Decision

**The previewer is an editor, so it takes the editor's semantics.** It reproduces Godot's
preview sun and preview environment with Godot's own values, and yields them by Godot's
own rule: two independent presence checks, each a `find_children` by class on the scene's root
window (so instanced sub-scenes count, as in the editor), with `visible` ignored. The canvas
and the toolbar ask the same call (`godot/project/editorPreviewYield.ts`). The canvas draws neither
preview until the answer lands, and the view settles only on a frame drawn after the answer
for the scene as it stands.

This has three consequences:

**The sky is Godot's shader, ported.** `ProceduralSkyMaterial`, `PanoramaSkyMaterial` and
`PhysicalSkyMaterial` are ported from `scene/resources/3d/sky_material.cpp` as three
`ShaderMaterial`s rendered into a cube target. Both projects are MIT, so the ports carry
Godot's copyright and permission notice. A gradient reimplemented in TypeScript would
reproduce two of the three sky types badly and drop the sun disk. The sun disk is a
visible feature of the sky (measured: 3.1% of pixels, locally up to 130/255, when the sun
is in frame).

**Ambient is an IBL, because in Godot it is one.** Godot's `reflection_source` defaults to
the background. The core bakes Godot's radiance layers on the GPU as Godot does: a
chain of downsamples to an octmap 10 texels wide, then a GGX filter per layer, or the fast filter
for a real-time sky. Each sky keeps them in an octmap array of its own, as Godot does: layer 0 is
the radiance itself, and each layer has its own mip chain. Every lit material samples the array of
the sky its scene shows, at the mip the screen derivatives of the direction pick. The diffuse light
reads the last layer, and a reflection reads the two layers around its roughness. The depth fog's
aerial perspective and the volumetric fog's ambient read the same array, as Godot binds one
radiance texture to all three. No reader samples a PMREM, as it blurs a layer differently from
Godot's chain, and spherical harmonics of order 2 cannot hold the last layer's sharper terms.
`scene.environment` holds a texture no program samples, which only turns three's environment
lighting on. Godot's own DFG table weighs every reflection. A `HemisphereLight` approximation is
rejected: it is diffuse-only, so each metallic or smooth material stays visibly wrong.
`background_energy_multiplier` sets `scene.environmentIntensity`. `AMBIENT_SOURCE_COLOR` is a
flat `ambientLight`. `AMBIENT_SOURCE_DISABLED` emits nothing. `AMBIENT_SOURCE_SKY` reads
the IBL, blended with the flat colour by `ambient_light_sky_contribution`. For that
source, `ambient_light_color × energy` is wrong: the colour is inert at the default
contribution of 1.0.

**`tonemap_mode` is implemented** in the tonemap pass (ADR-0061). The preview
environment uses FILMIC. Ignoring it gives a measured 25/255 mean channel error, 20 times
the goldens' threshold. A scene-owned environment defaults to LINEAR, so this changes only
the preview environment and scenes that set the property.

**One chooser per world applies the Environment.** Each `WorldEnvironment` publishes what its
reference resolves to. The root's chooser applies the first `WorldEnvironment` that holds a valid
Environment, as Godot's World3D does (`world_environment.cpp:40-41`, `:77-83`). With none, it
applies the preview environment while the yield rule allows it, and no Environment otherwise. A
missing reference and a `.tres` that fails to load both count as no valid Environment. The chooser
applies nothing while that `.tres` still loads. A SubViewport's portal has its own chooser, which
applies only a resolved Environment, because its pass sets its own clear colour.

The two previews are also toolbar toggles on the viewport-mode seam. They mirror Godot's
own sun and environment buttons, including the disabled state when the scene supplies its
own. That state tells a user whether they see their own lighting or the preview.

## Considered options

**Runtime semantics: add nothing.** Rejected. It gives a black viewport for the large
class of scenes that expect a game-level environment. An editor's job is to show you your
scene.

**Keep the unconditional fill lights.** Rejected. They double-light each scene that has
its own lighting. The fixed 0.4 ambient also hides a real defect: without an IBL, a
`WorldEnvironment` using `BG_SKY` contributes no ambient.

**Adopt the yield rule without sky ambient.** Rejected. Yielding to a `BG_SKY`
environment that emits nothing makes those scenes darker than Godot. The yield rule and
the sky IBL must land together.

## Consequences

- **Lighting needs a GL context.** Sky rendering and the layer bake need a real `WebGLRenderer`, so
  the path must no-op cleanly under `@react-three/test-renderer`. Unit tests assert the
  seam (which sky, which uniforms, whether a preview mounts), and the goldens assert the
  pixels.
- **Most 3D baselines depend on the preview lighting**, so they are validated against
  **Godot reference renders** from `scripts/godot-ref` (Godot 4.6.3 under Xvfb/llvmpipe),
  not by eye. The preview sun and preview environment are `Node3DEditor` members and do
  not exist at runtime, which is what `godot --path` runs. A reference render of a scene
  must inject them by the yield rule and suppress any project `default_environment`.
  Otherwise it shows a Godot that never lit the scene, and the comparison calibrates to
  the wrong target.
- **The sky depends on the scene's directional lights** (Godot's shader takes
  `LIGHT0..3`), so the sky reads the directional lights the scene draws, the preview sun
  among them (`SkyLayer.tsx`).
- A compositor pass reproduces the glow that the preview environment enables. It ports
  Godot's own bright pass, weighted mip pyramid and blend modes. The pass mounts whenever
  the environment enables glow, as Godot runs its glow chain on that flag alone
  (`renderer_scene_render_rd.cpp:575`). The bright pass then picks the pixels, so a lit
  specular highlight blooms as much as an emissive surface.

## Amendment: the runtime half, in the In-game mode

The In-game mode draws what `godot --path` draws: Godot's runtime answer, which the editor views
leave out.

- No preview sun and no preview Environment. The game's viewport description sets
  `previewsEnvironment` false, and `usePreviewYield` reads it.
- The root's world falls back to the project's `default_environment` when no WorldEnvironment holds
  a valid Environment (`scene_tree.cpp:2151-2179`, `renderer_scene_cull.cpp:3594-3610`). The order
  is the camera's Environment, the world's WorldEnvironment, the fallback, then none. Only the root
  carries a fallback: a SubViewport's description gives none.
- With no Environment, Godot lights each surface with the clear colour as ambient light at energy 1
  (`render_scene_data_rd.cpp:225-235`), as a default Environment does. The previewer resolves such a
  world to an Environment built from the project's `default_clear_color`. A viewport with
  `transparent_bg` clears to transparent black, so its world takes no ambient light. The rule holds wherever no
  Environment applies: in the editor views and in every SubViewport too.
