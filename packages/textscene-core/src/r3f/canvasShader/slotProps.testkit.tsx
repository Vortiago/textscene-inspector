import { useEffect, useRef, type ComponentProps } from 'react';
import { afterEach, vi } from 'vitest';
import { settleLoads } from '../testing/settleLoads';
import { useTemplateLighting } from '../components/LitCanvasItemPixels';
import type { ItemTemplateLighting } from '../lighting2d/useLitItem';
import type { CanvasShaderSlot } from './CanvasShaderSlot';

export type SlotProps = ComponentProps<typeof CanvasShaderSlot>;

/** What a slot is asked to draw, and the lights its item takes (null outside a lit item). */
export type RecordedSlot = SlotProps & { readonly lighting: ItemTemplateLighting | null };

/** In mount order, each slot holding the props of its last render. */
const mounted = new Map<object, RecordedSlot>();

/** Counts finished tests, so a slot of a finished test that renders late records nothing. */
let testsFinished = 0;

afterEach(() => {
  testsFinished += 1;
  mounted.clear();
});

/** The slot module with a `CanvasShaderSlot` that records its props and draws as the real one does. */
export async function recordingSlotModule(): Promise<typeof import('./CanvasShaderSlot')> {
  const actual = await vi.importActual<typeof import('./CanvasShaderSlot')>('./CanvasShaderSlot');
  function RecordingSlot(props: SlotProps) {
    const identity = useRef({});
    const mountedInTest = useRef(testsFinished);
    const lighting = useTemplateLighting();
    if (mountedInTest.current === testsFinished) mounted.set(identity.current, { ...props, lighting });
    useEffect(() => () => void mounted.delete(identity.current), []);
    return <actual.CanvasShaderSlot {...props} />;
  }
  return { ...actual, CanvasShaderSlot: RecordingSlot };
}

/** The props of every mounted slot, in mount order. */
export const mountedSlots = (): RecordedSlot[] => [...mounted.values()];

/** The props of the one mounted slot. Throws for none or several. */
export function onlySlot(): RecordedSlot {
  const slots = mountedSlots();
  if (slots.length !== 1) throw new Error(`expected one mounted slot, got ${slots.length}`);
  return slots[0]!;
}

/** Lets the slots mounted so far load their translator and draw. */
export async function settleSlots(): Promise<void> {
  await import('./canvasShaderDraw');
  await settleLoads();
}
