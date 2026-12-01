// ---------------------------------------------------------------------------
// ShopEase API: a hands-on Node.js event loop lab
// Each route is a real production scenario. See README.md for experiments.
// ---------------------------------------------------------------------------

// Thread pool size must be set BEFORE anything uses the libuv thread pool.
// Run with:  node server.js --pool=8   (works on Windows, Mac, Linux)
const poolArg = process.argv.find((a) => a.startsWith('--pool='));
if (poolArg) process.env.UV_THREADPOOL_SIZE = poolArg.split('=')[1];

const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { promisify } = require('util');
const { AppError, asyncHandler } = require('./lib/errors');
const { computeSalesReport } = require('./lib/salesReport');
const { runWorker } = require('./lib/runWorker');
const { startEventLoopMonitor, getLagStats } = require('./lib/eventLoopMonitor');

const pbkdf2 = promisify(crypto.pbkdf2);
const app = express();
const PORT = Number(process.env.PORT) || 5050;
const INVOICE_DIR = path.join(__dirname, 'data', 'invoices');
const HASH_ITERATIONS = 300_000; // deliberately slow, like real password hashing
const DEFAULT_ORDERS = 200_000_000;
const MAX_ORDERS = 1_000_000_000;

app.use(express.json({ limit: '100kb' }));

// Logs how long every request took, so you can SEE blocking in the terminal.
app.use((req, res, next) => {
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    console.log(`${req.method} ${req.originalUrl} -> ${res.statusCode} in ${ms.toFixed(0)}ms`);
  });
  next();
});

// ---------------------------------------------------------------------------
// SCENARIO 0: Health check
// Load balancers (AWS ALB, Azure App Gateway) call this every few seconds.
// If it hangs because the event loop is blocked, they mark the server as
// dead and stop sending traffic, even though the process is "running".
// ---------------------------------------------------------------------------
app.get('/health', (req, res) => {
  res.json({ status: 'ok', uptimeSec: Math.round(process.uptime()) });
});

// ---------------------------------------------------------------------------
// SCENARIO 1: Admin sales report (CPU-heavy work)
// ---------------------------------------------------------------------------
function parseOrderCount(query) {
  if (query.orders === undefined) return DEFAULT_ORDERS;
  const n = Number(query.orders);
  if (!Number.isInteger(n) || n < 1 || n > MAX_ORDERS) {
    throw new AppError(400, `orders must be an integer between 1 and ${MAX_ORDERS}`);
  }
  return n;
}

// BAD: runs the loop on the main thread. Every other user waits.
app.get('/reports/sales-blocking', (req, res) => {
  const report = computeSalesReport(parseOrderCount(req.query));
  res.json({ mode: 'main thread (BLOCKING)', ...report });
});

// GOOD: same work in a worker thread. The main thread stays free.
app.get(
  '/reports/sales',
  asyncHandler(async (req, res) => {
    const report = await runWorker(
      path.join(__dirname, 'workers', 'salesReport.worker.js'),
      { orderCount: parseOrderCount(req.query), simulateCrash: req.query.crash === 'true' },
      { timeoutMs: 15_000 }
    );
    res.json({ mode: 'worker thread', ...report });
  })
);

// ---------------------------------------------------------------------------
// SCENARIO 2: User signup (password hashing uses the libuv THREAD POOL)
// ---------------------------------------------------------------------------
function validateSignup(body) {
  const { email, password } = body || {};
  if (typeof email !== 'string' || !email.includes('@')) {
    throw new AppError(400, 'A valid email is required');
  }
  if (typeof password !== 'string' || password.length < 8) {
    throw new AppError(400, 'Password must be at least 8 characters');
  }
  return { email, password };
}

// GOOD-ish: async hashing runs on the thread pool (default 4 threads).
// The main thread stays free, but only 4 hashes can run at the same time.
app.post(
  '/auth/signup',
  asyncHandler(async (req, res) => {
    const { email, password } = validateSignup(req.body);
    const salt = crypto.randomBytes(16);
    const hash = await pbkdf2(password, salt, HASH_ITERATIONS, 64, 'sha512');
    res.status(201).json({ email, hashPreview: hash.toString('hex').slice(0, 16) + '...' });
  })
);

// BAD: the Sync version runs on the MAIN thread and blocks everyone.
app.post('/auth/signup-sync', (req, res) => {
  const { email, password } = validateSignup(req.body);
  const salt = crypto.randomBytes(16);
  const hash = crypto.pbkdf2Sync(password, salt, HASH_ITERATIONS, 64, 'sha512');
  res.status(201).json({ email, hashPreview: hash.toString('hex').slice(0, 16) + '...' });
});

