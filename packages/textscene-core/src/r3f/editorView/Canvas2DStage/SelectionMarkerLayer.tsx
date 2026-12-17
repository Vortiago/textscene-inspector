import type { ExternalStore } from '@textscene/utils/externalStore';
import { useExternalStoreValue } from '@textscene/utils/useExternalStore';
import type { Vector2 } from '../../../godot/math/vector.js';
import { radToDeg } from '../../../godot/math/math.js';
import {
  CANVAS_ITEM_EDITOR_LOCKED_SELECTION_COLOR,
  CANVAS_ITEM_EDITOR_SELECTION_COLOR,
  CANVAS_ITEM_EDITOR_SELECTION_WIDTH,
  EDITOR_POSITION_ICON_SIZE,
} from '../../../godot/editors/canvasItemEditorPlugin.js';
import { scaledIconSize } from '../../controls/native/scaledSvgIcon.js';
import type { StageView } from '../../world2D/stageView.js';
import type { SelectionMarker2D } from './selectionMarker2D.js';
import styles from './Canvas2DStage.module.css';

// The page draws in CSS pixels, which already carry the display's scale, so the editor scale is 1.
const EDITOR_SCALE = 1;
const POSITION_ICON_SIDE = scaledIconSize(EDITOR_POSITION_ICON_SIZE, EDITOR_SCALE);

function cssColor({ r, g, b, a }: { r: number; g: number; b: number; a: number }): string {
  return `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${a})`;
}

const SELECTION_STROKE = cssColor(CANVAS_ITEM_EDITOR_SELECTION_COLOR);
const LOCKED_STROKE = cssColor(CANVAS_ITEM_EDITOR_LOCKED_SELECTION_COLOR);

interface SelectionMarkerLayerProps {
  marker: ExternalStore<SelectionMarker2D | null>;
  view: StageView;
}

/** The selected item's frame or position icon, drawn in stage pixels so its width keeps at every zoom. */
export function SelectionMarkerLayer({ marker, view }: SelectionMarkerLayerProps) {
  const shown = useExternalStoreValue(marker);
  if (!shown) return null;
  return (
    <svg className={styles.selectionLayer} data-testid="canvas-2d-selection" aria-hidden>
      {shown.kind === 'box' ? (
        <SelectionBox
          corners={shown.corners.map((corner) => onStage(view, corner))}
          isLocked={shown.isLocked}
        />
      ) : (
        <PositionIcon at={onStage(view, shown.origin)} angle={shown.angle} />
      )}
    </svg>
  );
}

function onStage({ pan, zoom }: StageView, point: Vector2): Vector2 {
  return { x: pan.x + point.x * zoom, y: pan.y + point.y * zoom };
}

/** Four separate butt-ended lines, not a joined outline (canvas_item_editor_plugin.cpp:3806-3808). */
function SelectionBox({ corners, isLocked }: { corners: readonly Vector2[]; isLocked: boolean }) {
  return (
    <g
      stroke={isLocked ? LOCKED_STROKE : SELECTION_STROKE}
      strokeWidth={CANVAS_ITEM_EDITOR_SELECTION_WIDTH}
      strokeLinecap="butt"
      data-kind="box"
    >
      {corners.map((from, i) => {
        const to = corners[(i + 1) % corners.length]!;
        return <line key={i} x1={from.x} y1={from.y} x2={to.x} y2={to.y} />;
      })}
    </g>
  );
}

function PositionIcon({ at, angle }: { at: Vector2; angle: number }) {
  const half = POSITION_ICON_SIDE / 2;
  return (
    <g
      transform={`translate(${at.x} ${at.y}) rotate(${radToDeg(angle)}) translate(${-half} ${-half})`}
      data-kind="position"
    >
      <path
        fill="#fff"
        fillOpacity=".706"
        d="M6 0v4.42A4 4 0 0 0 4.42 6H0v4h4.42A4 4 0 0 0 6 11.58V16h4v-4.42A4 4 0 0 0 11.58 10H16V6h-4.42A4 4 0 0 0 10 4.42V0Z"
      />
      <path
        fill="#ff5f5f"
        d="M7 1v3a4 4 0 0 1 2 0V1Zm1 4a3 3 0 0 0 0 6 3 3 0 0 0 0-6ZM1 7v2h3a4 4 0 0 1 0-2H1Zm11 0a4 4 0 0 1 0 2h3V7Zm-5 8h2v-3a4 4 0 0 1-2 0Z"
      />
    </g>
  );
}
