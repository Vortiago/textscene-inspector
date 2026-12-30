const GAME_WINDOW = { width: 320, height: 180 };

export const IN_GAME_SCENES = [
  // The last current Camera3D, not the editor orbit, and no preview sun or sky.
  { name: 'in-game-camera3d', file: 'in-game/unit-in-game-camera3d.tscn', mode: 'in-game', canvas: GAME_WINDOW },
  // The one variable: an orthographic Camera3D, whose view runs to each fragment, so the floor's specular varies.
  {
    name: 'in-game-orthographic-lighting',
    file: 'in-game/unit-in-game-orthographic-lighting.tscn',
    mode: 'in-game',
    canvas: GAME_WINDOW,
  },
  // The variables: a cull_mask of layers 1 and 4 over a box, lights and a decal, a shader that reads it, and a caster.
  {
    name: 'in-game-cull-mask',
    file: 'in-game/unit-in-game-cull-mask.tscn',
    mode: 'in-game',
    canvas: GAME_WINDOW,
  },
  // The one variable: the view. The 2D editor holds shader TIME at 0, where the In-game view runs it.
  { name: 'in-game-shader-time-editor-hold', file: 'in-game/unit-in-game-shader-time.tscn', mode: '2d' },
  // The Camera2D's offset moves the view, and a CanvasLayer bar stays at the top of the window.
  { name: 'in-game-camera2d', file: 'in-game/unit-in-game-camera2d.tscn', mode: 'in-game', canvas: GAME_WINDOW },
  // The variables: a zoomed Camera2D, a CanvasLayer, a ScrollContainer and two Parallax2D nodes, under both 2D snaps.
  {
    name: 'in-game-snap-2d',
    file: 'in-game-snap-2d/unit-in-game-snap-2d.tscn',
    mode: 'in-game',
    canvas: GAME_WINDOW,
  },
  // A CanvasLayer's ColorRect over the 3D world of the root viewport.
  {
    name: 'in-game-hud-over-world',
    file: 'in-game/unit-in-game-hud-over-world.tscn',
    mode: 'in-game',
    canvas: GAME_WINDOW,
  },
  // The project's window stretch: canvas_items keeps the base aspect in a square window, with black bars.
  {
    name: 'in-game-stretch',
    file: 'in-game-stretch/unit-in-game-stretch.tscn',
    mode: 'in-game',
    canvas: { width: 240, height: 240 },
  },
  // The variables: the settings of override.cfg, and those of the file the project names, which wins.
  {
    name: 'in-game-override-files',
    file: 'in-game-override-files/unit-in-game-override-files.tscn',
    mode: 'in-game',
    canvas: { width: 320, height: 240 },
  },
  // A shader's screen built-ins count the window's target: the window, or the base under viewport.
  {
    name: 'in-game-stretch-shader-canvas-items',
    file: 'in-game-stretch-shader-canvas-items/unit-in-game-stretch-shader-canvas-items.tscn',
    mode: 'in-game',
    canvas: GAME_WINDOW,
  },
  {
    name: 'in-game-stretch-shader-viewport',
    file: 'in-game-stretch-shader-viewport/unit-in-game-stretch-shader-viewport.tscn',
    mode: 'in-game',
    canvas: GAME_WINDOW,
  },
  // A transparent background: the window's clear stays transparent, and its bars are opaque black.
  {
    name: 'in-game-transparent',
    file: 'in-game-transparent/unit-in-game-transparent.tscn',
    mode: 'in-game',
    canvas: { width: 640, height: 240 },
  },
  // The stretch on a CanvasLayer and on an embedded window, beside the root canvas.
  {
    name: 'in-game-stretch-canvases',
    file: 'in-game-stretch-canvases/unit-in-game-stretch-canvases.tscn',
    mode: 'in-game',
    canvas: GAME_WINDOW,
  },
  // A Polygon2D and a Camera2D whose parent is the Node3D root draw on the root canvas.
  {
    name: 'in-game-canvas-under-node3d',
    file: 'in-game/unit-in-game-canvas-under-node3d.tscn',
    mode: 'in-game',
    canvas: GAME_WINDOW,
  },
  // Host writes through the open scene: a transform, a light's energy and a material from `scene.load`.
  {
    name: 'in-game-writes-3d',
    file: 'in-game/unit-in-game-writes-3d.tscn',
    mode: 'in-game',
    canvas: GAME_WINDOW,
    hostCalls: [
      { path: 'Group/Box', property: 'rotation', text: 'Vector3(0, -0.6, 0.3)' },
      { path: 'Omni', property: 'light_energy', text: '16.0' },
      { path: 'Group/Box', property: 'material_override', text: 'Resource("res://writes-red.tres")' },
    ],
  },
  // Host writes to the canvas: a Node2D, a Label's text, a Control's anchor and a texture from `scene.load`.
  {
    name: 'in-game-writes-2d',
    file: 'in-game/unit-in-game-writes-2d.tscn',
    mode: 'in-game',
    canvas: GAME_WINDOW,
    hostCalls: [
      { path: 'Group', property: 'rotation', text: '-0.8' },
      { path: 'Score', property: 'text', text: '"Score: 10"' },
      { path: 'Panel', property: 'anchor_right', text: '0.5' },
      { path: 'Icon', property: 'texture', text: 'Resource("res://writes-yellow.png")' },
    ],
  },
  // A host write to a node inside an instance, which lands as an override heading below the instance.
  {
    name: 'in-game-writes-instance',
    file: 'in-game/unit-in-game-writes-instance.tscn',
    mode: 'in-game',
    canvas: GAME_WINDOW,
    hostCalls: [{ path: 'Level/Group/Box', property: 'position', text: 'Vector3(1, 0.5, 1)' }],
  },
  // A host's call moves the current Camera3D from the first camera to the second.
  {
    name: 'in-game-call-camera3d',
    file: 'in-game/unit-in-game-call-camera3d.tscn',
    mode: 'in-game',
    canvas: GAME_WINDOW,
    hostCalls: [{ path: 'Side', method: 'make_current', args: [] }],
  },
  // A host's call moves the current Camera2D from the first enabled camera to the last.
  {
    name: 'in-game-call-camera2d',
    file: 'in-game/unit-in-game-call-camera2d.tscn',
    mode: 'in-game',
    canvas: GAME_WINDOW,
    hostCalls: [{ path: 'Right', method: 'make_current', args: [] }],
  },
  // The variables: a pushed modulate on a Control and the items below it, and a pushed self_modulate.
  {
    name: 'in-game-call-control-tint',
    file: 'in-game/unit-in-game-call-control-tint.tscn',
    mode: 'in-game',
    canvas: GAME_WINDOW,
    hostCalls: [
      { path: 'AnimationPlayer', method: 'play', args: ['"tint"'] },
      { path: 'AnimationPlayer', method: 'advance', args: ['0.5'] },
    ],
  },
  // The one variable: a position track moves three initially culled nodes into the camera.
  {
    name: 'in-game-call-cull-motion',
    file: 'in-game/unit-in-game-call-cull-motion.tscn',
    mode: 'in-game',
    canvas: GAME_WINDOW,
    hostCalls: [
      { settle: true },
      { path: 'AnimationPlayer', method: 'play', args: ['"cross"'] },
      { path: 'AnimationPlayer', method: 'advance', args: ['0.5'] },
    ],
  },
  // The one variable: the root_motion_track of the left AnimationPlayer, which holds its box still.
  {
    name: 'in-game-root-motion',
    file: 'in-game/unit-in-game-root-motion.tscn',
    mode: 'in-game',
    canvas: GAME_WINDOW,
    hostCalls: [
      { path: 'Held/AnimationPlayer', method: 'play', args: ['"walk"'] },
      { path: 'Held/AnimationPlayer', method: 'advance', args: ['0.5'] },
      { path: 'Moved/AnimationPlayer', method: 'play', args: ['"walk"'] },
      { path: 'Moved/AnimationPlayer', method: 'advance', args: ['0.5'] },
    ],
  },
];