// ---------------------------------------------------------------------------
// SCENARIO 3: Invoice download (file I/O + error handling + security)
// ---------------------------------------------------------------------------
const INVOICE_ID = /^INV-\d{4}$/; // whitelist format, blocks "../../etc/passwd"

app.get(
  '/invoices/:id',
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    if (!INVOICE_ID.test(id)) throw new AppError(400, 'Invalid invoice id format');

    try {
      // Async read: the file is read on the thread pool, main thread stays free.
      // Never use fs.readFileSync inside a request handler.
      const content = await fs.promises.readFile(path.join(INVOICE_DIR, `${id}.txt`), 'utf8');
      res.type('text/plain').send(content);
    } catch (err) {
      if (err.code === 'ENOENT') throw new AppError(404, `Invoice ${id} not found`);
      throw err; // unknown errors go to the central handler as 500
    }
  })
);

// ---------------------------------------------------------------------------
// SCENARIO 4: Place order (respond fast, do side effects after)
// ---------------------------------------------------------------------------
async function sendConfirmationEmail(order) {
  await new Promise((r) => setTimeout(r, 300)); // simulate email provider latency
  if (Math.random() < 0.3) throw new Error(`Email provider timeout for ${order.id}`);
  console.log(`[EMAIL] Confirmation sent for ${order.id}`);
}

app.post(
  '/orders',
  asyncHandler(async (req, res) => {
    const items = req.body?.items;
    if (!Array.isArray(items) || items.length === 0) {
      throw new AppError(400, 'items must be a non-empty array');
    }
    const order = { id: `ORD-${Date.now()}`, items, status: 'PLACED' };

    // The user gets a response immediately; the email doesn't slow them down.
    res.status(201).json(order);

    // Fire-and-forget side effect. The .catch() is NOT optional:
    // without it, a failed email becomes an unhandledRejection and,
    // since Node 15, crashes the entire server.
    // In production, push this to a queue (BullMQ/SQS) so it survives restarts.
    setImmediate(() => {
      sendConfirmationEmail(order).catch((err) =>
        console.error(`[EMAIL FAILED] ${err.message} (would retry via queue)`)
      );
    });
  })
);

// ---------------------------------------------------------------------------
// Observability
// ---------------------------------------------------------------------------
app.get('/metrics', (req, res) => {
  res.json({
    eventLoopLagSinceLastCheck: getLagStats(),
    threadPoolSize: process.env.UV_THREADPOOL_SIZE || '4 (default)',
    memoryMB: Math.round(process.memoryUsage().rss / 1024 / 1024),
  });
});

// ---------------------------------------------------------------------------
// Error handling: 404 + one central error handler
// ---------------------------------------------------------------------------
app.use((req, res, next) => {
  next(new AppError(404, `Route ${req.method} ${req.originalUrl} not found`));
});

// Express recognizes an error handler by its 4 arguments.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  // express.json() sets err.status = 400 for malformed JSON bodies
  const status = err.statusCode || err.status || 500;
  if (err.type === 'entity.parse.failed') err.message = 'Request body is not valid JSON';
  if (status >= 500) console.error('[ERROR]', err); // full details only in logs
  res.status(status).json({
    error: status >= 500 ? 'Internal server error' : err.message, // never leak stack traces
  });
});

// ---------------------------------------------------------------------------
// Startup, process-level safety nets, graceful shutdown
// ---------------------------------------------------------------------------
const server = app.listen(PORT, () => {
  console.log(`ShopEase API running on http://localhost:${PORT}`);
  console.log(`Thread pool size: ${process.env.UV_THREADPOOL_SIZE || '4 (default)'}`);
});
startEventLoopMonitor({ warnAtMs: 100, intervalMs: 5000 });

let shuttingDown = false;
function shutdown(code) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('Shutting down gracefully: finishing in-flight requests...');
  server.close(() => process.exit(code)); // stop new connections, let current ones finish
  setTimeout(() => process.exit(code), 5000).unref(); // force exit if stuck
}

// Last line of defense. After these, app state may be corrupt, so we log,
// shut down, and let the process manager (PM2, Docker, Kubernetes) restart us.
process.on('unhandledRejection', (reason) => {
  console.error('[FATAL] Unhandled promise rejection:', reason);
  shutdown(1);
});
process.on('uncaughtException', (err) => {
  console.error('[FATAL] Uncaught exception:', err);
  shutdown(1);
});
process.on('SIGINT', () => shutdown(0)); // Ctrl+C
process.on('SIGTERM', () => shutdown(0)); // Docker/Kubernetes stop
