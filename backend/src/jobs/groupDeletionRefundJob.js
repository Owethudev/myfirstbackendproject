const createGroupDeletionRefundJob = ({
  processRefunds,
  intervalMs = 30_000,
  setIntervalImpl = setInterval,
  clearIntervalImpl = clearInterval,
  logger = console,
}) => {
  let timer = null;
  let running = false;

  const run = async () => {
    if (running) return;
    running = true;
    try {
      return await processRefunds();
    } catch (error) {
      logger.error("Group deletion refund processing failed.", {
        errorType: error instanceof Error ? error.name : "UnknownError",
      });
      return null;
    } finally {
      running = false;
    }
  };

  return {
    run,
    async start() {
      if (timer) return;
      await run();
      timer = setIntervalImpl(() => { void run(); }, intervalMs);
      timer?.unref?.();
    },
    stop() {
      if (!timer) return;
      clearIntervalImpl(timer);
      timer = null;
    },
  };
};

export { createGroupDeletionRefundJob };
