const createEventPostCleanupJob = ({
  cleanup,
  intervalMs = 60_000,
  setIntervalImpl = setInterval,
  clearIntervalImpl = clearInterval,
  logger = console,
}) => {
  let timer = null;

  const run = async () => {
    try {
      return await cleanup();
    } catch (error) {
      logger.error("Automatic expired-event cleanup failed.", {
        errorType: error instanceof Error ? error.name : "UnknownError",
      });
      return null;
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

export { createEventPostCleanupJob };
