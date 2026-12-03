/** Previewer goldens, not three.js pages: only the previewer lights and integrates the maps (ADR-0103). */
export const FOG_SCENES = [
  { name: 'fog-shader-density-albedo', kind: 'golden', rows: ['fog.fog.DENSITY', 'fog.fog.ALBEDO'] },
  { name: 'fog-shader-emission', kind: 'golden', rows: ['fog.fog.DENSITY', 'fog.fog.EMISSION'] },
  { name: 'fog-shader-uvw-size', kind: 'golden', rows: ['fog.fog.DENSITY', 'fog.fog.UVW', 'fog.fog.SIZE'] },
  { name: 'fog-shader-sdf', kind: 'golden', rows: ['fog.fog.DENSITY', 'fog.fog.SDF'] },
  {
    name: 'fog-shader-positions',
    kind: 'golden',
    rows: ['fog.fog.DENSITY', 'fog.fog.WORLD_POSITION', 'fog.fog.OBJECT_POSITION'],
  },
  {
    name: 'fog-shader-time-constants',
    kind: 'golden',
    rows: ['fog.fog.DENSITY', 'fog.global.TIME', 'fog.constants.PI', 'fog.constants.TAU', 'fog.constants.E'],
  },
];
