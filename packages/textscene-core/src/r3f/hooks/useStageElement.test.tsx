import { afterEach, describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { useThree } from '@react-three/fiber';
import { StageElementProvider, useStageElement } from './useStageElement';

let renderer: Awaited<ReturnType<typeof ReactThreeTestRenderer.create>> | undefined;

afterEach(async () => {
  await renderer?.unmount();
  renderer = undefined;
});

/** The stage element and the canvas the hook read, as one probe in the canvas saw them. */
async function readStage(stand: HTMLElement | null) {
  const seen: { stage?: HTMLElement; canvas?: HTMLElement } = {};
  function Probe() {
    seen.stage = useStageElement();
    seen.canvas = useThree((state) => state.gl.domElement);
    return null;
  }
  renderer = await ReactThreeTestRenderer.create(
    stand ? (
      <StageElementProvider element={stand}>
        <Probe />
      </StageElementProvider>
    ) : (
      <Probe />
    )
  );
  return seen;
}

describe('useStageElement', () => {
  it('is the canvas of the view where nothing stands in for it', async () => {
    const { stage, canvas } = await readStage(null);

    expect(stage).toBe(canvas);
  });

  it('is the stand-in a render worker is given', async () => {
    const stand = document.createElement('div');

    const { stage, canvas } = await readStage(stand);

    expect(stage).toBe(stand);
    expect(stage).not.toBe(canvas);
  });
});
