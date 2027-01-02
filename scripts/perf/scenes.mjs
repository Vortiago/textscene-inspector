/** Close enough that a few lights fill the view, where the 2D light pass costs most per frame. */
const DUNGEON_ZOOM_NOTCHES = 12;

/**
 * @type {Array<{ name: string, file: string, inGameFrame?: { width: number, height: number },
 *   writesEachFrame?: { parent: string, count: number, dimension?: 2 | 3 }, zoomNotches?: number,
 *   particleWork?: 'idle' | 'active', retainedShadows?: number, staticBoxes?: number, buildOnce?: string,
 *   spatialPasses?: { reads: number, packs: number }, atlases?: { depth: number, colour: number },
 *   blits?: Array<{ step: string, colour: boolean, depth: boolean, stencil: boolean,
 *     regions?: { maxCalls: number, maxFraction: number } }>,
 *   pointSteps?: string[], gesture?: keyof typeof import('./cameraGestures.mjs').CAMERA_GESTURES }>}
 */
export const BUDGET_SCENES = [
  { name: 'depth-fog', file: 'unit-depth-fog.tscn', staticBoxes: 3 },
  { name: 'fog-volume', file: 'unit-fog-volume.tscn' },
  { name: 'sun-soft-shadow', file: 'sun-soft-shadow/unit-spatial-shader-lit-sun-soft-shadow.tscn' },
  {
    name: 'sun-soft-shadow-hard-twin',
    file: 'sun-soft-shadow/unit-spatial-shader-lit-sun-hard-shadow-twin.tscn',
    atlases: { depth: 0, colour: 1, stationaryCasters: 40 },
    spatialPasses: { reads: 2, packs: 6 },
  },
  {
    name: 'compatibility-sun-shadows',
    file: 'compatibility-lit/unit-compatibility-lit-sun-shadows.tscn',
    spatialPasses: { reads: 2, packs: 8 },
  },
  { name: 'compatibility-sky', file: 'compatibility-lit/unit-compatibility-lit-sky.tscn' },
  { name: 'compatibility-lamps', file: 'compatibility-lit/unit-compatibility-lamp-limit.tscn' },
  { name: 'glow', file: 'unit-glow-strength.tscn' },
  { name: 'reflection-probe', file: 'unit-reflection-probe.tscn' },
  { name: 'ssao', file: 'unit-environment-ssao.tscn' },
  { name: 'ssao-normals', file: 'unit-environment-ssao-normals.tscn' },
  { name: 'ssao-high', file: 'ssao-high/unit-environment-ssao-high.tscn' },
  { name: 'ssao-ultra', file: 'ssao-ultra/unit-environment-ssao-ultra.tscn' },
  // Copying the previous frame or the depth can submit one point per pixel without changing the draws.
  { name: 'ssil', file: 'unit-environment-ssil.tscn', pointSteps: ['Scene draw'] },
  { name: 'ssr', file: 'unit-environment-ssr.tscn', pointSteps: ['Back buffer copy'] },
  { name: 'omni-spot-lights', file: 'perf-spatial-shader-omni-spot.tscn', retainedShadows: 8 },
  {
    name: 'shared-viewport-shadows',
    file: 'perf-sub-viewport-shared-shadows.tscn',
    retainedShadows: 2,
  },
  // Shaders that read no shadow, fog or screen buffer: a pass that runs for one of those fails here.
  { name: 'spatial-shader-unshaded', file: 'unit-spatial-shader-unshaded.tscn' },
  { name: 'spatial-shader-lit', file: 'unit-spatial-shader-lit-sun-light.tscn' },
  { name: 'pointlight2d', file: 'unit-pointlight2d-blend.tscn' },
  { name: 'modulate-200-sprites', file: 'perf-modulate-200-sprites.tscn' },
  {
    name: 'demo-3d-platformer',
    file: 'demos/3d/platformer/game.tscn',
    pointSteps: ['Back buffer copy'],
    buildOnce: 'colour',
    atlases: { depth: 1, colour: 0 },
    blits: [
      {
        step: 'Back buffer copy',
        colour: false,
        depth: true,
        stencil: false,
        regions: { maxCalls: 16, maxFraction: 0.1 },
      },
      { step: 'Scene draw', colour: true, depth: false, stencil: false },
    ],
  },
  {
    name: 'demo-3d-platformer-write-each-frame',
    pointSteps: ['Back buffer copy'],
    file: 'demos/3d/platformer/game.tscn',
    writesEachFrame: { parent: 'Coins', count: 1 },
  },
  { name: 'canvas-item-instances', file: 'unit-canvas-item-translated-instances.tscn' },
  { name: 'demo-2d-lights-and-shadows', file: 'demos/2d/lights_and_shadows/light_shadows.tscn' },
  { name: 'canvas-group-nested', file: 'unit-canvas-group-nested.tscn' },
  { name: 'clip-children-and-draw', file: 'unit-clip-children-and-draw.tscn' },
  { name: 'canvas-sdf', file: 'unit-canvas-sdf.tscn' },
  { name: 'canvas-sdf-pan', file: 'unit-canvas-sdf.tscn', gesture: 'pan-2d' },
  { name: 'dungeon', file: 'dungeon.tscn' },
  {
    name: 'dungeon-write-each-frame',
    file: 'dungeon.tscn',
    writesEachFrame: { parent: 'Floor', count: 1, dimension: 2 },
  },
  { name: 'dungeon-pan', file: 'dungeon.tscn', gesture: 'pan-2d' },
  // A light enters the view each sweep and drops another from an item's list: no React commit.
  { name: 'pan-light-edge', file: 'unit-pointlight2d-pan-light-edge.tscn', gesture: 'pan-2d-cross' },
  { name: 'dungeon-zoom', file: 'dungeon.tscn', gesture: 'zoom-2d' },
  { name: 'dungeon-zoomed-in', file: 'dungeon.tscn', zoomNotches: DUNGEON_ZOOM_NOTCHES },
  {
    name: 'dungeon-zoomed-in-pan',
    file: 'dungeon.tscn',
    zoomNotches: DUNGEON_ZOOM_NOTCHES,
    gesture: 'pan-2d',
  },
  { name: 'depth-fog-orbit', file: 'unit-depth-fog.tscn', gesture: 'orbit-3d', staticBoxes: 3 },
  { name: 'fog-volume-orbit', file: 'unit-fog-volume.tscn', gesture: 'orbit-3d' },
  { name: 'depth-fog-pan', file: 'unit-depth-fog.tscn', gesture: 'pan-3d' },
  { name: 'depth-fog-zoom', file: 'unit-depth-fog.tscn', gesture: 'zoom-3d' },
  { name: 'depth-fog-freelook', file: 'unit-depth-fog.tscn', gesture: 'freelook-3d', staticBoxes: 3 },
  {
    name: 'in-game-camera3d',
    file: 'in-game/unit-in-game-camera3d.tscn',
    staticBoxes: 1,
    inGameFrame: { width: 320, height: 180 },
  },
  // 1024 random start times change a frame on most draws. The budget guards draw calls and React commits.
  {
    name: 'tile-map-layer-animation',
    file: 'perf-tile-map-layer-animation.tscn',
    inGameFrame: { width: 1152, height: 648 },
  },
  // The two visible emitters keep playing in the In-game view.
  {
    name: 'in-game-particles',
    file: 'in-game/unit-in-game-particles-play.tscn',
    particleWork: 'active',
    inGameFrame: { width: 320, height: 180 },
  },
  {
    name: 'in-game-hud-over-world',
    file: 'in-game/unit-in-game-hud-over-world.tscn',
    inGameFrame: { width: 320, height: 180 },
  },
  {
    name: 'in-game-particle-cull',
    file: 'in-game/perf-gpu-particles-cull.tscn',
    particleWork: 'idle',
    inGameFrame: { width: 320, height: 180 },
  },
  {
    name: 'msaa-depth',
    file: 'msaa-3d/perf-msaa-depth.tscn',
    blits: [
      { step: 'Back buffer copy', colour: false, depth: true, stencil: false },
      { step: 'Scene draw', colour: true, depth: true, stencil: true },
    ],
  },
];

/** The scenes of shard `k/n`, dealt in turn: the heavy demos sit side by side in the list. */
export function scenesOfShard(scenes, shard) {
  const [k, n, ...extra] = shard.split('/').map(Number);
  if (extra.length > 0 || !Number.isInteger(k) || !Number.isInteger(n) || !(k >= 1 && k <= n))
    throw new Error(`expected a shard k/n with 1 <= k <= n, got ${shard}`);
  return scenes.filter((_scene, index) => index % n === k - 1);
}
