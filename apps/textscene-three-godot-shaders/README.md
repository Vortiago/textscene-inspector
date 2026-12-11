# @textscene/three-godot-shaders

`@textscene/three-godot-shaders` is Godot's shaders for a three.js `WebGLRenderer`: the scene shader
as TSL node materials, the passes that feed it, and a transpiler for a shader in Godot's shading
language. It is the shader module of the
[TextScene Inspector](https://github.com/Vortiago/textscene-inspector), bundled into one ES module
with no React. three.js is its only peer dependency.

0.1.0 is the first release. A plain three.js app draws a Godot 3D scene from the package alone: a
`StandardMaterial3D`, `ORMMaterial3D` or `ShaderMaterial` surface, the lights and shadows, the sky,
the fog, the volumetric fog with its `FogVolume` nodes, and the Environment's tone map. Each end-to-end scene in `tests/e2e/` holds within 2/255 of
Godot 4.6.3.

## Use

```ts
import * as THREE from 'three';
import { installGodotShading, withGodotAttributes } from '@textscene/three-godot-shaders';

const renderer = new THREE.WebGLRenderer();
const shading = installGodotShading(renderer, { renderingMethod: 'forward_plus' });
const { material } = shading.spatial(shaderText);
const mesh = new THREE.Mesh(withGodotAttributes(geometry), material);
```

`installGodotShading` gives the renderer three's `WebGLNodesHandler`, so a TSL node material draws
on it. Pass the project's `rendering/renderer/rendering_method`: the shading parses each shader as
Godot does on that renderer. By default a node material writes the renderer's tone mapping and
`outputColorSpace`. Pass `output: 'linear'` when your app tone maps and encodes the frame itself.
It also sets the renderer's opaque sort to Godot's: a material with `stencilWrite` draws after the
other opaque surfaces of its Group order, as on Mobile. This replaces any opaque sort you set before.

### A BaseMaterial3D

`baseMaterialSurface` gives the shader Godot generates for a `StandardMaterial3D` or
`ORMMaterial3D`, with its parameters and its textures by sampler. Pass the properties as the scene
file writes them, and each texture by its property name.

```ts
import { baseMaterialSurface } from '@textscene/three-godot-shaders';

const { code, parameters, textures } = baseMaterialSurface(
  'StandardMaterial3D',
  { albedo_color: 'Color(0.8, 0.3, 0.2, 1)', roughness: '0.4' },
  { albedo_texture: albedoTexture }
);
const spatial = shading.spatial(code);
for (const [name, value] of Object.entries({ ...parameters, ...textures }))
  spatial.parameters.get(name)?.set(value);
```

### Lights, shadows, sky and fog

A spatial material reads the scene through `writeSpatialBindings`, which `beforeEachDraw` calls
before each draw with `sceneOfDraw`. `tests/e2e/page/meshPage.js` is the complete example: it
draws each end-to-end scene through the packed package.

### Volumetric fog

`VolumetricFogProcess` runs Godot's volumetric fog pass, `volumetric_fog_process.glsl`, through the
transpiler: the density of the Environment and of each `FogVolume`, the light of each light and of
the sky, the filter and the integration into the fog map. `createPass` gives a scene object that
runs the process before the first opaque draw of each render. The sky and each spatial material
read the fog map through `volume`. A `FogVolume` gives its shape, size, transform and its fog
shader from `transpileFog`. `FOG_MATERIAL_SHADER` is the shader a `FogMaterial` generates.

```ts
import { VolumetricFogProcess } from '@textscene/three-godot-shaders';

const volumetricFog = new VolumetricFogProcess();
scene.add(volumetricFog.createPass(() => ({ scene: values, environment, volumes })));
// Pass volumetricFog.volume to writeSkyBindings and to specialiseSpatial.
```

With fog and a clear-colour background, Godot draws a sky of the clear colour so the fog reaches
the background. `CLEAR_COLOR_SKY_SHADER` is that sky shader.

### The Environment's tone map

`PostProcess` tone maps a linear frame as Godot does, with glow, auto exposure, the adjustments and
depth of field. Render the frame with `renderInGodotRows`: the post process expects Godot's row
order. `environmentToneMap` gives the settings for an Environment's `tonemap_mode`, which
`ToneMapper` names.

```ts
import { environmentToneMap, PostProcess, renderInGodotRows, ToneMapper } from '@textscene/three-godot-shaders';

const shading = installGodotShading(renderer, { output: 'linear' });
const frame = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType });
const postProcess = new PostProcess();
const toneMap = environmentToneMap({ mode: ToneMapper.FILMIC, exposure: 1, white: 6 });

renderer.setRenderTarget(frame);
renderInGodotRows(renderer, scene, camera);
postProcess.render(renderer, frame, null, { ...toneMap, usesFxaa: false, usesDebanding: false, keepsAlpha: false }, delta);
```

## Limits

- Two of Godot's 1,889 shader instructions have no port yet: `sss_mode_skin`
  ([#1782](https://github.com/Vortiago/textscene-inspector/issues/1782)) and particle trails
  ([#1831](https://github.com/Vortiago/textscene-inspector/issues/1831)). `INSTRUCTIONS.md` lists each
  instruction.
- The package draws through `WebGLRenderer`. `WebGPURenderer` is not tested
  ([#1788](https://github.com/Vortiago/textscene-inspector/issues/1788)).
- The shading follows the Forward+ and Mobile renderers. The Compatibility renderer comes later
  ([#2035](https://github.com/Vortiago/textscene-inspector/issues/2035)).
- The volumetric fog reads no VoxelGI, which the package does not draw.

## The port

The package transpiles Godot's shading language to TSL node objects, instruction by instruction,
and Godot's own shaders and a user's shader run through the same transpiler
([#1451](https://github.com/Vortiago/textscene-inspector/issues/1451)). Each slice of the port
probes its instructions against Godot's own answers, and adds them to the user guide in `guide/`
with the values Godot gave.

## Licence

MIT. The package ships `LICENSE` and `THIRD-PARTY-NOTICES.md`. The build writes the notices from the
modules it bundles.
