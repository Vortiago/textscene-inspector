/**
 * Drift guard: the promises of `solveHandoff.ts` that neither the type checker nor a
 * per-slice test can see.
 */
// Not asserted: a hit rate, or that a share ran once. `presetTimeMinimumSize` mints nodes
// no painter sees. A miss is a recompute, never a wrong answer.
import { titlebarBandHeightChannel } from '../../../nodes/2d/ui/graphelement/graphTitlebar';
import { basename, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  isCommentLine,
  isProductionSource,
  offendingLines,
  repoPath,
  reportOffenders,
  walkSources,
  type SourceFile,
} from '../../testing/sourceScan';
import type { Channel } from './solveHandoff';
import { createSolveContext, solveControlTree } from './controlRectSolver';
import { nativeTheme } from './nativeTheme';
import { solveNode, withThemeItems } from './testing/solveNode';
import type { SolveNode } from './solveTree';
import type { TscnNode } from '../../../parser/types';
import { scrollContainerLayoutChannel } from '../../../nodes/2d/ui/scrollcontainer/nativeSolver';
import { splitContainerBoundaryChannel } from '../../../nodes/2d/ui/shared/splitContainerSolver';
import { tabHeaderHeightChannel } from '../../../nodes/2d/ui/tabcontainer/nativeSolver';
import { tabBarLoadedOffset } from '../../../nodes/2d/ui/tabbar/loadedOffset';
// Side-effect import: registers every Control slice's solvers and painters.
import '../index';
import '../../../parser/TscnParser';
import { parsedSceneLines } from './sceneLines';

const UI_ROOT = join(import.meta.dirname, '../../../nodes/2d/ui');
const WINDOWS_ROOT = join(import.meta.dirname, '../../../nodes/windows');
const SOURCE_ROOT = join(import.meta.dirname, '../../..');

/** The file kinds a solve handoff can be spelled in: a solver, the layout of a class's internal Controls, and the consumer. */
const HANDOFF_FILES = ['nativeSolver.ts', 'internalControls.ts', 'Component.tsx'];

