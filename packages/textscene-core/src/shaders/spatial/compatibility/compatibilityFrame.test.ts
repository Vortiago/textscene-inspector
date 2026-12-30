import { describe, expect, it } from 'vitest';
import { MAX_DIRECTIONAL_LIGHTS } from '../../../godot/rendering/lights/directionalShadow.js';
import { frameOf, SHADOW, SUN } from '../sceneFeatures.testkit.js';
import { compatibilityFrame, sunAt } from './compatibilityFrame.js';

describe('sunAt', () => {
  it('reads the base sun from the front and the shadowed suns from the back', () => {
    const first = { ...SUN, shadow: SHADOW };
    const second = { ...first, energy: 3 };
    const frame = compatibilityFrame(frameOf({ directionalLights: [first, SUN, second] }));

    expect(sunAt(frame, 0)).toBe(SUN);
    expect(sunAt(frame, MAX_DIRECTIONAL_LIGHTS - 1)).toBe(first);
    expect(sunAt(frame, MAX_DIRECTIONAL_LIGHTS - 2)).toBe(second);
  });

  it('leaves a shadow slot empty when another light takes over the scene index', () => {
    const shadowed = { ...SUN, shadow: SHADOW };
    const directionalLights = [shadowed, SUN];
    const scene = frameOf({ directionalLights });
    expect(sunAt(compatibilityFrame(scene), MAX_DIRECTIONAL_LIGHTS - 1)).toBe(shadowed);

    directionalLights.shift();
    expect(sunAt(compatibilityFrame(scene), MAX_DIRECTIONAL_LIGHTS - 1)).toBeUndefined();
  });

  it('reads a shadowed sun from slot zero when every slot casts a shadow', () => {
    const directionalLights = Array.from({ length: MAX_DIRECTIONAL_LIGHTS }, (_, energy) => ({
      ...SUN,
      energy,
      shadow: SHADOW,
    }));
    const frame = compatibilityFrame(frameOf({ directionalLights }));
    expect(sunAt(frame, 0)).toBe(directionalLights.at(-1));
  });
});
