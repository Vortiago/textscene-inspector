import { installComputeWorker, type ComputeWorkerScope } from './computeWorkerEntry.js';

installComputeWorker(self as unknown as ComputeWorkerScope);
