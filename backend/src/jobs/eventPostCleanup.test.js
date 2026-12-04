import assert from "node:assert/strict";
import test from "node:test";
import { createEventPostCleanupJob } from "./eventPostCleanup.js";

test("event cleanup runs on startup and periodically, then stops its timer", async () => {
  let callback;
  let clearedTimer;
  let intervalDelay;
  let cleanupCount = 0;
  const job = createEventPostCleanupJob({
    cleanup: async () => { cleanupCount += 1; },
    intervalMs: 60_000,
    setIntervalImpl: (nextCallback, delay) => { callback = nextCallback; intervalDelay = delay; return 21; },
    clearIntervalImpl: (timer) => { clearedTimer = timer; },
  });

  await job.start();
  assert.equal(cleanupCount, 1);
  assert.equal(intervalDelay, 60_000);
  callback();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(cleanupCount, 2);
  job.stop();
  assert.equal(clearedTimer, 21);
});

test("event cleanup logs scheduled failures without crashing the job", async () => {
  const errors = [];
  const job = createEventPostCleanupJob({
    cleanup: async () => { throw new Error("database unavailable"); },
    logger: { error: (...args) => errors.push(args) },
  });

  assert.equal(await job.run(), null);
  assert.equal(errors.length, 1);
  assert.equal(errors[0][0], "Automatic expired-event cleanup failed.");
  assert.deepEqual(errors[0][1], { errorType: "Error" });
});
