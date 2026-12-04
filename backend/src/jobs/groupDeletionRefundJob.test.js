import assert from "node:assert/strict";
import test from "node:test";
import { createGroupDeletionRefundJob } from "./groupDeletionRefundJob.js";

test("group deletion refund job runs on startup, schedules checks, and can stop", async () => {
  let callback;
  let cleared;
  let calls = 0;
  const job = createGroupDeletionRefundJob({
    processRefunds: async () => { calls += 1; },
    intervalMs: 30_000,
    setIntervalImpl: (next, delay) => { callback = next; assert.equal(delay, 30_000); return 13; },
    clearIntervalImpl: (timer) => { cleared = timer; },
  });
  await job.start();
  assert.equal(calls, 1);
  callback();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls, 2);
  job.stop();
  assert.equal(cleared, 13);
});

test("group deletion refund job logs failures without stopping the scheduler", async () => {
  const errors = [];
  const job = createGroupDeletionRefundJob({
    processRefunds: async () => { throw new Error("private provider data"); },
    logger: { error: (...args) => errors.push(args) },
  });
  assert.equal(await job.run(), null);
  assert.equal(errors[0][0], "Group deletion refund processing failed.");
  assert.deepEqual(errors[0][1], { errorType: "Error" });
});
