import { describe, expect, it } from 'vitest';
import { advanceClock, isParticleFrameActive, startClock } from './frames';
import { parseGpuEmitter } from './parseEmitter';

describe('GPU particle activity', () => {
  it('keeps an emitting loop alive through a phase wrap', () => {
    const emitter = parseGpuEmitter({}, 'Loop');
    const clock = startClock(emitter);
    advanceClock(clock, emitter, 0.9);
    advanceClock(clock, emitter, 0.2);
    expect([clock.cycle, isParticleFrameActive(clock, emitter, 3)]).toEqual([1, true]);
  });

  it('uses the constructor lifetime after an invalid value and ages only a non-emitting clock', () => {
    const emitter = parseGpuEmitter({ lifetime: '-1', speed_scale: '0.5' }, 'Stop');
    const clock = startClock(emitter);
    isParticleFrameActive(clock, emitter, 5);
    clock.emitting = false;
    expect(isParticleFrameActive(clock, emitter, 2.4)).toBe(true);
    expect(isParticleFrameActive(clock, emitter, 0.001)).toBe(false);
  });

  it('starts a one-shot tail after the first non-clear step that wraps', () => {
    const emitter = parseGpuEmitter({ one_shot: 'true', lifetime: '0.5' }, 'Flash');
    const clock = startClock(emitter);
    expect(advanceClock(clock, emitter, 0.9).emitting).toBe(true);
    expect(advanceClock(clock, emitter, 0.2).emitting).toBe(false);
    expect(isParticleFrameActive(clock, emitter, 0.6)).toBe(true);
    expect(isParticleFrameActive(clock, emitter, 0.01)).toBe(false);
  });
});
