import { it } from 'vitest';
import type { Node } from 'three/webgpu';
import { generatedFragmentShader } from '../../generatedShader.testkit.js';
import { computePasses } from '../../template/compute/computePasses.js';
import { ownTemplateStage } from '../../template/link.js';
import { emitComputePass } from '../../template/compute/emitComputePass.js';
it('dump', () => {
  const [pass] = computePasses(ownTemplateStage('effects/copy.glsl', 'compute', '#define MODE_MIPMAP\n'));
  const draw = emitComputePass(pass!);
  console.log([...draw.textures.keys()], [...draw.uniforms.keys()]);
  console.log(
    generatedFragmentShader((draw.mesh.material as unknown as { fragmentNode: Node }).fragmentNode)
  );
});
