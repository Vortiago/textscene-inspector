import ReactThreeTestRenderer from '@react-three/test-renderer';
import type { ViewShow } from '@textscene/utils/viewShow';
import { describe, expect, it } from 'vitest';
import { NodePathProvider } from '../../../../r3f/contexts/NodePathContext';
import { ViewShowProvider } from '../../../../r3f/viewShow/ViewShowContext';
import { useShowsEditorDrawing } from './useShowsEditorDrawing';

async function isShownUnder(show: Partial<ViewShow>) {
  let isShown: boolean | undefined;
  function Probe() {
    isShown = useShowsEditorDrawing();
    return null;
  }
  await ReactThreeTestRenderer.create(
    <ViewShowProvider show={show}>
      <NodePathProvider path="Root/X">
        <Probe />
      </NodePathProvider>
    </ViewShowProvider>
  );
  return isShown;
}

describe('useShowsEditorDrawing', () => {
  it.each([
    { gizmos: true, collisions: true, isShown: true },
    { gizmos: true, collisions: false, isShown: true },
    { gizmos: false, collisions: true, isShown: true },
    { gizmos: false, collisions: false, isShown: false },
  ])('is $isShown with Gizmos $gizmos and Collisions $collisions', async ({ isShown, ...show }) => {
    expect(await isShownUnder(show)).toBe(isShown);
  });
});
