/**
 * Materials that emit, glow, the environment, the light-transport pair and the
 * skies: the goldens whose subject is how energy reaches a surface.
 */

export const LIGHTING_SCENES = [
  { name: 'material-metallic', file: 'unit-material-metallic.tscn' },
  { name: 'material-emissive', file: 'unit-material-emissive.tscn' },
  // Glow and emission, one variable per scene. Each fixture's header states
  // which variable and why a regression in it is invisible elsewhere.
  { name: 'glow-authored', file: 'unit-glow-authored.tscn' },
  { name: 'glow-strength', file: 'unit-glow-strength.tscn' },
  { name: 'glow-softlight', file: 'unit-glow-softlight.tscn' },
  { name: 'glow-mix', file: 'unit-glow-mix.tscn' },
  { name: 'glow-replace', file: 'unit-glow-replace.tscn' },
  { name: 'glow-bloom-floor', file: 'unit-glow-bloom-floor.tscn' },
  { name: 'glow-normalized', file: 'unit-glow-normalized.tscn' },
  { name: 'glow-agx', file: 'unit-glow-agx.tscn' },
  { name: 'glow-exposure', file: 'unit-glow-exposure.tscn' },
  // The Linear upscale mode, from a Fixture project's project.godot: a bilinear read of each level.
  { name: 'glow-linear-upscale', file: 'glow-linear-upscale/unit-glow-linear-upscale.tscn' },
  // A shadowed spot light outside the view: no slot is drawn, and the scene still draws.
  // Chapter: how a shadowed light outside the view still draws the scene.
  { name: 'spot-light-3d-shadow-culled', file: 'unit-spot-light-3d-shadow-culled.tscn' },
  // The one variable: an animated caster enters the other half of both positional shadow maps.
  {
    name: 'positional-shadow-motion',
    file: 'unit-positional-shadow-motion.tscn',
    camera: 'Stage/Camera3D',
    select: 'Stage/Motion',
    animationTime: 1.0,
  },
  // The project's positional shadow atlas at 512: a coarser spot shadow.
  { name: 'positional-shadow-atlas-size', file: 'positional-shadow-atlas-size/unit-positional-shadow-atlas-size.tscn' },
  // The variables: both soft shadow filter qualities at Hard, so the sun's and the spot's edges are sharp.
  { name: 'shadow-filter-quality-hard', file: 'shadow-filter-quality-hard/unit-shadow-filter-quality-hard.tscn' },
  // The variables: both soft shadow filter qualities at Soft Ultra, so both edges are wide and smooth.
  { name: 'shadow-filter-quality-ultra', file: 'shadow-filter-quality-ultra/unit-shadow-filter-quality-ultra.tscn' },
  // The variables: a gl_compatibility sun at Soft Ultra, so its edge takes GLES3's 13 taps.
  {
    name: 'shadow-filter-quality-compatibility',
    file: 'shadow-filter-quality-compatibility/unit-shadow-filter-quality-compatibility.tscn',
  },
  // The root's debanding, from a Fixture project's project.godot: Godot's dither on the sky.
  { name: 'debanding', file: 'debanding/unit-debanding.tscn' },
  // A frame under 256 px has fewer glow levels, and a weighted level past the last reads that one:
  // unit-glow-authored weights its two coarsest levels. 96 px clamps both, 200 px clamps the last.
  { name: 'glow-small-frame-96', file: 'unit-glow-authored.tscn', canvas: { width: 96, height: 96 } },
  { name: 'glow-small-frame-200', file: 'unit-glow-authored.tscn', canvas: { width: 200, height: 156 } },
  // `tonemap_exposure` under LINEAR with no glow or adjustment: the tone pass applies the exposure alone.
  { name: 'environment-linear-exposure', file: 'unit-environment-linear-exposure.tscn' },
  // Levels close above a half step, which the half-float scene buffer rounds below it. The header
  // states why no other golden shows it.
  { name: 'scene-buffer-half-float', file: 'unit-scene-buffer-half-float.tscn' },
  { name: 'glow-specular', file: 'unit-glow-specular.tscn' },
  { name: 'glow-map', file: 'unit-glow-map.tscn' },
  // A ViewportTexture glow map under an Environment that is, and one that is not, local to scene.
  // The headers state why no other golden shows them.
  { name: 'glow-map-viewport-texture-local', file: 'unit-glow-map-viewport-texture-local.tscn' },
  { name: 'glow-map-viewport-texture-shared', file: 'unit-glow-map-viewport-texture-shared.tscn' },
  // A 4x4 checkerboard on two quads carries far more edge than a
  // silhouette-only scene.
  { name: 'material-emission-texture', file: 'unit-material-emission-texture.tscn' },
  { name: 'material-emission-hdr', file: 'unit-material-emission-hdr.tscn' },
  // A local greyscale height SVG drives displacementMap on a finely subdivided
  // sphere. A normal map, or a missing displacementMap, reads as a flat ball.
  { name: 'material-heightmap', file: 'unit-material-heightmap.tscn' },
  { name: 'world-environment', file: 'unit-world-environment-basic.tscn' },
  // A WorldEnvironment that names no Environment: the root tonemaps LINEAR, as Godot's does.
  { name: 'world-environment-none', file: 'unit-world-environment-none.tscn' },
  // A WorldEnvironment whose Environment .tres is missing draws as one that names none.
  { name: 'world-environment-missing', file: 'unit-world-environment-missing.tscn' },
  // Two WorldEnvironments: the first in tree order applies, though it loads from a sub-scene last.
  { name: 'world-environment-tree-order', file: 'unit-world-environment-tree-order.tscn' },
  // Exponential depth fog over boxes at three distances. The header states why no other golden
  // shows it.
  { name: 'depth-fog', file: 'unit-depth-fog.tscn' },
  { name: 'depth-fog-orthographic', file: 'unit-depth-fog-orthographic.tscn', camera: 'Root/Camera3D' },
  // Depth fog whose aerial perspective reads the sky's radiance layers. The header states why no
  // other golden shows it.
  { name: 'depth-fog-aerial-sky', file: 'unit-depth-fog-aerial-sky.tscn', camera: 'Root/Camera' },
  // The Environment's brightness, contrast and saturation over an unshaded box. The header states
  // why no other golden shows them.
  { name: 'environment-adjustments', file: 'unit-environment-adjustments.tscn' },
  // The one variable: a GradientTexture1D correction, a curve per channel.
  {
    name: 'environment-color-correction-1d',
    file: 'unit-environment-color-correction-1d.tscn',
    camera: 'Root/Camera3D',
  },
  // The one variable: an imported Texture3D correction, read as a volume at the colour.
  {
    name: 'environment-color-correction-3d',
    file: 'unit-environment-color-correction-3d.tscn',
    camera: 'Root/Camera3D',
  },
  // The one variable: the project's screen_space_aa at FXAA, from a Fixture project's project.godot.
  { name: 'fxaa', file: 'fxaa/unit-fxaa.tscn', camera: 'Root/Camera3D' },
  // An area light's scatter in volumetric fog, from Godot 4.7.2. The header states why no other
  // golden shows it.
  { name: 'area-light-fog', file: 'unit-area-light-fog.tscn' },
  // An area light's shadow in volumetric fog, from Godot 4.7.2. The header states why no other
  // golden shows it.
  { name: 'area-light-fog-shadow', file: 'unit-area-light-fog-shadow.tscn' },
  // A directional shadow in the volumetric fog. The header states why no other golden shows it.
  { name: 'volumetric-fog-shadow', file: 'unit-volumetric-fog-shadow.tscn' },
  // The spot shadow bias in the volumetric fog. The header states why no other golden shows it.
  { name: 'volumetric-fog-spot-shadow-bias', file: 'unit-volumetric-fog-spot-shadow-bias.tscn' },
  // A shadowed spot's origin inside the volumetric fog in view. The header states why no other golden shows it.
  { name: 'volumetric-fog-spot-origin', file: 'unit-volumetric-fog-spot-origin.tscn', camera: 'Root/Camera' },
  // A colour background under thin volumetric fog. The header states why no other golden shows it.
  { name: 'volumetric-fog-color-background', file: 'unit-volumetric-fog-color-background.tscn' },
  // Volumetric fog lit by the sky's radiance layers. The header states why no other golden shows it.
  { name: 'volumetric-fog-sky-ambient', file: 'unit-volumetric-fog-sky-ambient.tscn', camera: 'Root/Camera' },
  // A sky shader fogged by the volumetric fog. The header states why no other golden shows it.
  { name: 'volumetric-fog-sky-shader', file: 'unit-volumetric-fog-sky-shader.tscn', camera: 'Root/Camera' },
  // A box FogVolume in the volumetric fog. The header states why no other golden shows it.
  { name: 'fog-volume', file: 'unit-fog-volume.tscn' },
  // A FogVolume whose density texture is an imported 3D texture. The header states why no other
  // golden shows it.
  { name: 'fog-volume-density-image', file: 'unit-fog-volume-density-image.tscn' },
  // A FogVolume whose density texture is an ImageTexture3D saved as its own .tres. The header
  // states why no other golden shows it.
  { name: 'fog-volume-density-volume-tres', file: 'unit-fog-volume-density-volume-tres.tscn' },
  // A FogVolume whose NoiseTexture3D names its noise and colour ramp as saved resources (.tres).
  // The header states why no other golden shows it.
  { name: 'fog-volume-density-ramp-tres', file: 'unit-fog-volume-density-ramp-tres.tscn' },
  { name: 'fog-volume-density-half-tres', file: 'unit-fog-volume-density-half-tres.tscn' },
  // A FogVolume whose ShaderMaterial Godot cannot run as fog. The header states why no other
  // golden shows it.
  { name: 'fog-volume-shader-material', file: 'unit-fog-volume-shader-material.tscn' },
  // A FogVolume whose ShaderMaterial holds a null shader. The header states why no other golden
  // shows it.
  { name: 'fog-volume-shader-null', file: 'unit-fog-volume-shader-null.tscn' },
  // FogVolumes whose fog shaders write each fog row (FOG_SCENES). Each header states why no other golden shows it.
  { name: 'fog-shader-density-albedo', file: 'unit-fog-shader-density-albedo.tscn' },
  { name: 'fog-shader-emission', file: 'unit-fog-shader-emission.tscn' },
  { name: 'fog-shader-uvw-size', file: 'unit-fog-shader-uvw-size.tscn' },
  { name: 'fog-shader-sdf', file: 'unit-fog-shader-sdf.tscn' },
  { name: 'fog-shader-positions', file: 'unit-fog-shader-positions.tscn' },
  { name: 'fog-shader-time-constants', file: 'unit-fog-shader-time-constants.tscn' },
  // The one variable: the weight of each jitter in a still view's history, at amount 0.5.
  { name: 'volumetric-fog-reprojection-amount', file: 'unit-volumetric-fog-reprojection-amount.tscn' },
  // The one variable: where the half-float history of a still view stops, at amount 0.99.
  { name: 'volumetric-fog-reprojection-stall', file: 'unit-volumetric-fog-reprojection-stall.tscn' },
  // The one variable: the project renderer, mobile, which draws no volumetric fog.
  { name: 'volumetric-fog-mobile', file: 'mobile-volumetric-fog/unit-mobile-volumetric-fog.tscn' },
  // Godot's editor preview sun and environment on a scene that declares neither
  // (ADR-0025). Godot's render of it is at
  // scripts/godot-ref/reference/preview-lighting.png. Shadow-bearing.
  { name: 'preview-lighting', file: 'unit-preview-lighting.tscn' },
  // The one variable: a hidden DirectionalLight3D, which takes the preview sun away.
  { name: 'preview-sun-hidden-light', file: 'unit-preview-sun-hidden-light.tscn' },
  // The light-transport pair, one per way energy reaches a surface. Each puts
  // an unshaded patch of the surface's albedo on the lit plane. Godot renders a
  // white energy-1.0 source as exactly that albedo, so a correct
  // `LIGHT_INTENSITY_SCALE` reads as a flat grey square and a wrong one a seam.
  { name: 'light-transport-direct', file: 'unit-light-transport-direct.tscn' },
  { name: 'light-transport-ambient', file: 'unit-light-transport-ambient.tscn' },
  // A uniform white sky pins the IBL's scale with the filter shape removed: a
  // convolution of a constant is that constant.
  { name: 'light-transport-sky', file: 'unit-light-transport-sky.tscn' },
  // The editor preview's gradient over a floor and a wall pins directionality.
  { name: 'light-transport-sky-graded', file: 'unit-light-transport-sky-graded.tscn' },
  // Scene-owned skies, authored away from Godot's defaults so the gradient and
  // the sun disc are legible. Both carry their own light and environment, so
  // they also pin that both previews yield.
  { name: 'sky-procedural', file: 'unit-sky-procedural.tscn' },
  { name: 'sky-orthographic', file: 'unit-sky-orthographic.tscn', camera: 'Root/Camera3D' },
  { name: 'sky-debanding-off', file: 'unit-sky-debanding-off.tscn', camera: 'Root/Camera3D' },
  { name: 'sky-physical', file: 'unit-sky-physical.tscn' },
  // A 3 degree sun in the procedural sky, which Godot draws as a disc of that angular size.
  { name: 'sky-sun-angular-distance', file: 'unit-sky-sun-angular-distance.tscn' },
  // The procedural sky at sky_energy_multiplier 2, which Godot applies before the linear conversion.
  { name: 'sky-energy', file: 'unit-sky-energy.tscn' },
  // The procedural sky with Real-Time processing, which Godot bakes with its fast filter. The
  // metallic sphere reads layers 4 and 5, and the default sphere's ambient reads layer 6.
  { name: 'sky-realtime', file: 'unit-sky-realtime.tscn' },
  // The procedural sky at radiance_size 32, the smallest: a mirror and a rough sphere read layers
  // filtered from a 32-wide octmap and its short chain.
  { name: 'sky-radiance-size-32', file: 'unit-sky-radiance-size-32.tscn' },
  // Locks the equirect V/U orientation, measured against Godot. The black grid
  // lines antialias.
  { name: 'sky-panorama', file: 'unit-sky-panorama.tscn' },
  // The same panorama with `filter = false`, which samples the nearest texel: hard texel edges.
  { name: 'sky-panorama-nearest', file: 'unit-sky-panorama-nearest.tscn' },
  // A PanoramaSkyMaterial .tres whose panorama is its own sub-resource. The header states why no
  // other golden shows it.
  { name: 'sky-panorama-tres', file: 'unit-sky-panorama-tres.tscn' },
  // A ViewportTexture panorama with every holder local to scene, and with none. The headers state
  // why no other golden shows them.
  { name: 'sky-panorama-viewport-texture-local', file: 'unit-sky-panorama-viewport-texture-local.tscn' },
  { name: 'sky-panorama-viewport-texture-shared', file: 'unit-sky-panorama-viewport-texture-shared.tscn' },
  // Two overlapping ReflectionProbes that update ALWAYS: the floor takes its ambient and its
  // reflection from the fast-filtered captures, which the blue background tints.
  { name: 'reflection-probe-always', file: 'unit-reflection-probe-always.tscn' },
  // box_projection on one ReflectionProbe: a mirror sphere reads its importance-sampled capture
  // where the reflection leaves the box.
  { name: 'reflection-probe-box-projection', file: 'unit-reflection-probe-box-projection.tscn' },
  // AMBIENT_COLOR on one ReflectionProbe: the floor in its box takes a red ambient.
  { name: 'reflection-probe-ambient-color', file: 'unit-reflection-probe-ambient-color.tscn' },
  // reflected_light_source: DISABLED leaves the metal ball black, SKY reflects the sky over a colour
  // background, and a ONCE probe over DISABLED blends its capture into none.
  { name: 'environment-reflected-source-disabled', file: 'unit-environment-reflected-source-disabled.tscn' },
  { name: 'environment-reflected-source-sky', file: 'unit-environment-reflected-source-sky.tscn' },
  { name: 'environment-reflected-source-disabled-probe', file: 'unit-environment-reflected-source-disabled-probe.tscn' },
  // Screen-space reflections: the smooth metal floor reflects the red box only through the trace.
  { name: 'environment-ssr', file: 'unit-environment-ssr.tscn' },
  // Screen-space ambient occlusion: an ambient-lit corner whose every shade is the occlusion.
  { name: 'environment-ssao', file: 'unit-environment-ssao.tscn' },
  // The variables: SSAO beside a spatial read of the same normals and roughness.
  { name: 'environment-ssao-normals', file: 'unit-environment-ssao-normals.tscn' },
  // The variables: SSAO and the resolved roughness at partially covered edges with four samples.
  { name: 'environment-ssao-coverage', file: 'msaa-3d/unit-environment-ssao-coverage.tscn' },
  // The one variable: the project's SSAO at High, whose gather reads the linear depth's mips.
  { name: 'environment-ssao-high', file: 'ssao-high/unit-environment-ssao-high.tscn' },
  // The one variable: the project's SSAO at Ultra, whose gather adds samples the importance map asks for.
  { name: 'environment-ssao-ultra', file: 'ssao-ultra/unit-environment-ssao-ultra.tscn' },
  // The one variable: the project's SSAO at full size, whose downsample gathers the depth texture.
  { name: 'environment-ssao-full-size', file: 'ssao-full-size/unit-environment-ssao-full-size.tscn' },
  // The one variable: ssil_enabled, which bounces the red wall and the green cube onto the white floor.
  { name: 'environment-ssil', file: 'unit-environment-ssil.tscn' },
  // CameraAttributesPractical at exposure_multiplier 2: Godot scales a light's energy, an emission and
  // a colour background by it, and a flat ambient not at all.
  { name: 'camera-attributes-exposure', file: 'unit-camera-attributes-exposure.tscn', camera: 'Root/Camera3D' },
  // Camera3D.attributes at exposure_multiplier 2 over a WorldEnvironment at 0.25: the camera's
  // attributes replace the world's, so the frame draws as the golden above does.
  {
    name: 'camera-attributes-exposure-camera',
    file: 'unit-camera-attributes-exposure-camera.tscn',
    camera: 'Root/Camera3D',
  },
  // A ReflectionProbe under a Camera3D whose exposure differs from the world's: the probe captures at the
  // world's exposure and shows at the exposure over it.
  {
    name: 'reflection-probe-camera-exposure',
    file: 'unit-reflection-probe-camera-exposure.tscn',
    camera: 'Root/Camera3D',
  },
  // The same exposures over a procedural sky with a sun: a ONCE probe reflects the sky the view's
  // exposure baked. The next scene's ALWAYS probe faces bake its Quality sky at the world's exposure.
  {
    name: 'reflection-probe-camera-exposure-sky',
    file: 'unit-reflection-probe-camera-exposure-sky.tscn',
    camera: 'Root/Camera3D',
  },
  {
    name: 'reflection-probe-always-camera-exposure-sky',
    file: 'unit-reflection-probe-always-camera-exposure-sky.tscn',
    camera: 'Root/Camera3D',
  },
  // A ReflectionProbe under a Camera3D with an Environment of its own: the probe captures the world's.
  {
    name: 'reflection-probe-camera-environment',
    file: 'unit-reflection-probe-camera-environment.tscn',
    camera: 'Root/Camera3D',
  },
  // A sky at `background_energy_multiplier` 2 as the only light: the ambient and the reflection read
  // the multiplier twice, once baked into the radiance and once at the surface.
  { name: 'sky-ambient-energy', file: 'unit-sky-ambient-energy.tscn', camera: 'Root/Camera3D' },
  // The same exposure over a procedural sky: the sky's background scales by the factor, its ambient and
  // reflection by its square.
  { name: 'camera-attributes-exposure-sky', file: 'unit-camera-attributes-exposure-sky.tscn', camera: 'Root/Camera3D' },
  // CameraAttributesPractical auto exposure over a procedural sky: Godot divides the exposure by the
  // luminance of the frame's top left region, which holds the sky.
  {
    name: 'camera-attributes-auto-exposure',
    file: 'unit-camera-attributes-auto-exposure.tscn',
    camera: 'Root/Camera3D',
  },
  // CameraAttributesPhysical with a luminance range above the frame's luminance: Godot holds the
  // luminance at the minimum.
  {
    name: 'camera-attributes-auto-exposure-physical',
    file: 'unit-camera-attributes-auto-exposure-physical.tscn',
    camera: 'Root/Camera3D',
  },
  // Auto exposure under glow: the bright pass judges the exposed values.
  { name: 'glow-auto-exposure', file: 'unit-glow-auto-exposure.tscn', camera: 'Root/Camera3D' },
  // The one variable: CameraAttributesPractical's far blur, through the default hexagon bokeh at Low.
  { name: 'camera-attributes-dof-far', file: 'unit-camera-attributes-dof-far.tscn', camera: 'Root/Camera3D' },
  // The one variable: the near blur, which Godot carries as a negative blur size.
  { name: 'camera-attributes-dof-near', file: 'unit-camera-attributes-dof-near.tscn', camera: 'Root/Camera3D' },
  // The one variable: CameraAttributesPhysical's blur, both ranges derived from the lens.
  {
    name: 'camera-attributes-dof-physical',
    file: 'unit-camera-attributes-dof-physical.tscn',
    camera: 'Root/Camera3D',
  },
  // The one variable: an orthogonal camera, whose depth Godot reads as linear.
  {
    name: 'camera-attributes-dof-orthogonal',
    file: 'unit-camera-attributes-dof-orthogonal.tscn',
    camera: 'Root/Camera3D',
  },
  // The variables: the project's box bokeh and Medium quality, from a Fixture project's project.godot.
  { name: 'dof-box', file: 'dof-box/unit-dof-box.tscn', camera: 'Root/Camera3D' },
  // The variables: the project's circle bokeh and High quality, from a Fixture project's project.godot.
  { name: 'dof-circle', file: 'dof-circle/unit-dof-circle.tscn', camera: 'Root/Camera3D' },
  // A LightmapGI bake lights a box and the ground: a Static sun's light, its shadow and a red
  // bounce, all read from the atlas through UV2. The headers state why no other golden shows it.
  { name: 'lightmap-gi-baked', file: 'unit-lightmap-gi-baked.tscn' },
  // The same bake under CameraAttributes at exposure_multiplier 2: Godot reads the atlas at the factor
  // over the exposure the bake ran at.
  { name: 'lightmap-gi-exposure', file: 'unit-lightmap-gi-exposure.tscn' },
  // A GLB box named by the bake whose unwrap the project commits no cache for: it reads no
  // lightmap and draws with ambient light, where the ground still reads its atlas.
  { name: 'lightmap-gi-glb-unwrap-miss', file: 'unit-glb-lightmap-miss.tscn' },
  // The same scene baked directional: the read weighs four spherical-harmonics layers by the normal.
  { name: 'lightmap-gi-directional', file: 'unit-lightmap-gi-directional.tscn' },
  // A baked GridMap: its baked meshes draw in place of the cells, each lit by its sub-instance.
  { name: 'lightmap-gi-gridmap', file: 'unit-lightmap-gi-gridmap.tscn' },
  // A LightmapGI bake with a shadowmask in Replace mode: the baked shadow takes the place of the
  // sun's real-time shadow where it fades out, 3 m from the camera. The header states why no other
  // golden shows it.
  { name: 'lightmap-gi-shadowmask-replace', file: 'unit-lightmap-gi-shadowmask-replace.tscn', camera: 'Root/Camera3D' },
  // The same bake in Overlay mode: the baked shadow multiplies the real-time shadow.
  { name: 'lightmap-gi-shadowmask-overlay', file: 'unit-lightmap-gi-shadowmask-overlay.tscn', camera: 'Root/Camera3D' },
  // The same bake in Only mode: the real-time shadow is skipped and the baked shadow stands alone.
  { name: 'lightmap-gi-shadowmask-only', file: 'unit-lightmap-gi-shadowmask-only.tscn', camera: 'Root/Camera3D' },
  // BG_SKY over a gold sky with AMBIENT_SOURCE_COLOR (grey 0.6, sky_contribution
  // 0) and AgX. The shadowed grass stays grey, with no sky IBL in diffuse, while
  // the metallic sphere reflects the gold sky in full. Matches Godot to ≤6/255,
  // the reflection to 1/255.
  { name: 'stage-ambient-ibl', file: 'unit-stage-ambient-ibl.tscn' },
  // The same environment with the WorldEnvironment instanced one level down. It
  // renders like `stage-ambient-ibl`: an instanced WorldEnvironment still drives
  // tonemap and ambient and makes the editor preview environment yield.
  // Chapter: how an instanced environment lights the scene, beside its stage twin.
  { name: 'instanced-environment', file: 'unit-instanced-environment.tscn' },
  // The same environment with an unsupported custom-shader sky, which must not
  // collapse it: AgX and flat ambient still apply, the background falls back to
  // mid-blue, and the metallic sphere, with no sky to reflect, reads near-black.
  { name: 'shader-sky-env', file: 'unit-shader-sky-env.tscn' },
  { name: 'shader-sky-parameters', file: 'unit-shader-sky-parameters.tscn' },
  { name: 'shader-sky-fog', file: 'unit-shader-sky-fog.tscn' },
  { name: 'shader-sky-cubemap', file: 'unit-shader-sky-cubemap.tscn' },
  { name: 'shader-sky-volume-mipmaps', file: 'unit-shader-sky-volume-mipmaps.tscn' },
  // The demo sky_volumetric_clouds in daylight, with its weather reads in uniform control flow.
  // Half the default canvas: its 192-step march draws a full frame in 3 s locally, too slow for CI shots.
  {
    name: 'shader-sky-volumetric-clouds',
    file: 'sky-volumetric-clouds/unit-shader-sky-volumetric-clouds.tscn',
    camera: 'Root/Camera3D',
    canvas: { width: 478, height: 378 },
  },
  { name: 'shader-sky-light', file: 'unit-shader-sky-light.tscn' },
  { name: 'shader-sky-half-res', file: 'unit-shader-sky-half-res.tscn' },
  // A sky shader in Real-Time mode: the rough ball reads a sharp sun disc through the fast filter.
  { name: 'shader-sky-realtime', file: 'unit-shader-sky-realtime.tscn', camera: 'Root/Camera3D' },
  // The same sky with fast_filter_high_quality on, from a Fixture project's project.godot.
  {
    name: 'shader-sky-realtime-high-quality',
    file: 'sky-fast-filter-high-quality/unit-shader-sky-realtime-high-quality.tscn',
    camera: 'Root/Camera3D',
  },
  // The balls reflect the sky baked again at TIME 0.75 s, within 1/255 of Godot 4.6.3 at frame 75.
  { name: 'shader-sky-time', file: 'unit-shader-sky-time.tscn', camera: 'Root/Camera3D', shaderTime: 0.75 },
  // The balls reflect the sun the clip turned at 0.3 s, baked again in place at the 1.0 s seek.
  {
    name: 'sky-light-step',
    file: 'unit-sky-light-step.tscn',
    camera: 'Root/Camera3D',
    select: 'Root/Clock',
    animationTime: 1.0,
  },
];
