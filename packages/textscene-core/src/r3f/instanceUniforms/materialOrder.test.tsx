import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import type { MaterialOrder } from '../../shaders/uniforms/materialOrder';
import { MaterialPass, MaterialSurface, useMaterialOrder } from './materialOrder';

async function orderInside(tree: (probe: React.ReactNode) => React.ReactNode): Promise<MaterialOrder> {
  let seen: MaterialOrder | undefined;
  function Probe() {
    seen = useMaterialOrder();
    return null;
  }
  await ReactThreeTestRenderer.create(<>{tree(<Probe />)}</>);
  return seen!;
}

describe('material order', () => {
  it("gives a surface's own material pass 0", async () => {
    const order = await orderInside((probe) => <MaterialSurface surface={2}>{probe}</MaterialSurface>);

    expect(order).toEqual({ surface: 2, pass: 0 });
  });

  it('gives a next pass its surface and its pass', async () => {
    const order = await orderInside((probe) => (
      <MaterialSurface surface={2}>
        <MaterialPass pass={3}>{probe}</MaterialPass>
      </MaterialSurface>
    ));

    expect(order).toEqual({ surface: 2, pass: 3 });
  });

  it('gives a material under no surface the first place (edge case)', async () => {
    expect(await orderInside((probe) => probe)).toEqual({ surface: 0, pass: 0 });
  });
});
