import { afterEach, describe, expect, it } from 'vitest';
import { drawInSharedView, sharedDrawView } from './sharedDrawView';

afterEach(() => drawInSharedView(null));

describe('sharedDrawView', () => {
  it('answers the view the draws share', () => {
    drawInSharedView(3);

    expect(sharedDrawView()).toBe(3);
  });

  it('answers null once the shared view ends', () => {
    drawInSharedView(3);

    drawInSharedView(null);

    expect(sharedDrawView()).toBeNull();
  });

  it('answers view 0 as a view, not as none', () => {
    drawInSharedView(0);

    expect(sharedDrawView()).toBe(0);
  });
});
