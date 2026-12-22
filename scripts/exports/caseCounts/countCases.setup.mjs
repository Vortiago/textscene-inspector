import { afterEach, beforeEach } from 'vitest';
import { endCase, startCase } from './countedExport.mjs';

beforeEach(({ task }) => startCase(task.meta));
afterEach(({ task }) => endCase(task.meta));
