import { CANVAS_SCENES } from './e2e/canvasScenes.mjs';
import { FOG_SCENES } from './fogScenes.mjs';
import { MESH_SCENES } from './e2e/meshScenes.mjs';
import { PARTICLE_SCENES } from './e2e/particleScenes.mjs';
import { PARTICLE_TRAIL_SCENES } from './particleTrailScenes.mjs';
import { SKY_SCENES } from './e2e/skyScenes.mjs';
import { HEAD_CASES } from './heads/headCases.mjs';
import { PROBES } from './probes/probes.mjs';

/** A scene or a head case proves a row that no probe reaches. */
export const ROW_PROOFS = [
  ...PROBES,
  ...SKY_SCENES,
  ...MESH_SCENES,
  ...CANVAS_SCENES.filter(({ rows }) => rows),
  ...PARTICLE_SCENES,
  ...FOG_SCENES,
  ...PARTICLE_TRAIL_SCENES,
  ...HEAD_CASES.filter(({ rows }) => rows.length > 0).map(({ id, rows }) => ({
    name: `head-${id}`,
    rows,
    isVerdictCase: true,
  })),
];
