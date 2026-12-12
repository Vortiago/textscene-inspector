import { describe, expect, it } from 'vitest';
import { nodeRegistry } from '../../../core/NodeRegistry';
import { nodeComponentRegistry } from '../../../r3f/NodeComponentRegistry';
import { BackBufferCopy } from './Component';
import { parseBackBufferCopy } from './parser';
import { heading } from '../../../parser/testing/parserKit';
import './index';
import './index.r3f';

const HEADING = heading('BackBufferCopy', { name: 'Copy' });

describe('BackBufferCopy registration', () => {
  it('registers its own parse', () => {
    expect(nodeRegistry.getRegistration('BackBufferCopy')!.parser).toBe(parseBackBufferCopy);
  });

  it('registers the component that copies the back buffer', () => {
    expect(nodeComponentRegistry.get('BackBufferCopy')).toBe(BackBufferCopy);
  });

  it('draws no pixels of its own', () => {
    expect(nodeComponentRegistry.renderIntentOf('BackBufferCopy')).toBe('transform-only');
  });
});

describe('parseBackBufferCopy', () => {
  it("takes Godot's rect mode and rect when both are unset", () => {
    const parsed = parseBackBufferCopy(HEADING, {});

    expect(parsed.copy_mode).toBe(1);
    expect(parsed.rect).toEqual({ x: -100, y: -100, w: 200, h: 200 });
  });

  it('reads the copy mode and the rect a scene sets', () => {
    const parsed = parseBackBufferCopy(HEADING, { copy_mode: '2', rect: 'Rect2(10, 20, 30, 40)' });

    expect(parsed.copy_mode).toBe(2);
    expect(parsed.rect).toEqual({ x: 10, y: 20, w: 30, h: 40 });
  });

  it('copies nothing for a mode past the enum', () => {
    expect(parseBackBufferCopy(HEADING, { copy_mode: '7' }).copy_mode).toBe(0);
  });
});