/** A share's own module, under any name: it declares a share. */
const DECLARES_SHARE = /\bdefine(?:Rect|Width)?Share\s*(?:<[^>]*>)?\s*\(/;

/** Read once: the tree cannot change mid-run, and each scan reads all of it. */
const HANDOFF_SOURCES: SourceFile[] = walkSources([UI_ROOT], isProductionSource).filter(
  ({ file, source }) => HANDOFF_FILES.includes(basename(file)) || DECLARES_SHARE.test(source)
);

/** Code only: a match inside prose is not a read, on its own line or trailing one. */
function codeLines(source: string): (string | null)[] {
  return source
    .split('\n')
    .map((line) => (isCommentLine(line) ? null : line.replace(/\/\/.*$/, '').replace(/\/\*.*?\*\//g, '')));
}

// Guard 1: a share's callback reads only the node, the theme and, in a rect share, the size. The scan closes
// the ways around `ShareNode`: a cast back to `SolveNode`, and a captured `ctx`.
// The memo is safe only while this holds, since the painter reuses the solver's value.

/**
 * Every `defineShare(` and `defineRectShare(` callback's source, paired with the 1-based line it
 * starts on. Read to its own closing paren by depth, so a long callback is
 * scanned whole and the code after it is not.
 */
function shareCallbacks(source: string): { line: number; body: string }[] {
  const found: { line: number; body: string }[] = [];
  const opener = /\bdefine(?:Rect|Width)?Share\s*(?:<[^>]*>)?\s*\(/g;
  let match: RegExpExecArray | null;
  while ((match = opener.exec(source)) !== null) {
    const start = match.index + match[0].length;
    let depth = 1;
    let end = start;
    while (end < source.length && depth > 0) {
      const char = source[end];
      if (char === '(') depth++;
      else if (char === ')') depth--;
      end++;
    }
    found.push({
      line: source.slice(0, match.index).split('\n').length,
      body: source.slice(start, end - 1),
    });
  }
  return found;
}

/**
 * `n.children` (the SolveNode list `sortableView` rewrites), or any spelling of
 * a `SolveContext` read. `.node.children`, the raw child list, is the same for
 * the solver and the painter, so it is excluded by name.
 */
const FORBIDDEN_IN_SHARE =
  /(?<!\.node)\.children\b|\bctx\b|\bcombinedMinimumSize\b|\b(?:tentativeRect|entered)\b|\bmeasureText\b/;

function shareInvariantOffenders(source: string): number[] {
  const offenders: number[] = [];
  for (const { line, body } of shareCallbacks(source)) {
    codeLines(body).forEach((code, i) => {
      if (code !== null && FORBIDDEN_IN_SHARE.test(code)) offenders.push(line + i);
    });
  }
  return offenders;
}

// Guard 2: no painter hand-rolls an `isFooShape(meta)` opener. A shape guard cannot
// tell this slice's value from any object of the same shape.

/**
 * The spellings of `meta` that are not a read: taking it off the painter's props,
 * handing it to a channel's opener, sealing one in a solver or, by path, in the
 * layout of a class's internal Controls, and the JSX
 * site that passes `undefined` to a painter it renders (`subviewportcontainer`). `import.meta` is stripped first: `\bmeta\b` matches in it.
 */
function stripAllowedMeta(code: string): string {
  return code
    .replace(/\bimport\.meta\b/g, '')
    .replace(/\.open\(\s*meta\s*\)/g, '')
    .replace(/\bmeta:\s*[A-Za-z_$][\w$]*\.seal\(/g, '')
    .replace(/\bmeta:\s*new Map\(\[\[[^,\]]+,\s*[A-Za-z_$][\w$]*\.seal\(/g, '')
    .replace(/\bmeta=\{undefined\}/g, '')
    .replace(/(^|[{,])\s*meta\s*(?=[,}])/g, '$1');
}

function handRolledOpenerLines(source: string): number[] {
  const offenders: number[] = [];
  codeLines(source).forEach((code, i) => {
    if (code !== null && /\bmeta\b/.test(stripAllowedMeta(code))) offenders.push(i + 1);
  });
  return offenders;
}

// Guard 3: every value that reaches `SolvedControl.meta` in a real solve is sealed,
// and the class-B producers attach one unconditionally.

function tscn(
  name: string,
  type: string,
  properties: Record<string, unknown>,
  children: TscnNode[] = []
): TscnNode {
  return { rawProperties: {}, name, type, properties, children };
}

/**
 * A two-child container of `type` at the viewport origin, the shape both class-B
 * producers need: a split reports no boundary below two sortable children, and a
 * scroll container needs content to overflow.
 */
function containerTree(type: string): SolveNode[] {
  const childNodes = ['A', 'B'].map((name) => tscn(name, 'Panel', { customMinimumSize: { x: 400, y: 400 } }));
  // The properties a scene with no line for the container parses to, such as GraphNode's empty `slots`.
  const root = tscn('Root', type, parsedSceneLines(type, 'Root') as Record<string, unknown>, childNodes);
  const children = childNodes.map((node, i) =>
    withThemeItems({ ...solveNode(), path: `Root/${['A', 'B'][i]!}`, node })
  );
  return [withThemeItems({ ...solveNode(), path: 'Root', node: root, children })];
}

const VIEWPORT = { x: 0, y: 0, w: 300, h: 300 };

/** Each type whose registered `ContainerLayoutFn` seals a channel value, and the channel its painter opens `meta` through. */
const CHANNEL_OF: Record<string, Channel<unknown>> = {
  ScrollContainer: scrollContainerLayoutChannel,
  HSplitContainer: splitContainerBoundaryChannel,
  VSplitContainer: splitContainerBoundaryChannel,
  SplitContainer: splitContainerBoundaryChannel,
  TabContainer: tabHeaderHeightChannel,
  GraphNode: titlebarBandHeightChannel,
  GraphFrame: titlebarBandHeightChannel,
};
const CHANNEL_TYPES = Object.keys(CHANNEL_OF);

/** The channels an `InternalLayoutFn` seals on an internal Control's entry. */
const INTERNAL_CHANNELS: readonly Channel<unknown>[] = [tabBarLoadedOffset];

/** Whether a registered channel opens `meta`: `undefined` from every opener means foreign. */
function opensThroughAChannel(meta: unknown): boolean {
  return [...Object.values(CHANNEL_OF), ...INTERNAL_CHANNELS].some(
    (channel) => channel.open(meta) !== undefined
  );
}

// Guard 4: a painter whose layout depends on its size reads that layout from a rect share, and
// takes nothing else from a layout module that would let it lay out again.

/** The painters on a rect share, and the values each may take from a layout module. */
const RECT_SHARE_PAINTERS: Record<string, readonly string[]> = {
  [join('button', 'Component.tsx')]: ['BUTTON_CLASS', 'buttonLayoutOf', 'tintColor'],
  [join('tabbar', 'Component.tsx')]: ['tabBarLayout', 'tabBarLoadedOffset', 'tintColor'],
  [join('itemlist', 'Component.tsx')]: ['itemListDraw', 'tintColor'],
};

/** Every module of the painter's own slice, and the shared modules that shape text or lay out a Button. */
const LAYOUT_MODULE = /^\.\/|(?:\/buttonBase|\/text\/textLayout|\/text\/textOverrun)$/;

/** The values (not the types) a source imports from a layout module. */
function layoutValueImports(source: string): string[] {
  const names: string[] = [];
  for (const match of source.matchAll(/^import\s+(type\s+)?\{([^}]*)\}\s+from\s+'([^']+)';/gm)) {
    const [, typeOnly, list, from] = match;
    if (typeOnly || !LAYOUT_MODULE.test(from!)) continue;
    for (const entry of list!.split(',').map((name) => name.trim())) {
      if (entry && !entry.startsWith('type ')) names.push(entry);
    }
  }
  return names.sort();
}

describe('solve handoff conformance', () => {
  it('reads every 2D-UI solver and painter, so a new slice cannot escape unnoticed', () => {
    expect(HANDOFF_SOURCES.length).toBeGreaterThanOrEqual(45);
  });

  it('no share reads the solve context or the sortable child list', () => {
    const offenders = reportOffenders(HANDOFF_SOURCES, shareInvariantOffenders);
    expect(
      offenders,
      `a share is memoised per (node, theme) and handed to BOTH the solver and the painter — these reads make the two disagree: ${offenders.join(', ')}`
    ).toEqual([]);
  });

  it('declares at least one share per class-A producer, so the scan above has subjects', () => {
    const shares = HANDOFF_SOURCES.flatMap(({ file, source }) =>
      shareCallbacks(source).map(({ line }) => `${repoPath(file)}:${line}`)
    );
    // FoldableContainer, Label, LinkButton and MenuBar declare one share each, Button two, and
    // TabBar and ItemList three each. A Button subclass reads Button's shares with its own class.
    expect(shares.length).toBeGreaterThanOrEqual(12);
  });

  it('opens `meta` only through a channel — no painter hand-rolls a shape guard', () => {
    const offenders = reportOffenders(HANDOFF_SOURCES, handRolledOpenerLines);
    expect(
      offenders,
      `a shape guard cannot tell this slice's value from any object shaped like it, and its fallback arm is what every painter test exercises: ${offenders.join(', ')}`
    ).toEqual([]);
  });

  it('seals every value a real solve puts on `SolvedControl.meta`', () => {
    const unsealed: string[] = [];
    for (const type of CHANNEL_TYPES) {
      const solved = solveControlTree(containerTree(type), VIEWPORT, createSolveContext(nativeTheme(1)));
      for (const [path, entry] of solved) {
        if (entry.meta !== undefined && !opensThroughAChannel(entry.meta)) unsealed.push(`${type} ${path}`);
      }
    }
    expect(unsealed, `a raw value on \`meta\` opens against nothing: ${unsealed.join(', ')}`).toEqual([]);
  });

  it('attaches a channel value unconditionally, so a painter never falls back in production', () => {
    for (const type of CHANNEL_TYPES) {
      const solved = solveControlTree(containerTree(type), VIEWPORT, createSolveContext(nativeTheme(1)));
      expect(CHANNEL_OF[type]?.open(solved.get('Root')?.meta), `${type} sealed nothing`).toBeDefined();
    }
  });

  it('puts nothing on a minimum-size-only node — `MinimumSizeResult` no longer carries a handoff', () => {
    const label = tscn('Root', 'Label', { text: 'hello' });
    const solved = solveControlTree(
      [withThemeItems({ ...solveNode(), path: 'Root', node: label })],
      VIEWPORT,
      createSolveContext(nativeTheme(1), () => ({ x: 0, y: 0 }))
    );
    expect(solved.get('Root')?.meta).toBeUndefined();
  });

  it('would catch a share reading the context or the child list — the checks are not vacuous', () => {
    const read = (body: string): number[] =>
      shareInvariantOffenders(`export const s = defineShare((n, theme) => {\n${body}\n});`);
    expect(read('  for (const c of n.children) sum += c.x;')).toEqual([2]);
    expect(read('  const min = ctx.combinedMinimumSize(n);')).toEqual([2]);
    expect(read('  if (!outer.measureText) return null;')).toEqual([2]);
    expect(read('  const w = outer.tentativeRect?.(n)?.w;')).toEqual([2]);
    expect(read('  const w = outer.entered?.(n)?.extent().x;')).toEqual([2]);
    // The raw child list is not the sortable one: MenuBar's titles come from it.
    expect(read('  const popups = n.node.children.filter(isPopup);')).toEqual([]);
    expect(read('  return shapeText(text, { fontSizePx, fontMetrics });')).toEqual([]);
    // Prose inside a callback is not a read.
    expect(read('  // `ctx.measureText` is the gate, and stays in the solver.')).toEqual([]);
    // Code after the callback is out of scope.
    expect(
      shareInvariantOffenders('const s = defineShare((n) => n.path);\nconst m = ctx.measureText;')
    ).toEqual([]);
  });

  it.each(Object.entries(RECT_SHARE_PAINTERS))(
    'takes only its layout share from a layout module: %s',
    (painter, allowed) => {
      const source = HANDOFF_SOURCES.find(({ file }) => file.endsWith(join(UI_ROOT, painter)))?.source;
      expect(source, `${painter} is not among the scanned sources`).toBeDefined();
      expect(layoutValueImports(source!)).toEqual([...allowed].sort());
    }
  );

  it('would catch a painter importing a layout step — the check is not vacuous', () => {
    expect(
      layoutValueImports("import { layoutTabContent, type TabLayoutItem } from './nativeSolver';")
    ).toEqual(['layoutTabContent']);
    expect(layoutValueImports("import type { ScrollArrowsLayout } from './nativeSolver';")).toEqual([]);
    expect(layoutValueImports("import { packItemListRows } from './itemListPack';")).toEqual([
      'packItemListRows',
    ]);
    expect(
      layoutValueImports("import { wrappedLabelWidthPx } from '../../../../r3f/controls/native/buttonBase';")
    ).toEqual(['wrappedLabelWidthPx']);
    expect(
      layoutValueImports("import { shapeText } from '../../../../r3f/controls/native/text/textLayout';")
    ).toEqual(['shapeText']);
    expect(
      layoutValueImports("import { TextRun } from '../../../../r3f/controls/native/text/TextRun';")
    ).toEqual([]);
  });

  it('would catch a hand-rolled opener — the check is not vacuous', () => {
    expect(handRolledOpenerLines('  const cached = isTextLayoutResult(meta) ? meta : null;')).toEqual([1]);
    expect(handRolledOpenerLines('  const pos = (meta as SplitLayout).draggerPos;')).toEqual([1]);
    expect(handRolledOpenerLines('  if (typeof meta === "object") return meta;')).toEqual([1]);
    expect(handRolledOpenerLines('  minimumSizeMeta: (n) => resolve(n).meta,')).toEqual([1]);
    // The legitimate spellings.
    expect(handRolledOpenerLines('  const layout = scrollBarsChannel.open(meta) ?? fallback;')).toEqual([]);
    expect(handRolledOpenerLines('  return { rects: out, meta: scrollBarsChannel.seal(layout) };')).toEqual(
      []
    );
    expect(
      handRolledOpenerLines('export function X({ solveNode, rect, meta }: NativeControlComponentProps) {')
    ).toEqual([]);
    expect(handRolledOpenerLines('    meta: new Map([[bar.path, offsetChannel.seal(offset)]]),')).toEqual([]);
    expect(handRolledOpenerLines('    meta: new Map([[bar.path, offset]]),')).toEqual([1]);
    expect(handRolledOpenerLines('  meta,')).toEqual([]);
    expect(handRolledOpenerLines('            meta={undefined}')).toEqual([]);
    // Prose, and the one unrelated `meta` every scan file carries.
    expect(handRolledOpenerLines(' * reads `meta` when the solver attached one')).toEqual([]);
    expect(handRolledOpenerLines("const UI = join(import.meta.dirname, 'ui');")).toEqual([]);
  });
});

// Guard: a Window class solves its Controls once. Its internal Controls are part of that solve
// (`internalControls.ts`), so a painter that builds its own context solves them a second time.
describe('one solve per Window', () => {
  const windowSources = walkSources([WINDOWS_ROOT], isProductionSource).filter(
    ({ file }) => !file.endsWith(join('window', 'wrapControls.ts'))
  );

  it('calls createSolveContext and solveControlTree only in wrapControls.ts', () => {
    const offenders = reportOffenders(windowSources, (source) =>
      offendingLines(source, /\b(createSolveContext|solveControlTree)\(/)
    );
    expect(offenders).toEqual([]);
  });

  it('keeps no SolveNode.syntheticDraw: a built Control carries its runtime state in its properties', () => {
    const sources = walkSources([SOURCE_ROOT], isProductionSource);
    expect(reportOffenders(sources, (source) => offendingLines(source, /syntheticDraw/))).toEqual([]);
  });
});
