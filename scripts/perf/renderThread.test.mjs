// @vitest-environment happy-dom
/* global HTMLCanvasElement */
import { expect, it, onTestFinished } from 'vitest';
import { drawOnPageThread, renderThreadOption, renderThreadParams } from './renderThread.mjs';

it('takes the page thread, or no thread for the render worker', () => {
  expect(renderThreadOption('page')).toBe('page');
  expect(renderThreadOption(undefined)).toBeUndefined();
});

it('names the page thread, and holds no key for the render worker', () => {
  expect(renderThreadParams('page')).toEqual({ renderThread: 'page' });
  expect(Object.keys(renderThreadParams(undefined))).toEqual([]);
});

it.each(['worker', ''])('refuses the thread "%s"', (thread) => {
  expect(() => renderThreadOption(thread)).toThrow(`expected --render-thread page, got "${thread}"`);
});

it('leaves a preview no canvas transfer, which each host reads before it starts a render worker', () => {
  const { prototype } = HTMLCanvasElement;
  const transfer = Object.getOwnPropertyDescriptor(prototype, 'transferControlToOffscreen');
  onTestFinished(() => transfer && Object.defineProperty(prototype, 'transferControlToOffscreen', transfer));
  prototype.transferControlToOffscreen = () => ({});
  drawOnPageThread();
  expect('transferControlToOffscreen' in prototype).toBe(false);
});
