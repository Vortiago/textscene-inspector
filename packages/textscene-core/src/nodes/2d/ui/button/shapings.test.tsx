import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import { controlNode, solveNode, withThemeItems } from '../../../../r3f/controls/native/testing/solveNode';
import { walked } from '../../../../r3f/controls/native/testing/walk';
import { controlProps } from '../control/testing/controlProps';
import { AutowrapMode } from '../../../../godot/text/textServerEnums';
import * as buttonBase from '../../../../r3f/controls/native/buttonBase';
import '../../../../r3f/controls/index';

vi.mock('../../../../r3f/contexts/ProjectSettingsContext', () => ({
  useProjectSettings: () => ({ settings: null, viewportSize: { width: 1152, height: 648 }, themeScale: 1 }),
}));

vi.mock('../../../../r3f/controls/native/text/BundledCanvasRun', async () => ({
  default: (await import('../../../../r3f/controls/native/testing/bundledRunStub')).BundledRunStub,
}));

vi.mock('../../../../r3f/controls/native/buttonBase', async (importOriginal) => {
  const original = await importOriginal<typeof buttonBase>();
  return { ...original, shapeButtonLabel: vi.fn(original.shapeButtonLabel) };
});

afterEach(() => vi.mocked(buttonBase.shapeButtonLabel).mockClear());

function button(properties: Record<string, unknown>): SolveNode {
  const props = controlProps({
    name: 'B',
    text: 'Two words',
    offsetRight: 120,
    offsetBottom: 60,
    ...properties,
  });
  return withThemeItems({ ...solveNode(), path: 'B', node: controlNode('B', 'Button', props) });
}

async function shapingsOf(root: SolveNode): Promise<number> {
  await walked(root);
  return vi.mocked(buttonBase.shapeButtonLabel).mock.calls.length;
}

describe('the shapings of one Button label across a solve and a paint', () => {
  it('shapes a label that does not wrap once', async () => {
    expect(await shapingsOf(button({}))).toBe(1);
  });

  it('shapes a wrapping label once: each width wraps the one shape', async () => {
    expect(await shapingsOf(button({ autowrapMode: AutowrapMode.AUTOWRAP_WORD }))).toBe(1);
  });

  it('shapes a wrapping label once when its height grows to the wrapped minimum', async () => {
    const grows = button({ autowrapMode: AutowrapMode.AUTOWRAP_WORD, offsetRight: 60, offsetBottom: 0 });
    expect(await shapingsOf(grows)).toBe(1);
  });
});
