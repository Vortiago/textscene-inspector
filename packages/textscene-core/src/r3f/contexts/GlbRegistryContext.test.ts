import { renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { glbRegistryOf } from '../internal/glb-scene-root/glbRegistry';
import { useGlbRegistry } from './GlbRegistryContext';
import { SelectionProvider, useSelection } from './SelectionContext';

it('shares mounted roots with path readers of this view alone', () => {
  function useView() {
    return { registry: useGlbRegistry(), objects: useSelection().nodeObjectMap };
  }
  const first = renderHook(useView, { wrapper: SelectionProvider }).result.current;
  const other = renderHook(useView, { wrapper: SelectionProvider }).result.current;
  expect(first.registry).toBe(glbRegistryOf(first.objects));
  expect(other.registry).not.toBe(first.registry);
  expect(renderHook(useGlbRegistry).result.current).not.toBe(first.registry);
});
