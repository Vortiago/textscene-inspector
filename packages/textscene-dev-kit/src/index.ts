export {
  walkImportClosure,
  bareSpecifiers,
  tsxFiles,
  FRAMEWORK_BARE_RE,
  NODE_BUILTIN_RE,
} from './importClosure';
export type { ImportClosure, WalkImportClosureOptions } from './importClosure';
export { commentSpans, stripComments } from './commentSpans';
export { declaredExports } from './declaredExports';
export { escapeRegExp, TRIVIA } from './regExp';
export {
  answersFixtureDir,
  cursorIn,
  loadAnswers,
  rangeTuple,
  sortedFileRanges,
  sortedRanges,
} from './languageFeatureAnswers';
export type { CursorSpec, FileRange, LanguageFeatureAnswers, RangeTuple } from './languageFeatureAnswers';
export { extractMediaBlock, mediaQueries, stripMediaBlocks } from './cssSource';
export { EditableProvider } from './editableProvider';
export { fileBytes } from './fileBytes';
