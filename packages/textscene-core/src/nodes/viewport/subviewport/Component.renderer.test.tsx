import { afterEach, describe, expect, it, vi } from 'vitest';
import { framesOf } from './viewportPasses.testkit';

import '../../../r3f/nodes/index';
import '../../../r3f/controls/index';

const project = vi.hoisted(() => ({ settings: null as Record<string, string> | null }));

vi.mock('../../../r3f/contexts/ProjectSettingsContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../r3f/contexts/ProjectSettingsContext')>();
  return { ...actual, useProjectSettings: () => ({ ...actual.useProjectSettings(), ...project }) };
});

const onceNeverCleared = (content: string) => `[gd_scene format=3]

[node name="Root" type="Node2D"]

[node name="View" type="SubViewport" parent="."]
size = Vector2i(32, 32)
render_target_update_mode = 1
render_target_clear_mode = 1

[node name="Content" type="${content}" parent="View"]
`;

const isOfView = (name: string) => name.startsWith('View::');

/** What each of four frames of a ONCE viewport draws and into which target, `method` from the third on. */
async function drawsByFrame(content: string, method: string) {
  const tscn = onceNeverCleared(content);
  const frames = await framesOf(tscn, 4, async (frame, { replaceScene }) => {
    if (frame !== 2) return;
    project.settings = { 'rendering/renderer/rendering_method': method };
    await replaceScene(tscn);
  });
  return frames.map((draws) => ({
    targets: draws.flatMap(({ bound }) => (bound && isOfView(bound.texture.name) ? [bound] : [])),
    scenes: draws.map(({ scene }) => scene).filter(({ name }) => isOfView(name)),
  }));
}

afterEach(() => {
  project.settings = null;
});

describe.each(['Polygon2D', 'ColorRect'])('a spent ONCE viewport of a %s that never clears', (content) => {
  it('draws into a new target under another renderer, one frame after it loads', async () => {
    const [first, second, third, fourth] = await drawsByFrame(content, 'gl_compatibility');
    expect(first!.targets).not.toEqual([]);
    expect(second!.targets).toEqual([]);
    expect(third!.targets).toEqual([]);
    expect(fourth!.targets).not.toEqual([]);
    expect(fourth!.targets.filter((target) => first!.targets.includes(target))).toEqual([]);
  });

  it('keeps its pass mounted under another renderer', async () => {
    const [first, , , fourth] = await drawsByFrame(content, 'gl_compatibility');
    expect(first!.scenes).toHaveLength(1);
    expect(fourth!.scenes[0]).toBe(first!.scenes[0]);
  });

  it('stays spent under the same renderer (edge case)', async () => {
    const [, , third, fourth] = await drawsByFrame(content, 'forward_plus');
    expect([...third!.targets, ...fourth!.targets]).toEqual([]);
  });
});
