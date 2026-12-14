import { deepStrictEqual } from 'node:assert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  glslFiles,
  RD_TEMPLATE_DIR,
  templatePaths,
  WAITS_FOR_FSR,
} from '../../../../scripts/godot-templates/templateFiles.mjs';
import { coveringSets, definedNames, isMaterialName, testedNames, variantText } from './defineSets.mjs';

// The scanner sees every branch before preprocessing. A block comment can span empty lines.
function stageTokens(stages, scanLines) {
  return Object.entries(stages).map(([stage, lines]) => [
    stage,
    scanLines(lines)
      .filter(({ kind }, i, tokens) => kind !== 'newline' || (i > 0 && tokens[i - 1].kind !== 'newline'))
      .map(({ kind, text, space, position }) => [
        kind,
        text,
        space,
        position.file,
        position.line,
        kind === 'newline' ? undefined : position.column,
      ]),
  ]);
}

export function templateFiles(godotDir, { splitStages, scanLines, TEMPLATE_FILES }) {
  const raw = Object.fromEntries(
    templatePaths(godotDir).map(({ path, key }) => [key, readFileSync(join(godotDir, path), 'utf8')])
  );
  deepStrictEqual(Object.keys(TEMPLATE_FILES), Object.keys(raw));
  for (const [key, source] of Object.entries(raw)) {
    deepStrictEqual(TEMPLATE_FILES[key].match(/\r\n?|\n/g), source.match(/\r\n?|\n/g), key);
    const tokens = (files) => {
      const stages = splitStages(key, (path) => files[path]);
      if (Object.keys(stages).length) return stageTokens(stages, scanLines);
      // A file with no stage markers is checked as an include.
      const included = splitStages('<root>', (path) =>
        path === '<root>' ? `#[compute]\n#include "${key}"` : files[path]
      );
      return stageTokens(included, scanLines);
    };
    deepStrictEqual(tokens(TEMPLATE_FILES), tokens(raw), key);
  }

  // RenderingDevice compiles only its own templates.
  const dir = join(godotDir, RD_TEMPLATE_DIR);
  const templates = [];
  const includes = [];
  const waiting = [];
  for (const file of glslFiles(dir)) {
    if (WAITS_FOR_FSR.test(file)) waiting.push(file);
    else {
      const stages = splitStages(file, (path) => raw[path]);
      if (Object.keys(stages).length === 0) includes.push(file);
      else templates.push({ file, stages });
    }
  }
  return { templates, includes, waiting };
}

/** Whether a branch is Godot's disabled code: `#if 0`, or the `#elif` or `#else` of `#if 1`. */
const isGodotDisabled = (text, head) =>
  /^\s*#\s*if\s+0\s*$/.test(text) ||
  (/^\s*#\s*(elif|else)\b/.test(text) && /^\s*#\s*if\s+1\s*$/.test(head ?? ''));

/** The variants of one stage of a template, each made from the names its define set holds. */
export class StageVariants {
  constructor(file, stage, lines, modules) {
    Object.assign(this, { file, stage, lines, modules });
    this.bundled = modules.splitStages(file, (path) => modules.TEMPLATE_FILES[path])[stage];
    this.general = modules.generalDefinesOf(file);
    this.names = testedNames(lines, definedNames(this.general));
    /** Written only by `decidedBranches`. */
    this.decided = new Map();
  }

  get key() {
    return `${this.file} ${this.stage}`;
  }

  /** The cases of the sets that between them take each branch the preprocessor can take. */
  coveringCases() {
    return coveringSets(this.names, (set) => this.takenBranches(set)).map((set) => this.caseOf(set));
  }

  /** `set` with each name more, and with every name the branch's directive tests. */
  widenedSets(set, key) {
    const wider = (names) => [...new Set([...set, ...names])].sort();
    const candidates = [
      wider(this.directiveNames(key)),
      ...this.names.filter((name) => !set.includes(name)).map((name) => wider([name])),
    ];
    return candidates.filter(
      (candidate) => candidate.length > set.length && this.takenBranches(candidate)?.includes(key)
    );
  }

  /** The keys of the branches a variant with `set` takes, or nothing when the preprocessor refuses it. */
  takenBranches(set) {
    return this.decidedBranches(set)
      ?.filter((branch) => branch.isTaken)
      .map((branch) => branch.key);
  }

  /** Whether the preprocessor decides branch `key` for `set`, taken or not. */
  decides(set, key) {
    return this.decidedBranches(set)?.some((branch) => branch.key === key) ?? false;
  }

  decidedBranches(set) {
    const id = set.join(' ');
    if (!this.decided.has(id)) this.decided.set(id, this.branchesOf(set));
    return this.decided.get(id);
  }

  branchesOf(set) {
    try {
      return this.modules
        .preprocess(this.variantOf(set))
        .branches.map((branch) => ({ key: `${branch.file}:${branch.line}`, isTaken: branch.isTaken }));
    } catch {
      return undefined; // A variant the preprocessor refuses decides no branch, so no case is made of it.
    }
  }

  /** Godot's text of the variant of `set`, and the transpiler's printed tree of it or its refusal. */
  caseOf(set) {
    const { preprocess, parseTemplateStage, printTemplateStage } = this.modules;
    const variant = this.variantOf(set);
    const original = variant.map((line) => (line.slot ? '' : line.text)).join('\n');
    const entry = { stages: this, set, original, branches: new Set(this.takenBranches(set)) };
    try {
      const bundled = this.variantOf(set, this.bundled);
      return { ...entry, printed: printTemplateStage(parseTemplateStage(this.stage, preprocess(bundled))) };
    } catch (error) {
      return { ...entry, refusal: error.message };
    }
  }

  variantOf(set, lines = this.lines) {
    const defines = {
      general: this.general,
      variant: variantText(set),
      custom: [],
      hasUniforms: false,
      codeSections: [],
    };
    return this.modules.variantLines(lines, defines);
  }

  /** Leaves out a branch on what a material holds, which the link takes, and Godot's disabled code. */
  allBranches() {
    const keys = new Set();
    for (const branches of this.decided.values())
      for (const { key } of branches ?? []) if (!this.isLeftOut(key)) keys.add(key);
    return keys;
  }

  isLeftOut(key) {
    const text = this.directiveText(key);
    return (
      (text.match(/\w+/g) ?? []).some(isMaterialName) || isGodotDisabled(text, this.chainHeads().get(key))
    );
  }

  /** The text of the `#if` that opens the chain of each branch, by the branch's key. */
  chainHeads() {
    if (this.heads) return this.heads;
    this.heads = new Map();
    const open = [];
    for (const line of this.variantOf([])) {
      const directive = /^\s*#\s*(\w+)/.exec(line.text)?.[1];
      if (/^if(n?def)?$/.test(directive)) open.push(line.text);
      if (/^(if(n?def)?|elif|else)$/.test(directive))
        this.heads.set(`${line.file}:${line.line}`, open.at(-1));
      if (directive === 'endif') open.pop();
    }
    return this.heads;
  }

  /** The tested names the directive of branch `key` holds. */
  directiveNames(key) {
    return (this.directiveText(key).match(/[A-Za-z_]\w*/g) ?? []).filter((name) => this.names.includes(name));
  }

  directiveText(key) {
    this.textByKey ??= new Map(this.variantOf([]).map((line) => [`${line.file}:${line.line}`, line.text]));
    return this.textByKey.get(key) ?? '';
  }
}
