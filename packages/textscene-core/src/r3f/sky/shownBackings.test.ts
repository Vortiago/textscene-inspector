import { describe, expect, it } from 'vitest';
import { setup } from '../../resources/textures/animatedtexture/animatedTexture.testkit';
import { ShownBackings } from './shownBackings';

describe('ShownBackings', () => {
  it('notes no change before a frame shows', () => {
    const { player } = setup();
    expect(new ShownBackings([player.proxy]).noteChange()).toBe(false);
  });

  it('notes a change once for each new frame', () => {
    const { players, player, gl } = setup();
    const release = players.retain(player, { drawBase: false });
    const shown = new ShownBackings([player.proxy]);
    players.draw(gl, 1, true);
    const first = [shown.noteChange(), shown.noteChange()];
    players.draw(gl, 0.3, true);
    expect([...first, shown.noteChange()]).toEqual([true, false, true]);
    release();
  });
});
