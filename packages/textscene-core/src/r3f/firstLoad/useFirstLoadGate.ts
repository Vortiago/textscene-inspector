import { useState } from 'react';
import { useViewWork } from '../../resources/ResourceLoaderContext.js';
import { FirstLoadGate } from './firstLoadGate.js';

export function useFirstLoadGate(): FirstLoadGate {
  const work = useViewWork();
  const [gate] = useState(() => new FirstLoadGate(work));
  return gate;
}
