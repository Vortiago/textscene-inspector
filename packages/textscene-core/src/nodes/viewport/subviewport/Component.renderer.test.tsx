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

/** The targets each of three frames of a ONCE viewport draws into, under `method` from the third. */
async function targetsByFrame(content: string, method: string) {
  const tscn = onceNeverCleared(content);
  const frames = await framesOf(tscn, 3, async (frame, { replaceScene }) => {
    if (frame !== 2) return;
    project.settings = { 'rendering/renderer/rendering_method': method };
    await replaceScene(tscn);
  });
  return frames.map((draws) => draws.flatMap(({ bound }) => bound ?? []));
}

afterEach(() => {
  project.settings = null;
});

describe.each(['Polygon2D', 'ColorRect'])('a spent ONCE viewport of a %s that never clears', (content) => {
  it('draws into a new target under another renderer', async () => {
    const [first, second, third] = await targetsByFrame(content, 'gl_compatibility');
    expect(first).not.toEqual([]);
    expect(second).toEqual([]);
    expect(third).not.toEqual([]);
    expect(third!.filter((target) => first!.includes(target))).toEqual([]);
  });

  it('stays spent under the same renderer (edge case)', async () => {
    const [, , third] = await targetsByFrame(content, 'forward_plus');
    expect(third).toEqual([]);
  });
});
