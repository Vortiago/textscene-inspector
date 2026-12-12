import { Linter } from 'eslint';
import tsparser from '@typescript-eslint/parser';
import { describe, expect, it } from 'vitest';
import { stateHandoffPlugin } from './stateHandoff.mjs';

const linter = new Linter({ configType: 'flat' });
const CONFIG = [
  {
    files: ['**/*.tsx'],
    languageOptions: { parser: tsparser, parserOptions: { ecmaFeatures: { jsx: true } } },
    plugins: { state: stateHandoffPlugin },
    rules: { 'state/no-frame-handoff': 'error' },
  },
];

/** The message ids the rule reports on `lines`, joined as one module. */
const reportedOn = (...lines) =>
  linter
    .verify(lines.join('\n'), CONFIG, 'sample.tsx')
    .map((message) => message.messageId ?? message.message);

describe('the React state hand-off rule', () => {
  it('refuses a setter stored on an object a registry keeps', () => {
    expect(
      reportedOn(
        'function Item() {',
        '  const [list, setList] = useState(null);',
        '  useRegister({ take: setList });',
        '}'
      )
    ).toEqual(['handedOn']);
  });

  it('refuses a setter passed to a call outside React', () => {
    expect(
      reportedOn('function Item() {', '  const [, setList] = useState(null);', '  cap.add(setList);', '}')
    ).toEqual(['handedOn']);
  });

  it('refuses an arrow that only calls the setter, handed on in its place', () => {
    expect(
      reportedOn(
        'function Item() {',
        '  const [, setList] = useState(null);',
        '  useRegister({ take: (list) => { setList(list); } });',
        '}'
      )
    ).toEqual(['handedOn']);
  });

  it('refuses a useReducer dispatch handed on', () => {
    expect(
      reportedOn(
        'function Item() {',
        '  const [, renderAgain] = useReducer((n) => n + 1, 0);',
        '  useRegister({ take: renderAgain });',
        '}'
      )
    ).toEqual(['handedOn']);
  });

  it('refuses a setter called in a useFrame callback', () => {
    expect(
      reportedOn(
        'function Item() {',
        '  const [, setX] = useState(0);',
        '  useFrame(({ clock }) => setX(clock.elapsedTime));',
        '}'
      )
    ).toEqual(['setInFrame']);
  });

  it('refuses a setter kept on a memoised object a registry takes', () => {
    expect(
      reportedOn(
        'function Item() {',
        '  const [, setList] = useState(null);',
        '  const capped = useMemo(() => ({ take: setList }), []);',
        '  useCapItemLights(capped);',
        '}'
      )
    ).toEqual(['handedOn']);
  });

  it('leaves a setter on a context value alone', () => {
    expect(
      reportedOn(
        'function ModeProvider({ children }) {',
        '  const [mode, setMode] = useState(0);',
        '  const value = useMemo(() => ({ mode, setMode }), [mode]);',
        '  return <ModeContext.Provider value={value}>{children}</ModeContext.Provider>;',
        '}'
      )
    ).toEqual([]);
  });

  it('refuses a setter called in a closure a useFrame callback builds', () => {
    expect(
      reportedOn(
        'function Item({ items }) {',
        '  const [, setX] = useState(0);',
        '  useFrame(() => items.forEach((item) => setX(item)));',
        '}'
      )
    ).toEqual(['setInFrame']);
  });

  it('leaves a setter that a useFrame callback sets inside flushSync alone', () => {
    expect(
      reportedOn(
        'function Item() {',
        '  const [, setX] = useState(0);',
        '  useFrame(() => flushSync(() => setX(1)));',
        '}'
      )
    ).toEqual([]);
  });

  it('leaves a setter in a named function the frame hands to flushSync alone', () => {
    expect(
      reportedOn(
        'function Item() {',
        '  const [, setX] = useState(0);',
        '  const apply = useCallback(() => setX(1), []);',
        '  useFrame(() => flushSync(apply));',
        '}'
      )
    ).toEqual([]);
  });

  it('leaves a listener that sets inside flushSync alone', () => {
    expect(
      reportedOn(
        'function Item() {',
        '  const [, setX] = useState(0);',
        '  useEffect(() => store.subscribe((v) => flushSync(() => setX(v))), []);',
        '}'
      )
    ).toEqual([]);
  });

  it('leaves a setter given to a child as a prop alone', () => {
    expect(
      reportedOn(
        'function Panel() {',
        '  const [open, setOpen] = useState(false);',
        '  return <Toggle onChange={setOpen} />;',
        '}'
      )
    ).toEqual([]);
  });

  it('leaves a setter called in an effect or a callback React runs alone', () => {
    expect(
      reportedOn(
        'function Panel() {',
        '  const [, setSize] = useState(0);',
        '  useEffect(() => setSize(1), []);',
        '  const onClick = useCallback(() => setSize(2), []);',
        '  return <button onClick={onClick} />;',
        '}'
      )
    ).toEqual([]);
  });
});
