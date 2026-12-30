import ReactThreeTestRenderer from '@react-three/test-renderer';
import { describe, expect, it } from 'vitest';
import { parsedNode } from '../../../parser/testing/parserKit';
import { NodePathProvider } from '../../../r3f/contexts/NodePathContext';
import { createEditRects, EditRectsProvider } from '../../../r3f/editRect/editRects';
import { BackBufferCopy } from './Component';
import '.';

describe('<BackBufferCopy>', () => {
  // back_buffer_copy.cpp:49
  it.each([
    ['its rect', { rect: 'Rect2(1, 2, 30, 40)' }, { x: 1, y: 2, w: 30, h: 40 }],
    ['the default rect', {}, { x: -100, y: -100, w: 200, h: 200 }],
  ])('publishes %s, which the selection box draws', async (_case, properties, expected) => {
    const rects = createEditRects();
    await ReactThreeTestRenderer.create(
      <EditRectsProvider rects={rects}>
        <NodePathProvider path="Root/X">
          <BackBufferCopy node={parsedNode({ type: 'BackBufferCopy', name: 'X' }, properties)} />
        </NodePathProvider>
      </EditRectsProvider>
    );

    expect(rects.get('Root/X')).toEqual(expected);
  });
});
