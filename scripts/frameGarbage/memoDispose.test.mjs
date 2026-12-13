import { Linter } from 'eslint';
import tsparser from '@typescript-eslint/parser';
import { describe, expect, it } from 'vitest';
import { lifetimePlugin } from './memoDispose.mjs';

const linter = new Linter({ configType: 'flat' });
const CONFIG = [
  {
    files: ['**/*.tsx'],
    languageOptions: { parser: tsparser },
    plugins: { lifetime: lifetimePlugin },
    rules: { 'lifetime/no-memo-dispose': 'error' },
  },
];

function messages(source) {
  return linter
    .verify('function View() { ' + source + ' }', CONFIG, 'sample.tsx')
    .map((m) => m.messageId ?? m.message);
}

describe('lifetime/no-memo-dispose', () => {
  const memo = 'const draw = useMemo(() => build(), []); ';
  it.each([
    'useEffect(() => () => draw.dispose(), [draw]);',
    'useLayoutEffect(() => { return () => { draw?.dispose(); }; }, [draw]);',
    'useEffect(() => draw ? draw.dispose : undefined, [draw]);',
    'useEffect(() => { if (draw) return draw.dispose; }, [draw]);',
    'useEffect(() => draw?.dispose, [draw]);',
    'useEffect(() => () => disposeSpatial(draw!.spatial), [draw]);',
    'const active = draw && "item" in draw ? draw : null; const item = active?.item ?? null; useEffect(() => { if(item) return () => module!.disposeCanvasShader(item); }, [item]);',
    'const { material } = draw; React.useEffect(function () { return function () { material.dispose(); }; });',
  ])('rejects direct cleanup of the retained build in %s', (source) => {
    expect(messages(memo + source)).toEqual(['release']);
  });

  it.each([
    'useDisposeOnRelease(draw);',
    'useEffect(() => holdUntilReleased(draw), [draw]);',
    'useEffect(() => { const copy = draw.clone(); return () => copy.dispose(); }, [draw]);',
    'useEffect(() => { const draw = create(); return draw.dispose; }, []);',
    'useLayoutEffect(() => { const owned = make(draw); return () => disposeCanvasShader(owned); }, [draw]);',
    'const reset = () => draw.dispose();',
    'useEffect(() => { return () => draw.detach(); }, [draw]);',
    'useEffect(() => { const copy = draw && create(); return () => copy?.dispose(); }, [draw]);',
    'const local = {dispose: () => draw.dispose()}; useDisposeOnRelease(local);',
    'const alias = other; const other = alias; useEffect(() => () => alias.dispose(), []);',
  ])('allows resources with a different lifetime in %s', (source) => {
    expect(messages(memo + source)).toEqual([]);
  });

  it('reads React member calls and a typed alias', () => {
    expect(
      messages(
        'const gpu = React.useMemo(build, []); const alias = gpu as Resource; React.useLayoutEffect(() => () => alias!.dispose(), [gpu]);'
      )
    ).toEqual(['release']);
  });
});
