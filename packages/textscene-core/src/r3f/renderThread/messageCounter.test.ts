import { describe, expect, it, vi } from 'vitest';
import { pageMessageCounter, workerMessageCounter } from './messageCounter';

function pageCounts() {
  const status = { commandSent: vi.fn(), viewChangeSent: vi.fn() };
  return { status, counter: pageMessageCounter(status) };
}

describe('pageMessageCounter', () => {
  it('counts a scene command as a change to the scene', () => {
    const { status, counter } = pageCounts();
    counter.sent('command');
    expect([status.commandSent.mock.calls.length, status.viewChangeSent.mock.calls.length]).toEqual([1, 0]);
  });

  it('counts a new scene as a change to the scene, so a report from before it never settles it', () => {
    const { status, counter } = pageCounts();
    counter.sent('scene');
    expect([status.commandSent.mock.calls.length, status.viewChangeSent.mock.calls.length]).toEqual([1, 0]);
  });

  it('counts a camera read as a move of the view, as a fit on settle reads before it focuses', () => {
    const { status, counter } = pageCounts();
    counter.sent('cameraGet');
    expect([status.commandSent.mock.calls.length, status.viewChangeSent.mock.calls.length]).toEqual([0, 1]);
  });

  it('counts nothing for a message that changes no drawing, such as a page frame', () => {
    const { status, counter } = pageCounts();
    counter.sent('pageFrame');
    expect([status.commandSent, status.viewChangeSent].every((count) => count.mock.calls.length === 0)).toBe(
      true
    );
  });

  it('refuses a message the table does not name, so no new message crosses uncounted', () => {
    expect(() => pageCounts().counter.sent('newMessage')).toThrow(
      'expected a message PAGE_MESSAGE_EFFECTS names, got "newMessage"'
    );
  });
});

describe('workerMessageCounter', () => {
  it('counts each change the page counted, a scene change or a move of the view', () => {
    const countChange = vi.fn();
    const counter = workerMessageCounter(countChange);
    counter.handled('options');
    counter.handled('resize');
    expect(countChange).toHaveBeenCalledTimes(2);
  });

  it('counts no message that changes no drawing, and none the page does not send', () => {
    const countChange = vi.fn();
    const counter = workerMessageCounter(countChange);
    counter.handled('input');
    counter.handled('decodeImage');
    expect(countChange).not.toHaveBeenCalled();
  });
});
