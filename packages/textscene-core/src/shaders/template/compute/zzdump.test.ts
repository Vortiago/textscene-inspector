import { it } from 'vitest';
import { computePasses } from './computePasses.js';
import { ownTemplateStage } from '../link.js';
import { printTemplateStage } from '../printTemplate.js';
it('dump', () => {
  const passes = computePasses(
    ownTemplateStage('effects/copy.glsl', 'compute', '\n#define MODE_GAUSSIAN_BLUR\n#define MODE_GLOW\n')
  );
  console.log(printTemplateStage(passes[4]!.stage).split('void main()')[1]);
});
