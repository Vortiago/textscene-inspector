import { afterEach, describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { OmniLight3D } from './Component';
import type { TscnNode } from '../../../../parser/types';
import type { OmniLight3DProperties } from './types';

const handlerAsks = vi.hoisted(() => [] as boolean[]);
const handler = vi.hoisted(() => ({ state: 'loading' }));

vi.mock('../../../../r3f/canvasRenderer/canvasNodesHandler', () => ({
  useNodesHandler: (_gl: unknown, isNeeded = true) => {
    handlerAsks.push(isNeeded);
    return handler.state;
  },
}));

function omni(overrides: Partial<OmniLight3DProperties>): TscnNode {
  const properties = { name: 'Lamp', omni_range: 5, ...overrides } as OmniLight3DProperties;
  return { rawProperties: {}, name: 'Lamp', type: 'OmniLight3D', children: [], properties };
}

/** Whether the light's last render asked its renderer for the nodes handler. */
async function asksForHandler(overrides: Partial<OmniLight3DProperties>): Promise<boolean> {
  handlerAsks.length = 0;
  await ReactThreeTestRenderer.create(<OmniLight3D node={omni(overrides)} />);
  return handlerAsks.at(-1)!;
}

describe('the cube shadow copy of an OmniLight3D', () => {
  it('loads the nodes handler for a shadow in the default cube mode', async () => {
    expect(await asksForHandler({ shadow_enabled: true })).toBe(true);
  });

  it('loads nothing for a light with no shadow (edge case)', async () => {
    expect(await asksForHandler({ shadow_enabled: false })).toBe(false);
  });

  it('loads nothing for a Dual Paraboloid shadow, which draws its casters straight in (edge case)', async () => {
    expect(await asksForHandler({ shadow_enabled: true, omni_shadow_mode: 0 })).toBe(false);
  });

  afterEach(() => {
    handler.state = 'loading';
    vi.restoreAllMocks();
  });

  it('warns that Cube shadows are gone when the nodes handler fails to load', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    handler.state = 'failed';
    await asksForHandler({ shadow_enabled: true });
    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(/did not load, so no omni light casts a Cube shadow/)
    );
  });
});
