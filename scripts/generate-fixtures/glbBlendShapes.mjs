import { writeFileSync } from 'node:fs';
import { blendShapesGlb } from '../../packages/textscene-core/src/resources/formats/glb/testing/blendShapesGlb.ts';

const bytes = blendShapesGlb({ meshWeights: [1], targetNames: ['lift'] });
writeFileSync(
  new URL('../../scenes/fixtures/meshes/unit-glb-blend-shapes.glb', import.meta.url),
  new Uint8Array(bytes)
);
