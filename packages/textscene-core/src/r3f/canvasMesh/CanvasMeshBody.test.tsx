import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  READY_REFERENCE,
  renderWithTexture,
  TEXTURE_REFERENCE,
  type FileLoadState,
} from './textureLoadStates.testkit';
import { TestDrawer, type DrawerProps } from './testDrawer.testkit';
import { mountedSlots, onlySlot } from '../canvasShader/slotProps.testkit';

vi.mock('../canvasShader/CanvasShaderSlot', async () =>
  (await import('../canvasShader/slotProps.testkit')).recordingSlotModule()
);

async function render(props: DrawerProps, file?: FileLoadState) {
  return renderWithTexture(<TestDrawer {...props} />, file);
}

/** The mesh commands the item asks its slot to draw. */
function meshCommands() {
  return onlySlot().commands.flatMap((command) => (command.kind === 'mesh' ? [command] : []));
}

describe('CanvasMeshBody texture states', () => {
  it.each([
    ['white', 1],
    ['nothing', 0],
  ] as const)('with no texture and withoutTexture %s draws %i surfaces', async (withoutTexture, count) => {
    await render({ withoutTexture });

    expect(mountedSlots().flatMap(({ commands }) => commands)).toHaveLength(count);
  });

  it.each(['white', 'nothing'] as const)(
    'with a ready texture and withoutTexture %s draws the mapped surface',
    async (withoutTexture) => {
      await render({ texture: READY_REFERENCE, withoutTexture });

      expect(onlySlot().texture).not.toBeNull();
    }
  );

  it.each(['white', 'nothing'] as const)(
    'with an arriving texture and withoutTexture %s draws nothing',
    async (withoutTexture) => {
      await render({ texture: TEXTURE_REFERENCE, withoutTexture }, 'arriving');

      expect(mountedSlots()).toHaveLength(0);
    }
  );

  it('with a failed texture and withoutTexture white draws the surface with no texture', async () => {
    await render({ texture: TEXTURE_REFERENCE, withoutTexture: 'white' }, 'failed');

    expect(onlySlot().texture).toBeNull();
  });

  it('with a failed texture and withoutTexture nothing draws nothing', async () => {
    await render({ texture: TEXTURE_REFERENCE, withoutTexture: 'nothing' }, 'failed');

    expect(mountedSlots()).toHaveLength(0);
  });
});

describe('CanvasMeshBody untextured surfaces', () => {
  const untexturedFlags = () => meshCommands().map((command) => command.isUntextured === true);

  it("draws an untextured surface beside the item's textured one", async () => {
    await render({ texture: READY_REFERENCE, drawsUntextured: true });

    expect(untexturedFlags()).toEqual([false, true]);
  });

  it('draws the untextured surface alone with no texture, where withoutTexture nothing draws no other', async () => {
    await render({ withoutTexture: 'nothing', drawsUntextured: true });

    expect(untexturedFlags()).toEqual([true]);
  });

  it('draws nothing while the texture arrives, the untextured surface included', async () => {
    const props = { texture: TEXTURE_REFERENCE, withoutTexture: 'nothing', drawsUntextured: true } as const;
    await render(props, 'arriving');

    expect(mountedSlots()).toHaveLength(0);
  });
});

describe('CanvasMeshBody lines', () => {
  it('draws 1 px lines as the lines primitive, two indices a segment', async () => {
    await render({ drawsLines: true });
    const [command] = meshCommands();

    expect([command?.arrays.primitive, command?.arrays.indices?.length]).toEqual(['lines', 6]);
  });
});

describe('CanvasMeshBody placement', () => {
  it('places a surface that carries a matrix by it, and by its position again once it stops', async () => {
    const matrix = new THREE.Matrix4().makeTranslation(5, 0, 0);
    const { update } = await renderWithTexture(<TestDrawer matrix={matrix} />);
    expect(meshCommands()[0]?.transform?.tx).toBe(5);

    await update(<TestDrawer />);

    expect(meshCommands()[0]?.transform).toBeUndefined();
  });
});

describe('CanvasMeshBody light reads', () => {
  it('asks for a light read while a surface draws', async () => {
    const { registerItem } = await render({ texture: READY_REFERENCE });

    expect(registerItem).toHaveBeenCalled();
  });

  it.each([
    ['no texture that draws nothing', { withoutTexture: 'nothing' }, undefined],
    [
      'a failed texture that draws nothing',
      { texture: TEXTURE_REFERENCE, withoutTexture: 'nothing' },
      'failed',
    ],
    ['an arriving texture', { texture: TEXTURE_REFERENCE }, 'arriving'],
  ] as const)('asks for none with %s', async (_case, props, file) => {
    const { registerItem } = await render(props, file);

    expect(registerItem).not.toHaveBeenCalled();
  });
});

describe('CanvasMeshBody colour', () => {
  it('hands the modulate to the slot, and draws white vertices without an array colour', async () => {
    await render({ modulate: 'Color(0.5, 0.25, 1, 0.5)' });

    expect(onlySlot().finalModulate).toEqual({ r: 0.5, g: 0.25, b: 1, a: 0.5 });
    expect(meshCommands()[0]?.arrays.colors).toEqual([]);
  });

  it('draws the array colour on the vertices', async () => {
    const arrayColor = { r: 0.5, g: 1, b: 1, a: 0.5 };
    await render({ arrayColor });

    expect(meshCommands()[0]?.arrays.colors).toEqual([arrayColor]);
  });
});
