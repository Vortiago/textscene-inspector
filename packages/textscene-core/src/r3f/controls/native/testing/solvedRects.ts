import { renderHook } from '@testing-library/react';
import { TscnParser } from '../../../../parser/TscnParser';
import { useBuildSolveTree } from '../buildSolveTree';
import { createSolveContext, solveControlTree } from '../controlRectSolver';
import { nativeTheme } from '../nativeTheme';
import { measureText } from '../text/measurer';
import '../../../nodes/index';
import '../../index';

const VIEWPORT = { x: 0, y: 0, w: 1152, h: 648 };

/** The solved rect of each Control in a scene of `nodes`, by path. `Texture` is 48x32 and `Icon` 16x16. */
export function solvedRects(nodes: string) {
  const scene = `[gd_scene format=3]

[sub_resource type="GradientTexture2D" id="Texture"]
width = 48
height = 32

[sub_resource type="GradientTexture2D" id="Icon"]
width = 16
height = 16

${nodes}`;
  const { nodes: roots, internalResources } = new TscnParser().parse(scene);
  const { tree } = renderHook(() => useBuildSolveTree(roots, [], internalResources)).result.current;
  const solved = solveControlTree(tree, VIEWPORT, createSolveContext(nativeTheme(1), measureText));
  return (path: string) => solved.get(path)?.rect;
}
