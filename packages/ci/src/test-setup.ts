import { afterEach, vi } from "vitest";

// For test files that spawn real scripts, in this package or another.
// 5s is passed when another lane's suites are running on the same machine.
vi.setConfig({ testTimeout: 30_000 });

// Back-to-back spawnSync tests never give the worker's event loop a turn, so on a
// loaded machine Vitest's own messages time out and fail the run.
afterEach(() => new Promise<void>((resolve) => setImmediate(resolve)));
