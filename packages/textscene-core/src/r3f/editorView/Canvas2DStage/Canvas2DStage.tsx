import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { useEditorCamera2D } from '../editorCamera/useEditorCamera2D.js';
import {
  activeTouchPoints,
  clampWheelNotches,
  isGesturePointer,
  pinchSpanRatio,
  resolveTouchMode,
  touchCentroid,
  touchSpan,
  wheelNotches,
  type TouchPoint,
} from '../pointerGesture.js';
import { useViewFocus } from '../viewFocus.js';
import { useFocusSelectionKeys, type World2DReads } from './FocusSelection2D.js';
import { SelectionMarkerLayer } from './SelectionMarkerLayer.js';
import type { SelectionMarker2D } from './selectionMarker2D.js';
import { UNFITTED_VIEW, type StageView } from '../../world2D/stageView.js';
import { createExternalStore } from '@textscene/utils/externalStore';
import { useExternalStoreValue } from '@textscene/utils/useExternalStore';
import type { ExternalStore } from '@textscene/utils/externalStore';
import styles from './Canvas2DStage.module.css';
import { EDITOR_ZOOM_WIDGET_MIN_ZOOM } from '../../../godot/editors/editorZoomWidget.js';
import { CANVAS_ITEM_EDITOR_CLICK_TRAVEL_PX } from '../../../godot/editors/canvasItemEditorPlugin.js';
import { isClickTravel } from '../../../godot/editors/clickTravel.js';

const ZOOM_MAX = 128;

const clampZoom = (z: number) => Math.max(EDITOR_ZOOM_WIDGET_MIN_ZOOM, Math.min(ZOOM_MAX, z));

/** editor_zoom_widget.cpp:46-51: whole percents from 1000 %, else tenths, else hundredths below 10 %. */
function zoomPercentText(zoom: number): string {
  const step = zoom >= 10 ? 1 : zoom >= 0.1 ? 0.1 : 0.01;
  return `${Number((Math.round((zoom * 100) / step) * step).toFixed(2))}%`;
}

/** CSS-scale step for one wheel notch: this stage's own feel, not Godot's. */
const ZOOM_PER_NOTCH = 1.1;

/** The −/+ HUD buttons' step. Coarser than a notch: one click, one visible jump. */
const ZOOM_STEP_BUTTON = 1.2;

/**
 * Scales about a point in stage-local pixels, keeping what sits under it pinned:
 * the cursor for the wheel, the fingers' midpoint for a pinch, the stage centre
 * for the HUD buttons.
 */
function zoomViewAround(view: StageView, px: number, py: number, factor: number): StageView {
  const zoom = clampZoom(view.zoom * factor);
  const cx = (px - view.pan.x) / view.zoom;
  const cy = (py - view.pan.y) / view.zoom;
  return { pan: { x: px - cx * zoom, y: py - cy * zoom }, zoom };
}

interface Canvas2DStageProps {
  /** `display/window/size/viewport_*`, or Godot's 1152x648 for a scene with no project around it. */
  viewportSize: { width: number; height: number };
  /**
   * The path the host opened the scene under. A new one is a scene opening, which starts
   * load time again. An edit or a failed parse of the open scene keeps it.
   */
  scenePath: string;
  reads: World2DReads;
  /** The world under the chrome, drawn through `view`. */
  world: (view: ExternalStore<StageView>) => ReactNode;
  /** The view a world on another thread last drew, which the chrome shows so the two move together. */
  shownView?: ExternalStore<StageView>;
  /** The selected item's frame or position icon, in canvas pixels. */
  selectionMarker: ExternalStore<SelectionMarker2D | null>;
}

/** The zoom asked for, at once: the readout is not drawn with the world, so it need not wait for it. */
function ZoomReadout({ view }: { view: ExternalStore<StageView> }) {
  return <span className={styles.zoomVal}>{zoomPercentText(useExternalStoreValue(view).zoom)}</span>;
}

