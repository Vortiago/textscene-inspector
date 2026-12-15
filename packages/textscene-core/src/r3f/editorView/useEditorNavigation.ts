/**
 * The pointer, wheel and view-key inputs of a Godot-editor viewport gesture, routed onto an
 * `EditorControlsHandle`. The handlers share one effect, so the cleanup detaches exactly the
 * listeners it attached. The gestures themselves live in `editorMouseNavigation.ts`,
 * `editorTouchGesture.ts` and `editorKeyBindings.ts`. Freelook's keys are in `useFreelook.ts`.
 */

import type { RootState } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { isViewKeyEvent } from './viewFocus.js';
import type { EditorControlsHandle } from './EditorControlsHandle.js';
import { resolveNavMode } from './godotEditorCursor.js';
import { isGesturePointer, type TouchPoint } from './pointerGesture.js';
import { applyEditorDragMove, applyEditorWheel, type DragState } from './editorMouseNavigation.js';
import {
  applyEditorTouchMove,
  beginEditorTouch,
  endEditorTouch,
  type TouchGesture,
} from './editorTouchGesture.js';
import { applyEditorViewKey, consumeEditorViewKey } from './editorKeyBindings.js';

export function useEditorNavigation(
  element: HTMLElement,
  handle: EditorControlsHandle,
  invalidate: RootState['invalidate'],
  get: RootState['get']
): void {
  const dragRef = useRef<DragState | null>(null);
  // Every touch pointer currently down, in the order it landed: a pinch needs
  // two at once, which a single drag slot cannot hold.
  const touchPointsRef = useRef<Map<number, TouchPoint>>(new Map());
  const touchGestureRef = useRef<TouchGesture | null>(null);

  useEffect(() => {
    const window = element.ownerDocument.defaultView!;
    // Captured once, so the cleanup clears the Map the handlers filled, not
    // whatever `.current` holds by then.
    const touchPoints = touchPointsRef.current;

    // Godot ignores every navigation input while it previews a Camera3D
    // (`node_3d_editor_plugin.cpp:1826-1829`), so neither camera moves. A gesture
    // under way when a preview starts stops moving the camera with it.
    const isPreviewing = (): boolean => handle.isPreviewing(get().camera);

    /**
     * The invariant every touch path keeps: no fingers, no gesture origin. A stale
     * origin would make the next single-finger drag pan from where a pinch ended.
     */
    function resetTouch(): void {
      touchPoints.clear();
      touchGestureRef.current = null;
    }

    function endDrag(): void {
      const drag = dragRef.current;
      if (!drag) return;
      dragRef.current = null;
      handle.freelook.setHeld(false);
      if (element.hasPointerCapture?.(drag.pointerId)) {
        element.releasePointerCapture(drag.pointerId);
      }
    }

    function endPointer(event: PointerEvent): void {
      if (isGesturePointer(event.pointerType)) {
        endEditorTouch(event, touchPoints, touchGestureRef);
        return;
      }
      endDrag();
    }

    function handlePointerDown(event: PointerEvent): void {
      if (isPreviewing()) return;
      if (isGesturePointer(event.pointerType)) {
        beginEditorTouch(event, touchPoints, touchGestureRef);
        return;
      }
      if (dragRef.current) return;
      const mode = resolveNavMode(event.button, event, handle.projection);
      if (!mode) return;
      // Middle-click otherwise opens the platform's auto-scroll widget, which
      // eats every subsequent motion event.
      event.preventDefault();
      dragRef.current = {
        pointerId: event.pointerId,
        button: event.button,
        x: event.clientX,
        y: event.clientY,
      };
      handle.freelook.setHeld(mode === 'freelook');
      element.setPointerCapture?.(event.pointerId);
    }

    /** @perFrame */
    function handlePointerMove(event: PointerEvent): void {
      if (isPreviewing()) return;
      if (isGesturePointer(event.pointerType)) {
        if (applyEditorTouchMove(event, touchPoints, touchGestureRef, handle)) invalidate();
        return;
      }
      const drag = dragRef.current;
      if (!drag) return;
      if (applyEditorDragMove(event, drag, handle)) invalidate();
    }

    function handleWheel(event: WheelEvent): void {
      event.preventDefault();
      if (isPreviewing()) return;
      if (applyEditorWheel(event, handle, get)) invalidate();
    }

    function handleContextMenu(event: MouseEvent): void {
      event.preventDefault();
    }

    function handleKeyDown(event: KeyboardEvent): void {
      if (!isViewKeyEvent(event, element)) return;
      if (isPreviewing()) {
        consumeEditorViewKey(event);
        return;
      }
      if (applyEditorViewKey(event, handle)) invalidate();
    }

    // A window blur lifts fingers with no pointerup.
    function handleBlur(): void {
      resetTouch();
    }

    element.addEventListener('pointerdown', handlePointerDown);
    element.addEventListener('pointermove', handlePointerMove);
    element.addEventListener('pointerup', endPointer);
    element.addEventListener('pointercancel', endPointer);
    element.addEventListener('lostpointercapture', endPointer);
    element.addEventListener('contextmenu', handleContextMenu);
    // Not passive: a zoom must not also scroll the page behind the canvas.
    element.addEventListener('wheel', handleWheel, { passive: false });
    element.addEventListener('keydown', handleKeyDown);
    window.addEventListener('blur', handleBlur);

    return () => {
      element.removeEventListener('pointerdown', handlePointerDown);
      element.removeEventListener('pointermove', handlePointerMove);
      element.removeEventListener('pointerup', endPointer);
      element.removeEventListener('pointercancel', endPointer);
      element.removeEventListener('lostpointercapture', endPointer);
      element.removeEventListener('contextmenu', handleContextMenu);
      element.removeEventListener('wheel', handleWheel);
      element.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('blur', handleBlur);
      endDrag();
      resetTouch();
    };
  }, [element, handle, invalidate, get]);
}
