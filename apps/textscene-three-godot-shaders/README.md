# @textscene/three-godot-shaders

**[TextScene Inspector](https://github.com/Vortiago/textscene-inspector#readme)** ·
[VS Code extension](https://github.com/Vortiago/textscene-inspector/tree/main/apps/textscene-vscode#readme) ·
[linter](https://github.com/Vortiago/textscene-inspector/tree/main/apps/textscene-linter#readme) ·
[language server](https://github.com/Vortiago/textscene-inspector/tree/main/apps/textscene-lsp#readme) ·
[parser](https://github.com/Vortiago/textscene-inspector/tree/main/apps/textscene-tscn#readme) ·
[renderer](https://github.com/Vortiago/textscene-inspector/tree/main/apps/textscene-renderer#readme) ·
shaders

Run Godot 4 shaders in three.js. The package takes a shader in Godot's shading language and gives a
three.js material that draws it as Godot does. It also draws Godot's own materials, skies, fog and
tone maps.

In each pair below, Godot 4.6.3 draws the left image and this package draws the right one, in a
browser. No pixel of the pair differs by more than 1/255.

| Godot 4.6.3 | three.js with this package |
| --- | --- |
| ![A striped sphere, drawn by Godot](https://raw.githubusercontent.com/Vortiago/textscene-inspector/main/apps/textscene-three-godot-shaders/guide/showcase/readme-user-shader-godot.png) | ![A striped sphere, drawn by this package](https://raw.githubusercontent.com/Vortiago/textscene-inspector/main/apps/textscene-three-godot-shaders/guide/showcase/readme-user-shader-three.png) |

A user's `shader_type spatial` shader: stripes, metal, roughness and a rim glow, lit by a sun and the sky.

| Godot 4.6.3 | three.js with this package |
| --- | --- |
| ![A chrome sphere, drawn by Godot](https://raw.githubusercontent.com/Vortiago/textscene-inspector/main/apps/textscene-three-godot-shaders/guide/showcase/readme-chrome-sky-godot.png) | ![A chrome sphere, drawn by this package](https://raw.githubusercontent.com/Vortiago/textscene-inspector/main/apps/textscene-three-godot-shaders/guide/showcase/readme-chrome-sky-three.png) |

A chrome sphere that reflects a `ProceduralSkyMaterial`.

| Godot 4.6.3 | three.js with this package |
| --- | --- |
| ![Volumetric fog, drawn by Godot](https://raw.githubusercontent.com/Vortiago/textscene-inspector/main/apps/textscene-three-godot-shaders/guide/showcase/readme-fog-volume-shader-godot.png) | ![Volumetric fog, drawn by this package](https://raw.githubusercontent.com/Vortiago/textscene-inspector/main/apps/textscene-three-godot-shaders/guide/showcase/readme-fog-volume-shader-three.png) |

Volumetric fog from a `FogVolume` with a `shader_type fog` shader, lit by a sun, an omni light and a spot light with shadows.

| Godot 4.6.3 | three.js with this package |
| --- | --- |
| ![An emissive material, drawn by Godot](https://raw.githubusercontent.com/Vortiago/textscene-inspector/main/apps/textscene-three-godot-shaders/guide/showcase/readme-release-emission-godot.png) | ![An emissive material, drawn by this package](https://raw.githubusercontent.com/Vortiago/textscene-inspector/main/apps/textscene-three-godot-shaders/guide/showcase/readme-release-emission-three.png) |

`StandardMaterial3D` and `ORMMaterial3D` surfaces with emission, fog and the Filmic tone map.

| Godot 4.6.3 | three.js with this package |
| --- | --- |
| ![A physical sky, drawn by Godot](https://raw.githubusercontent.com/Vortiago/textscene-inspector/main/apps/textscene-three-godot-shaders/guide/showcase/readme-sky-physical-values-godot.png) | ![A physical sky, drawn by this package](https://raw.githubusercontent.com/Vortiago/textscene-inspector/main/apps/textscene-three-godot-shaders/guide/showcase/readme-sky-physical-values-three.png) |

A `PhysicalSkyMaterial` at sunset.

## What it draws

- **Your shaders:** `spatial`, `sky`, `fog`, `canvas_item` and `particles` shaders, with their
  uniforms, instance uniforms and global uniforms.
- **Godot's materials:** `StandardMaterial3D`, `ORMMaterial3D`, `ProceduralSkyMaterial`,
  `PhysicalSkyMaterial`, `PanoramaSkyMaterial` and `FogMaterial`.
- **Light:** directional, omni and spot lights with their shadows, and the light and reflections of
  the sky.
- **The Environment:** fog, volumetric fog, glow, auto exposure, depth of field, and the Linear,
  Reinhard, Filmic, ACES and AgX tone maps.

## Install

```bash
npm install @textscene/three-godot-shaders three
```

The package needs `three` 0.187. It has no other dependencies.

To draw a whole Godot `.tscn` scene, use
[`@textscene/renderer`](https://www.npmjs.com/package/@textscene/renderer). It draws its shaders
with this package.

## Draw a Godot shader

```ts
import * as THREE from 'three';
import { installGodotShading, textToVariant, withGodotAttributes } from '@textscene/three-godot-shaders';

const renderer = new THREE.WebGLRenderer();
const shading = installGodotShading(renderer);

const spatial = shading.spatial(`shader_type spatial;
uniform vec3 tint = vec3(1.0, 0.5, 0.0);

void fragment() {
	ALBEDO = tint * vec3(UV, 1.0);
}
`);
spatial.parameters.get('tint')?.set(textToVariant('Vector3(0.2, 0.6, 1)'));

const geometry = withGodotAttributes(new THREE.SphereGeometry(1, 64, 32));
const mesh = new THREE.Mesh(geometry, spatial.material);
```

- `installGodotShading` prepares a renderer for Godot's materials. Call it once for each renderer.
- `shading.spatial` turns the shader into a material. Its `parameters` hold the shader's uniforms.
- `textToVariant` reads a value as a `.tscn` file writes it.
- `withGodotAttributes` gives a geometry the attributes that a Godot shader reads.

Call `writeSpatialBindings` in `beforeEachDraw`. Use `sceneOfDraw` to set the
camera and pass of the current draw. By default, each call reads the scene
again, so you can edit the same object between draws. Give each render
a new `positionalLights` array. If you edit these lights during a Forward+
render, supply another array before the next draw. Outside a draw hook,
`writeSpatialBindings` writes to the material's own scene blocks.

To share camera, lighting and fog buffers across materials, set
`shareWithinPass: true` on the scene object. Reuse that object for each
draw in the pass. If a shared value changes during the pass, supply a new
scene object. Examples include `time` and light direction. Each new pass
reads the scene again. Each draw still selects its own lightmap and paired lights.

If you override a scene value in the hook, the change applies to that draw.
Fields outside the scene bindings keep their values across draws. For example,
each material can set its own `scene_data_block.data.eye_offset`. The pass
supplies the camera position.

The [example page](https://github.com/Vortiago/textscene-inspector/blob/main/apps/textscene-three-godot-shaders/tests/e2e/page/meshPage.js)
draws each scene of the images above, and shows each of these calls.

### Draw a StandardMaterial3D

`baseMaterialSurface` gives the shader that Godot generates for a `StandardMaterial3D` or an
`ORMMaterial3D`. Give it the properties as a `.tscn` file writes them.

```ts
import { baseMaterialSurface } from '@textscene/three-godot-shaders';

const { code, parameters, textures } = baseMaterialSurface(
  'StandardMaterial3D',
  { albedo_color: 'Color(0.8, 0.3, 0.2, 1)', roughness: '0.4' },
  { albedo_texture: albedoTexture }
);
const surface = shading.spatial(code);
for (const [name, value] of Object.entries({ ...parameters, ...textures }))
  surface.parameters.get(name)?.set(value);
```

## Settings

- **Rendering method:** give the project's `rendering/renderer/rendering_method`, for example
  `installGodotShading(renderer, { renderingMethod: 'mobile' })`. The default is `forward_plus`.
- **Output:** a material tone maps and encodes its colour with the renderer's settings. If your app
  does that itself, give `output: 'linear'`.
- **Draw order:** `installGodotShading` replaces the renderer's opaque and transparent sorts with Godot's.

## Limits

- Two features have no port: the `sss_mode_skin` render mode
  ([#1782](https://github.com/Vortiago/textscene-inspector/issues/1782)) and particle trails
  ([#1831](https://github.com/Vortiago/textscene-inspector/issues/1831)).
- The package draws with `WebGLRenderer`. Nobody has tested it with `WebGPURenderer`
  ([#1788](https://github.com/Vortiago/textscene-inspector/issues/1788)).
- The package follows the Forward+ and Mobile renderers. The Compatibility renderer is
  [#2035](https://github.com/Vortiago/textscene-inspector/issues/2035).
- Volumetric fog takes no light from a VoxelGI.

## More

The [user guide](https://github.com/Vortiago/textscene-inspector/tree/main/apps/textscene-three-godot-shaders/guide)
covers each built-in of Godot's shading language, with an image from Godot and one from this package.

## Licence

MIT. The package also ships `THIRD-PARTY-NOTICES.md` for the code it bundles.