export function Canvas2DStage({
  viewportSize,
  scenePath,
  reads,
  world,
  shownView,
  selectionMarker,
}: Canvas2DStageProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  // State beside the ref, so the keys bind once the element exists.
  const [stageElement, setStageElement] = useState<HTMLDivElement | null>(null);
  const holdStage = useCallback((element: HTMLDivElement | null) => {
    stageRef.current = element;
    setStageElement(element);
  }, []);
  useViewFocus(stageElement);
  useFocusSelectionKeys(stageElement);
  // A root Control resolves its anchors to this rect.
  const { width: canvasWidth, height: canvasHeight } = viewportSize;

  // Outside React state, which goes stale after a wheel burst's first event. The memoised world follows it.
  const [viewStore] = useState(() => createExternalStore(UNFITTED_VIEW));
  const { pan, zoom } = useExternalStoreValue(shownView ?? viewStore);

  const applyView = useCallback(
    (next: StageView) => {
      const current = viewStore.get();
      // The store compares by identity, so an equal new view would still re-render the stage chrome.
      if (next.zoom === current.zoom && next.pan.x === current.pan.x && next.pan.y === current.pan.y) {
        return;
      }
      viewStore.set(next);
    },
    [viewStore]
  );

  const fit = useCallback(() => {
    const el = stageRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    const margin = 56;
    const zoom = clampZoom(Math.min((r.width - margin) / canvasWidth, (r.height - margin) / canvasHeight));
    applyView({
      zoom,
      pan: {
        x: (r.width - canvasWidth * zoom) / 2,
        y: (r.height - canvasHeight * zoom) / 2,
      },
    });
  }, [applyView, canvasWidth, canvasHeight]);

  // Load time runs from a scene opening (mount, or a new `scenePath`) to the user's first
  // pan, zoom or Camera2D framing. Within it, each new viewport size refits, since
  // `project.godot` resolves after the scene does. After it, the view is the user's until
  // the next scene opens. Written by `moveView`, cleared by a scene opening.
  const userMovedViewRef = useRef(false);

  /** A view change the user asked for. It ends load time. */
  const moveView = useCallback(
    (next: StageView) => {
      userMovedViewRef.current = true;
      applyView(next);
    },
    [applyView]
  );

  // A host that opens at another pose writes it through the camera node, which ends load time.
  useEffect(() => {
    userMovedViewRef.current = false;
  }, [scenePath]);
  useEffect(() => {
    if (!userMovedViewRef.current) fit();
  }, [fit, scenePath]);

  // Refs, so a later project size or scene keeps the camera node's backing.
  const latestFit = useRef(fit);
  const openScenePath = useRef(scenePath);
  useLayoutEffect(() => {
    latestFit.current = fit;
    openScenePath.current = scenePath;
  }, [fit, scenePath]);
  // Declared after the fit on open, so a write made before the mount lands on the fitted view.
  useEditorCamera2D(
    useMemo(
      () => ({
        size: () => stageRef.current?.getBoundingClientRect() ?? { width: 0, height: 0 },
        view: viewStore.get,
        moveView,
        restoreView: applyView,
        clampZoom,
        rectOf: reads.rectOf,
        cameraViewOf: reads.cameraViewOf,
        reset: () => latestFit.current(),
        scenePath: () => openScenePath.current,
        subscribe: viewStore.subscribe,
      }),
      [moveView, applyView, reads, viewStore]
    )
  );

  // Wheel-to-zoom, anchored to the cursor. Added as a non-passive native
  // listener so preventDefault actually suppresses page scroll.
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      // Per notch, not per event (ADR-0029): a trackpad streams fractions of a
      // notch and Firefox reports lines. Per event, a trackpad zooms about ten
      // times faster than a wheel.
      const notches = clampWheelNotches(wheelNotches(e));
      if (notches === 0) return;
      const r = el.getBoundingClientRect();
      moveView(
        zoomViewAround(viewStore.get(), e.clientX - r.left, e.clientY - r.top, ZOOM_PER_NOTCH ** -notches)
      );
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [moveView, viewStore]);

  // Drag-to-pan through pointer capture, not window listeners: the stage keeps a drag that leaves its edge.
  const pan2dDrag = useRef({ startX: 0, startY: 0, ox: 0, oy: 0, active: false });

  // Touch takes its own path: one finger pans, and two pan and pinch together.
  // Touch pointers are captured to the target implicitly.
  const touchPoints = useRef<Map<number, TouchPoint>>(new Map());
  // The zoom is measured from `startSpan`/`startZoom`, not multiplied move to
  // move. One pointermove per pointer makes the span swing mid-slide, and once
  // `clampZoom` clips a swing it never unwinds, so a two-finger pan would rescale.
  const touchOrigin = useRef<{
    centroid: TouchPoint;
    span: number;
    startSpan: number;
    startZoom: number;
  } | null>(null);
  // Read once per gesture: the stage cannot move under the fingers, and a read
  // per move forces a synchronous layout after the last move's inline styles.
  const touchRect = useRef<DOMRect | null>(null);
  // A lone finger or pen press that may end as a tap, which selects as a click does.
  const tapPress = useRef<{ pointerId: number; clientX: number; clientY: number } | null>(null);

  // A window blur lifts fingers with no pointerup, and the next single-finger
  // drag would read as a pinch. The cleanup is the unmount reset too.
  useEffect(() => {
    /** No fingers, no gesture origin and no stale rect, on every touch path. */
    function resetTouch() {
      touchPoints.current.clear();
      touchOrigin.current = null;
      touchRect.current = null;
      tapPress.current = null;
    }
    const page = stageElement?.ownerDocument.defaultView;
    page?.addEventListener('blur', resetTouch);
    return () => {
      page?.removeEventListener('blur', resetTouch);
      resetTouch();
    };
  }, [stageElement]);

  const onStagePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (isGesturePointer(e.pointerType)) {
      touchPoints.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const isLone = touchPoints.current.size === 1 && e.isPrimary;
      tapPress.current = isLone ? { pointerId: e.pointerId, clientX: e.clientX, clientY: e.clientY } : null;
      // A new finger moves the midpoint in a jump. The next move re-seeds the origin.
      touchOrigin.current = null;
      touchRect.current = e.currentTarget.getBoundingClientRect();
      return;
    }
    if (e.button !== 0) return;
    // A press on the stage would start a text selection, and over one a native drag that cancels the pan.
    e.preventDefault();
    // The rendered `pan` is one commit behind a wheel or pinch earlier in this frame.
    const origin = viewStore.get().pan;
    pan2dDrag.current = {
      startX: e.clientX,
      startY: e.clientY,
      ox: origin.x,
      oy: origin.y,
      active: true,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* unsupported (test env) */
    }
  };

  const onStageTouchMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const points = touchPoints.current;
    if (!points.has(e.pointerId)) return;
    points.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const active = activeTouchPoints(points);
    // One and two fingers both pan, since 2D has no orbit. The shared resolver
    // decides what counts as a gesture.
    if (resolveTouchMode(active.length) === null) {
      touchOrigin.current = null;
      return;
    }

    const centroid = touchCentroid(active);
    const span = touchSpan(active);
    const origin = touchOrigin.current;
    const view = viewStore.get();
    // The first move of a gesture only establishes what it started from.
    if (!origin) {
      touchOrigin.current = { centroid, span, startSpan: span, startZoom: view.zoom };
      return;
    }
    touchOrigin.current = { centroid, span, startSpan: origin.startSpan, startZoom: origin.startZoom };

    const dx = centroid.x - origin.centroid.x;
    const dy = centroid.y - origin.centroid.y;
    const panned: StageView = {
      pan: { x: view.pan.x + dx, y: view.pan.y + dy },
      zoom: view.zoom,
    };
    // Not inverted, unlike the 3D viewport: a CSS scale grows as the fingers
    // spread, where an orbit radius shrinks.
    const zoom = clampZoom(origin.startZoom * pinchSpanRatio(origin.startSpan, span));
    if (zoom === view.zoom) {
      moveView(panned);
      return;
    }
    const r = touchRect.current ?? e.currentTarget.getBoundingClientRect();
    moveView(zoomViewAround(panned, centroid.x - r.left, centroid.y - r.top, zoom / view.zoom));
  };

  /** @perFrame */
  const onStagePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (isGesturePointer(e.pointerType)) {
      onStageTouchMove(e);
      return;
    }
    const d = pan2dDrag.current;
    if (!d.active) return;
    moveView({
      pan: { x: d.ox + (e.clientX - d.startX), y: d.oy + (e.clientY - d.startY) },
      zoom: viewStore.get().zoom,
    });
  };

  const endStageDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (isGesturePointer(e.pointerType)) {
      touchPoints.current.delete(e.pointerId);
      // The finger left behind re-seeds, so it pans from where it is.
      touchOrigin.current = null;
      if (touchPoints.current.size === 0) touchRect.current = null;
      const tap = tapPress.current;
      tapPress.current = null;
      const isTap = tap?.pointerId === e.pointerId && e.type === 'pointerup';
      if (isTap && isClickTravel(tap, e, CANVAS_ITEM_EDITOR_CLICK_TRAVEL_PX)) selectAt(e);
      return;
    }
    const drag = pan2dDrag.current;
    if (!drag.active) return;
    drag.active = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* unsupported (test env) */
    }
    const press = { clientX: drag.startX, clientY: drag.startY };
    if (e.type === 'pointerup' && isClickTravel(press, e, CANVAS_ITEM_EDITOR_CLICK_TRAVEL_PX)) selectAt(e);
  };

  /** The click's point in canvas pixels, through the view the user sees. */
  function selectAt(e: ReactPointerEvent<HTMLDivElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    const { pan, zoom } = (shownView ?? viewStore).get();
    const point = { x: (e.clientX - r.left - pan.x) / zoom, y: (e.clientY - r.top - pan.y) / zoom };
    reads.selectAt({ point, zoom, isAdditive: e.shiftKey }).catch((error: unknown) => {
      console.error('[Canvas2DStage] select at a click failed:', error);
    });
  }

  function zoomAroundCentre(factor: number) {
    const el = stageRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    moveView(zoomViewAround(viewStore.get(), r.width / 2, r.height / 2, factor));
  }

  return (
    <div
      ref={holdStage}
      className={styles.canvasStage}
      onPointerDown={onStagePointerDown}
      onPointerMove={onStagePointerMove}
      onPointerUp={endStageDrag}
      onPointerCancel={endStageDrag}
      // A pointer can vanish without a pointerup, when capture is stolen or the
      // browser takes the gesture, and leave a finger the next drag reads as a pinch.
      onLostPointerCapture={endStageDrag}
      aria-label="2D canvas"
      data-testid="canvas-2d-stage"
    >
      <div
        className={styles.canvasFrame}
        data-testid="canvas-2d-frame"
        style={
          {
            width: canvasWidth,
            height: canvasHeight,
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            '--tsi-stage-zoom': zoom,
          } as CSSProperties
        }
      >
        <span className={styles.canvasDim} aria-hidden>
          {canvasWidth} × {canvasHeight}
        </span>
      </div>

      {/* Godot's 2D-editor red X and green Y axes through world (0, 0), the
          viewport rect's top-left at screen (pan.x, pan.y). */}
      <div
        className={`${styles.originAxis} ${styles.originAxisX}`}
        style={{ top: pan.y }}
        data-testid="origin-axis-x"
        aria-hidden
      />
      <div
        className={`${styles.originAxis} ${styles.originAxisY}`}
        style={{ left: pan.x }}
        data-testid="origin-axis-y"
        aria-hidden
      />

      {/* The CanvasItem world and, as a sibling inside this canvas, the native
          Control layer, in Godot's 2D editor order. */}
      {world(viewStore)}

      <SelectionMarkerLayer marker={selectionMarker} view={{ pan, zoom }} />

      {/* The project-viewport rectangle a parity capture clips to, by the testid
          `scripts/visual/previewServer.mjs` uses. Nothing mounts into it. */}
      <div
        className={styles.overlayFrame}
        data-testid="canvas-2d-capture-frame"
        style={{
          width: canvasWidth,
          height: canvasHeight,
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
        }}
        // The frame before the pan and zoom transform. A capture harness reads it
        // to know what zoom 1 means for this scene (`projectViewportSize`).
        data-viewport-size={`${canvasWidth}x${canvasHeight}`}
      />

      <div
        className={styles.zoomHud}
        role="group"
        aria-label="Canvas zoom"
        data-testid="canvas-2d-zoom"
        // The stage's drag captures the pointer, and a captured pointer's click never reaches a button.
        onPointerDown={(event) => event.stopPropagation()}
      >
        <button type="button" onClick={() => zoomAroundCentre(1 / ZOOM_STEP_BUTTON)} aria-label="Zoom out">
          −
        </button>
        <ZoomReadout view={viewStore} />
        <button type="button" onClick={() => zoomAroundCentre(ZOOM_STEP_BUTTON)} aria-label="Zoom in">
          +
        </button>
        <button type="button" className={styles.zoomFit} onClick={fit}>
          Fit
        </button>
      </div>
    </div>
  );
}
