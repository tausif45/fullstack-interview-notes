# Day 1 Lab: ShopEase API (Node.js Event Loop in a Real Project)

A small e-commerce backend where every endpoint is a real production scenario.
You **break** each one, **observe** the failure, then **see the fix**.

## Setup

```
npm install
npm start
```

Keep the server running in one terminal. Run experiments in a **second** terminal.
Watch the **server terminal** too: it logs every request's duration and lag warnings.

## Project map

| File | What it teaches |
|---|---|
| `server.js` | All scenarios, central error handling, graceful shutdown |
| `lib/salesReport.js` | CPU-heavy work (blocks if run on main thread) |
| `lib/runWorker.js` | Worker threads with full error handling + timeout |
| `lib/eventLoopMonitor.js` | Detecting a blocked event loop in production |
| `lib/errors.js` | `AppError` + `asyncHandler` for Express 4 async errors |
| `scripts/load-test.js` | Fires concurrent requests and times them |
| `scripts/event-loop-order.js` | Execution order: nextTick, promises, timers, setImmediate |

---

## Experiment 1: A blocking report freezes the whole server

**Story:** An admin opens the sales report. At the same moment, a customer's
request (and the load balancer's health check) hits the server.

```
npm run test:blocking
```

**You'll see:** `/health`, which should take ~1ms, takes ~2000ms.
The server log says the health check took ~0ms. That's not a bug: the request
sat **waiting before Node could even read it**, because the main thread was busy.
Server-side timing alone hides this. That's why we monitor event loop lag.
About 5 seconds later you'll see a `[LAG WARNING]` in the server terminal.

**Real-world impact:** The load balancer's health check times out, it marks the
server as unhealthy, and pulls it out of rotation. One admin report = outage.

**Now the fix:**

```
npm run test:worker
```

Health check: ~15ms. The report still takes ~2s, but in a **worker thread**
with its own event loop, so nobody else waits.

## Experiment 2: Signup and the thread pool

**Story:** A marketing campaign goes live. 8 users sign up in the same second.
Password hashing (`crypto.pbkdf2`, same idea as `bcrypt`) runs on libuv's
**thread pool**, which has **4 threads** by default.

```
npm run test:signup
```

**You'll see:** Two batches. Signups 1–4 finish at ~X ms, signups 5–8 at ~2X ms.
Requests 5–8 waited in line for a free thread. **CPU isn't maxed, yet signup is slow.**
This is the answer to Q3.

**Now restart the server** with a bigger pool (Ctrl+C, then):

```
npm run start:pool8
npm run test:signup
```

If your machine has **8+ cores**, all 8 finish in one batch.
If it has **fewer cores**, all 8 start together but each takes longer, and the total
time barely changes. **A bigger pool only helps if CPU cores are available.**
At real scale, the fix is horizontal: more instances or a dedicated auth service.

**Then compare the Sync version:**

```
npm run test:signup-sync
```

Each `pbkdf2Sync` call blocks the **main** thread, so requests finish one after
another, and even `/health` waits. Async = thread pool. Sync = main thread.
Never use `*Sync` APIs inside a request handler.

## Experiment 3: Error handling (nothing should crash or hang)

```
npm run test:errors
```

**You'll see** clean status codes for every failure:

| Case | Status | Why |
|---|---|---|
| Invoice found | 200 | Async file read on thread pool |
| Invoice missing | 404 | `ENOENT` translated to a meaningful error |
| Bad invoice id (`../../secret`) | 400 | Whitelist regex blocks path traversal |
| Short password | 400 | Input validation |
| Malformed JSON | 400 | `express.json()` error caught centrally |
| Invalid `?orders=abc` | 400 | Query validation |
| Worker crash | 500 | Worker `error` event caught, no stack trace leaked to client |
| Empty order | 400 | Validation |
| Unknown route | 404 | Catch-all 404 handler |

**Try breaking it yourself:**
1. In `server.js`, remove `asyncHandler(...)` from `/invoices/:id` (keep the
   inner async function) and request `INV-9999`. The request **hangs forever**
   or the process crashes. Put it back.
2. In the `/orders` route, delete the `.catch(...)` after `sendConfirmationEmail`.
   Place a few orders (`npm run test:errors` a few times). When an email fails
   (30% chance), you get an **unhandledRejection** and the server shuts down.
   This is a very common production crash. Put it back.

## Experiment 4: Execution order

Answer the Q2 prediction on paper **first**, then:

```
npm run order
```

Run it **5–6 times**. In Part 1, `B: setTimeout 0` and `C: setImmediate` may
swap places between runs (order not guaranteed in the main script). In Part 2,
inside an I/O callback, `immediate` **always** prints before `timeout`.

## Experiment 5: Metrics

While the server is running, open http://localhost:5050/metrics in a browser.
Then run `npm run test:blocking` and refresh: `maxMs` jumps to ~2000.

---

## Where you'll use this in real projects

| Situation at work | Concept | Fix |
|---|---|---|
| Excel/PDF export, big reports | Blocking main thread | Worker thread or job queue |
| Login/signup slow under load, low CPU | Thread pool saturation | Pool size (if cores allow), scale out |
| Random server crash with no request error | Missing `.catch` / unhandledRejection | Always handle fire-and-forget promises |
| Async route errors hang requests | Express 4 doesn't catch promises | `asyncHandler` or Express 5 |
| Server marked unhealthy during heavy jobs | Health check blocked | Monitor event loop lag |
| Deploys drop in-flight requests | No graceful shutdown | Handle `SIGTERM`, `server.close()` |
| Sending email/SMS after an action | Side effects slowing responses | Respond first, then queue the side effect |
