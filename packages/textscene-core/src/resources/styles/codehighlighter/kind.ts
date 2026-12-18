import type { ResourceKind } from '../../reading';
import { decodeCodeHighlighter } from './decode';
import type { CodeHighlighterData } from './types';

export const CODE_HIGHLIGHTER: ResourceKind<CodeHighlighterData> = {
  name: 'CodeHighlighter',
  accepts: (type) => type === 'CodeHighlighter',
  decode: ({ properties }) => decodeCodeHighlighter(properties),
};
