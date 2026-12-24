import { afterEach } from "vitest";

// Back-to-back spawnSync tests never give the worker's event loop a turn, so on a
// loaded machine Vitest's own messages time out and fail the run.
afterEach(() => new Promise<void>((resolve) => setImmediate(resolve)));
