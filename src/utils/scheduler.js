"use strict";

const createSafeInterval = (name, task, intervalMs, logger = console) => {
  let running = false;
  const handle = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await task();
    } catch (error) {
      logger.error(`Background job "${name}" failed:`, error);
    } finally {
      running = false;
    }
  }, intervalMs);
  if (typeof handle.unref === "function") handle.unref();
  return handle;
};

module.exports = { createSafeInterval };
