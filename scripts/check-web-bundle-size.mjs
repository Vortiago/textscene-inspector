#!/usr/bin/env node

import { checkWebFirstPaint } from './check-bundle-size/webFirstPaint.mjs';
import { recordMeasure } from './check-bundle-size/measures.mjs';

const { verdict, measure } = checkWebFirstPaint();
if (measure) recordMeasure(measure);
// Every failure is an error: the web previewer's build job runs this right after it builds.
if (verdict !== 'ok') process.exit(1);
