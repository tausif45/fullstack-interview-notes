const { Worker } = require('worker_threads');

// Wraps a worker in a Promise with full error handling:
// success message, thrown error, abnormal exit, and timeout.
// NOTE: creating a worker per request costs ~30-50ms. In production,
// reuse a pool of workers (e.g., the "piscina" library).
function runWorker(file, workerData, { timeoutMs = 10_000 } = {}) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(file, { workerData });
    let settled = false;

    const finish = (fn, value) => {
      if (settled) return; // only resolve/reject once
      settled = true;
      clearTimeout(timer);
      fn(value);
    };

    const timer = setTimeout(() => {
      worker.terminate();
      const err = new Error(`Worker timed out after ${timeoutMs}ms`);
      err.statusCode = 504;
      finish(reject, err);
    }, timeoutMs);

    worker.once('message', (result) => finish(resolve, result));
    worker.once('error', (err) => finish(reject, err));
    worker.once('exit', (code) => {
      if (code !== 0) finish(reject, new Error(`Worker stopped with exit code ${code}`));
    });
  });
}

module.exports = { runWorker };
