import { useMemo } from 'react';
import { CanvasItemGroup } from '../../components/CanvasItemGroup';
import { buttonDrawnLabel, trimButtonLabel, type ButtonLabelBox } from './buttonBase';
import { OutlinedTextRun, type OutlinedTextRunProps } from './text/OutlinedTextRun';
import { soloLineLayout } from './text/textLayout';
import { lineTopsPx } from './text/lineExtent';

interface ButtonLabelProps extends Pick<
  OutlinedTextRunProps,
  'layout' | 'fontSizePx' | 'tint' | 'outline' | 'clippingPlanes' | 'renderOrder'
> {
  box: ButtonLabelBox;
  /** `TextServer::OverrunBehavior`; absent means no trimming. */
  overrunBehavior: number | undefined;
  /** The label wraps ({@link isButtonAutowrapped}), so no row is trimmed. */
  isWrapped: boolean;
}

/** @canonical A Button-family label drawn in its paragraph box, each line shifted and cut */
export function ButtonLabel({ layout, box, overrunBehavior, isWrapped, ...runProps }: ButtonLabelProps) {
  const { fontSizePx } = runProps;
  const drawnLines = useMemo(() => {
    const trimmed = trimButtonLabel(layout, overrunBehavior, box.widthPx, {
      fontSizePx,
      isWrapped,
    });
    const topsPx = lineTopsPx(trimmed);
    return buttonDrawnLabel(trimmed.lines, box.widthPx, box.alignment).map(({ line, offsetXPx }, i) => ({
      lineLayout: soloLineLayout(line, trimmed),
      offsetXPx,
      topPx: topsPx[i]!,
    }));
  }, [layout, overrunBehavior, fontSizePx, isWrapped, box.widthPx, box.alignment]);
  return (
    <>
      {drawnLines.map(({ lineLayout, offsetXPx, topPx }, i) => {
        const x = box.leftPx + offsetXPx;
        const y = box.topPx + topPx;
        // An expanded icon of 0 x 0 divides 0 by 0, and no glyph shows at a NaN place (button.cpp:355).
        if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
        return (
          <CanvasItemGroup key={i} position={[x, -y, 0]}>
            <OutlinedTextRun layout={lineLayout} {...runProps} />
          </CanvasItemGroup>
        );
      })}
    </>
  );
}
