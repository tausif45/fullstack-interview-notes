const { monitorEventLoopDelay } = require('perf_hooks');

// Measures how late the event loop is running. If something blocks the main
// thread, every callback runs late, and this number spikes.
const histogram = monitorEventLoopDelay({ resolution: 20 });
const toMs = (ns) => Math.round(ns / 1e6);

function startEventLoopMonitor({ warnAtMs = 100, intervalMs = 5000 } = {}) {
  histogram.enable();
  const timer = setInterval(() => {
    // We alert on MAX, not p99: one 2-second freeze is rare in the samples
    // (so p99 hides it), but every user who arrived during it was stuck.
    const max = toMs(histogram.max);
    if (max > warnAtMs) {
      console.warn(`[LAG WARNING] Event loop was blocked for up to ${max}ms (p99 ${toMs(histogram.percentile(99))}ms). Something is blocking the main thread!`);
    }
    histogram.reset();
  }, intervalMs);
  timer.unref(); // don't keep the process alive just for monitoring
}

function getLagStats() {
  return {
    meanMs: toMs(histogram.mean),
    p99Ms: toMs(histogram.percentile(99)),
    maxMs: toMs(histogram.max),
  };
}

module.exports = { startEventLoopMonitor, getLagStats };
