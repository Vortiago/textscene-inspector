/**
 * `<Tree>`: the native (WebGL canvas) painter, the `panel` box plus one blank header cell per column
 * when `column_titles_visible` (`NOTIFICATION_DRAW`, `tree.cpp:5091-5199`). `TreeItem` rows and
 * column titles are script-only (`parser.ts`), so an empty panel is the whole scene, as in Godot.
 * Tint goes into `<StyleBoxQuad>` as for `Panel`. The walker owns visibility, children and transform.
 */

import { CanvasItemGroup } from '../../../../r3f/components/CanvasItemGroup';
import type { NativeControlComponentProps } from '../../../../r3f/controls/ControlComponentRegistry';
import { painterView } from '../../../../r3f/controls/native/solveTree';
import { ClippedContents } from '../../../../r3f/controls/native/controlClipping';
import { requiredThemeItem } from '../../../../r3f/controls/native/themeItems';
import { StyleBoxQuad } from '../../../../r3f/controls/native/StyleBoxQuad';
import {
  treeTitleButtonHeightPx,
  treeContentRect,
  treeColumnWidthPx,
  treeTitleButtonX,
} from './nativeSolver';
import type { TreeProperties } from './types';

const TREE_COLUMNS_DEFAULT = 1;

export function Tree({ solveNode, tint, rect, renderOrder, children }: NativeControlComponentProps) {
  const props = painterView<TreeProperties>(solveNode);
  const panelBox = requiredThemeItem(solveNode.styleBoxes, 'panel');
  const titleButtonBox = requiredThemeItem(solveNode.styleBoxes, 'title_button_normal');

  const columns = Math.max(1, props.columns ?? TREE_COLUMNS_DEFAULT);
  const titleHeightPx = treeTitleButtonHeightPx(props.columnTitlesVisible, titleButtonBox);
  const contentRect = treeContentRect({ x: rect.w, y: rect.h }, panelBox);
  const columnWidthPx = treeColumnWidthPx(contentRect.w, columns, props.columnTitlesVisible, titleButtonBox);

  return (
    <ClippedContents size={rect} isClipping={props.clipContents !== false}>
      <StyleBoxQuad styleBox={panelBox} color={tint.own} rect={rect} renderOrder={renderOrder} />
      {props.columnTitlesVisible &&
        Array.from({ length: columns }, (_, i) => (
          <CanvasItemGroup
            key={i}
            position={[
              treeTitleButtonX(i, contentRect.x, columnWidthPx, rect.w, solveNode.rtl),
              -panelBox.contentMargin.top,
              0,
            ]}
          >
            <StyleBoxQuad
              styleBox={titleButtonBox}
              color={tint.own}
              rect={{ x: 0, y: 0, w: columnWidthPx, h: titleHeightPx }}
              renderOrder={renderOrder}
            />
          </CanvasItemGroup>
        ))}
      {children}
    </ClippedContents>
  );
}
