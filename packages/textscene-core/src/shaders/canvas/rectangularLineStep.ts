import { attribute, float, length, max, screenSize, vec2, vec4 } from 'three/tsl';
import type { TemplateUniforms } from '../template/templateUniforms.js';
import type { ClipStep } from '../template/vulkanStage.js';
import type { Float, Stacked, Vec2, Vec4 } from '../tslTypes.js';
import { CANVAS_DATA } from './canvasBindings.js';
import { LINE_SIDE_ATTRIBUTE, LINE_TOWARD_ATTRIBUTE } from './rectangularLines.js';

/** The shortest line length that still has a direction, in framebuffer pixels. */
const SHORTEST_ALONG = 1e-6;

/**
 * Moves each corner of a `rectangularLines` quad half a framebuffer pixel across its line, after the
 * varyings, so a fragment reads the point on the line as Vulkan's does. The other end is placed by
 * the item's own transforms alone: a `vertex()` write, a skin and a multimesh instance leave it.
 */
export function rectangularLineStep(uniforms: TemplateUniforms): ClipStep {
  const read = <T>(name: string, type: string) => uniforms.uniformOf(name, type) as unknown as T;
  const worldX = read<Vec2>('params.world_x', 'vec2');
  const worldY = read<Vec2>('params.world_y', 'vec2');
  const worldOfs = read<Vec2>('params.world_ofs', 'vec2');
  const canvasTransform = read<Vec4>(`${CANVAS_DATA}.canvas_transform`, 'mat4');
  const screenTransform = read<Vec4>(`${CANVAS_DATA}.screen_transform`, 'mat4');
  const toward = attribute(LINE_TOWARD_ATTRIBUTE, 'vec2') as unknown as Vec2;
  const side = attribute(LINE_SIDE_ATTRIBUTE, 'float') as unknown as Float;
  const pixels = screenSize as unknown as Vec2;
  return (clip) => {
    const placed = worldX.mul(toward.x).add(worldY.mul(toward.y)).add(worldOfs);
    const towardClip = screenTransform.mul(canvasTransform.mul(vec4(placed, 0, 1))) as unknown as Vec4;
    const along = towardClip.xy.div(towardClip.w).sub(clip.xy.div(clip.w)).mul(pixels);
    const across = vec2(along.y.negate(), along.x).div(max(length(along), float(SHORTEST_ALONG)));
    (clip.xy.addAssign(across.mul(side).div(pixels).mul(clip.w)) as unknown as Stacked).toStack();
  };
}
