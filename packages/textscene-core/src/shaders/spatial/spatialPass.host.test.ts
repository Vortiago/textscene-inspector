import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { lightAt } from './positionalLights.testkit.js';
import { frameOf } from './sceneFeatures.testkit.js';
import { beforeEachDraw, writeSpatialBindings } from './spatialBindings.js';
import { LIT, PassView } from './spatialPass.testkit.js';

describe('host reads and writes in a spatial pass', () => {
  it.each([false, true])(
    'keeps all blocks current when a later hook installs a reader (nested %s)',
    (nested) => {
      const view = new PassView();
      const inner = new PassView();
      const spatial = view.surface();
      const direct = view.surface();
      const lights = spatial.blocks.get('directional_lights')!;
      const replacement = lights.sameLayout().words();
      let custom = false;
      beforeEachDraw(spatial, (drawn) => {
        if (drawn.scene !== view.world) return;
        if (nested) inner.render(() => inner.draw(spatial));
        lights.readEachDraw(() => (custom ? replacement : lights.words()));
      });
      view.scene.time = 2;
      view.scene.positionalLights = [lightAt(1, 1, 1)];
      inner.scene = frameOf({ camera: new THREE.PerspectiveCamera(55, 2, 0.5, 300) });
      writeSpatialBindings(direct, view.scene);
      view.render(() => {
        view.draw(spatial);
        for (const name of ['scene_data_block', 'implementation_data_block', 'directional_lights']) {
          const expected = direct.blocks.get(name)!.words().words;
          expect(view.bound(spatial, name).words, name).toEqual(expected);
        }
        custom = true;
        expect(view.bound(spatial, 'directional_lights')).toBe(replacement);
      });
    }
  );

  it('keeps an outer copy intact when the reader itself draws an inner view', () => {
    const outer = new PassView();
    const inner = new PassView();
    const spatial = outer.surface();
    const direct = outer.surface();
    const scene = spatial.blocks.get('scene_data_block')!;
    outer.scene.time = 4;
    inner.scene = frameOf({ camera: new THREE.PerspectiveCamera(42, 2, 1, 500) });
    writeSpatialBindings(direct, outer.scene);
    const expected = direct.blocks.get('scene_data_block')!.words().words;
    scene.readEachDraw((frame) => {
      const copy = scene.words();
      if (frame === outer.frame) {
        const nested = inner.render(() => inner.draw(spatial));
        expect(nested.words).not.toEqual(expected);
        expect(copy.words).toEqual(expected);
        expect(scene.words().words).toEqual(expected);
      }
      return copy;
    });
    expect(outer.render(() => outer.draw(spatial)).words).toEqual(expected);
  });

  it('keeps a host edit to its fallback out of the other materials of the pass', () => {
    const view = new PassView();
    const spatial = view.surface();
    const other = view.surface();
    const scene = spatial.blocks.get('scene_data_block')!;
    scene.readEachDraw(() => {
      const words = scene.words();
      words.setWord(0, 42);
      words.commitChanges();
      return words;
    });
    view.render(() => {
      const shared = view.draw(other);
      const original = shared.words.slice();
      const edited = view.draw(spatial);
      expect(edited.words[0]).toBe(42);
      expect(edited.words.subarray(1)).toEqual(original.subarray(1));
      expect(view.draw(other).words).toEqual(original);
    });
  });

  it.each(['before', 'after'])(
    'honours a host reader set %s the first draw, including its fallback',
    (when) => {
      const view = new PassView();
      const spatial = view.surface();
      const other = view.surface();
      const scene = spatial.blocks.get('scene_data_block')!;
      if (when === 'after') view.render(() => view.draw(spatial));
      let override: ReturnType<typeof scene.words> | undefined;
      scene.readEachDraw(() => override ?? scene.words());
      for (const time of [2, 3]) {
        view.scene.time = time;
        view.render(() => {
          const own = view.draw(spatial);
          expect(own.words).toEqual(view.draw(other).words);
          override = scene.sameLayout().words();
          expect(view.draw(spatial)).toBe(override);
          expect(view.draw(other)).not.toBe(override);
          override = undefined;
        });
      }
    }
  );

  it.each(['forward_plus', 'mobile', 'gl_compatibility'] as const)(
    'allows a host to write the %s bindings directly with just the surface and scene',
    (renderer) => {
      const view = new PassView();
      const spatial = view.surface(LIT, renderer);
      const other = view.surface(LIT, renderer);
      view.scene.time = 2;
      spatial.bindings.write(spatial, view.scene);
      const scene = spatial.blocks.get('scene_data_block')!.words();
      expect(scene.words).toEqual(view.render(() => view.draw(other)).words);
    }
  );

  it('honours a new record in the same pass and a live edit of that record in the next render', () => {
    const view = new PassView();
    const surface = view.surface();
    const changed = view.render(() => {
      const first = view.draw(surface).words.slice();
      view.scene = { ...view.scene, time: 2 };
      const second = view.draw(surface).words.slice();
      expect(second).not.toEqual(first);
      return second;
    });
    view.scene.time = 3;
    expect(view.render(() => view.draw(surface).words)).not.toEqual(changed);
    view.scene.time = 4;
    writeSpatialBindings(surface, view.scene);
    expect(view.bound(surface, 'scene_data_block').words).toEqual(
      surface.blocks.get('scene_data_block')!.words().words
    );
  });
});
