import { describe, expect, it } from 'vitest';
import { parseTemplateStage } from '../template/parseTemplate.js';
import { preprocess } from '../template/preprocess.js';
import type { DefaultLayoutNode, InterfaceBlockNode } from '../template/templateTree.js';
import { structsOf } from './computeProgram.js';
import { blockLayoutOf, defaultsAfter, NO_DEFAULTS } from './blockQualifiers.js';
import { ComputeRefusal } from './computeRefusal.js';

function stageOf(text: string) {
  const lines = `#version 450\n${text}`.split('\n').map((line, index) => ({
    text: line,
    file: 'blocks.glsl',
    line: index + 1,
  }));
  return parseTemplateStage('compute', preprocess(lines));
}

const defaultLayoutOf = (text: string) =>
  stageOf(text).declarations.find((part): part is DefaultLayoutNode => part.kind === 'default layout')!;

function layoutOf(text: string, defaults = {}, fallback: 'std140' | 'std430' = 'std430') {
  const stage = stageOf(text);
  const block = stage.declarations.find(
    (part): part is InterfaceBlockNode => part.kind === 'interface block'
  )!;
  return blockLayoutOf(block, defaults, fallback, structsOf(stage));
}

const offsetsOf = (layout: ReturnType<typeof layoutOf>) => layout.members.map(({ offset }) => offset);

describe('defaultsAfter', () => {
  it('keeps the defaults for a default layout that names no block storage', () => {
    const declaration = defaultLayoutOf('layout(local_size_x = 1) in;');
    expect(defaultsAfter(declaration, NO_DEFAULTS)).toBe(NO_DEFAULTS);
  });

  it('sets the packing and the matrix order of the storage the default names', () => {
    const declaration = defaultLayoutOf('layout(std140, row_major) uniform;');
    expect(defaultsAfter(declaration, NO_DEFAULTS)).toEqual({
      uniform: { packing: 'std140', order: 'row_major' },
      buffer: {},
    });
  });

  it('leaves the other storage alone', () => {
    const before = { uniform: { order: 'row_major' as const }, buffer: { packing: 'std140' as const } };
    const declaration = defaultLayoutOf('layout(column_major) uniform;');
    expect(defaultsAfter(declaration, before)).toEqual({
      uniform: { order: 'column_major' },
      buffer: { packing: 'std140' },
    });
  });

  it('takes the last packing of a repeated one', () => {
    const declaration = defaultLayoutOf('layout(std140, std430) buffer;');
    expect(defaultsAfter(declaration, NO_DEFAULTS).buffer.packing).toBe('std430');
  });
});

describe('blockLayoutOf', () => {
  it('places members by the fallback packing when nothing else names one', () => {
    expect(offsetsOf(layoutOf(`layout(binding = 0) buffer B { float a; vec3 b; } x;`))).toEqual([0, 16]);
  });

  it('packs a vec3 and a float that follows it into one 16-byte slot', () => {
    expect(offsetsOf(layoutOf(`layout(std430) buffer B { vec3 a; float b; } x;`))).toEqual([0, 12]);
  });

  it('takes the packing the block names over the default', () => {
    const layout = layoutOf(`layout(std140) buffer B { float a[2]; } x;`, { packing: 'std430' });
    expect(layout.size).toBe(32);
  });

  it('takes std430 for a push constant block whatever the default says', () => {
    const layout = layoutOf(`layout(push_constant) uniform P { float a[2]; } p;`, { packing: 'std140' });
    expect(layout.size).toBe(8);
  });

  it('takes the member offset a layout gives', () => {
    expect(offsetsOf(layoutOf(`layout(std430) buffer B { layout(offset = 32) float a; } x;`))).toEqual([32]);
  });

  it('refuses an offset on the block', () => {
    expect(() => layoutOf(`layout(offset = 0) buffer B { float a; } x;`)).toThrow(
      "'offset' : only applies to block members, not blocks"
    );
  });

  it('refuses an align that is not a power of 2', () => {
    expect(() => layoutOf(`layout(std430) buffer B { layout(align = 12) float a; } x;`)).toThrow(
      "'align' : must be a power of 2"
    );
  });

  it('refuses an align of 0', () => {
    expect(() => layoutOf(`layout(std430, align = 0) buffer B { float a; } x;`)).toThrow(
      "'align' : must be a power of 2"
    );
  });

  it('refuses an offset below the alignment the previous member leaves', () => {
    const text = `layout(std430) buffer B { float a; layout(offset = 2) float b; } x;`;
    expect(() => layoutOf(text)).toThrow("must be a multiple of the member's alignment");
  });

  it('refuses an array of blocks as unsupported', () => {
    const text = `layout(std430) buffer B { float a; } x[2];`;
    expect(() => layoutOf(text)).toThrow(ComputeRefusal);
    expect(() => layoutOf(text)).toThrow('expected one block B, found an array of blocks');
  });

  it('refuses a member layout that is none of offset, align or a matrix order', () => {
    expect(() => layoutOf(`layout(std430) buffer B { layout(location = 1) float a; } x;`)).toThrow(
      'expected no layout but offset, align, row_major or column_major on block member a, found location'
    );
  });

  it('lays out a row-major matrix member as the member asks, over a column-major default', () => {
    const column = layoutOf(`layout(std430) buffer B { mat2x3 m; } x;`);
    const row = layoutOf(`layout(std430) buffer B { layout(row_major) mat2x3 m; } x;`);
    expect(row.size).not.toBe(column.size);
  });
});
