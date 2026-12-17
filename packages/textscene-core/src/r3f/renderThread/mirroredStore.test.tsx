import { describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { createExternalStore, type ExternalStore } from '@textscene/utils/externalStore';
import { useMirroredStore, useSentStore, type Listen } from './mirroredStore';

function Mirror({
  listen,
  onStore,
}: {
  listen: Listen<number>;
  onStore: (store: ExternalStore<number>) => void;
}) {
  onStore(useMirroredStore(() => 1, listen));
  return null;
}

function Sender({ store, send }: { store: ExternalStore<number>; send: (value: number) => void }) {
  useSentStore(store, send);
  return null;
}

describe('useMirroredStore', () => {
  it('holds the initial value until the worker sends one', () => {
    let mirrored: ExternalStore<number> | null = null;
    let sent: ((value: number) => void) | null = null;
    const listen: Listen<number> = (listener) => {
      sent = listener;
      return () => {};
    };
    render(<Mirror listen={listen} onStore={(store) => (mirrored = store)} />);
    expect(mirrored!.get()).toBe(1);

    act(() => sent!(7));

    expect(mirrored!.get()).toBe(7);
  });

  it('stops listening when it unmounts', () => {
    const stop = vi.fn();
    const { unmount } = render(<Mirror listen={() => stop} onStore={() => {}} />);

    unmount();

    expect(stop).toHaveBeenCalledOnce();
  });
});

describe('useSentStore', () => {
  it('sends the value it mounts with, then each change', () => {
    const store = createExternalStore(3);
    const send = vi.fn();
    render(<Sender store={store} send={send} />);

    act(() => store.set(4));

    expect(send.mock.calls).toEqual([[3], [4]]);
  });

  it('sends nothing after it unmounts', () => {
    const store = createExternalStore(3);
    const send = vi.fn();
    const { unmount } = render(<Sender store={store} send={send} />);
    unmount();

    store.set(4);

    expect(send).toHaveBeenCalledTimes(1);
  });
});
