// Runs in its own thread with its own event loop and V8 instance,
// so the heavy loop here never blocks the main server thread.
const { parentPort, workerData } = require('worker_threads');
const { computeSalesReport } = require('../lib/salesReport');

if (workerData.simulateCrash) {
  throw new Error('Simulated worker crash'); // lets you test the error path
}

parentPort.postMessage(computeSalesReport(workerData.orderCount));
