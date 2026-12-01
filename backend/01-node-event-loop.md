# Day 1: Node.js Event Loop

## 1. Core idea
- Node runs JavaScript on **one main thread**, but is **not single-threaded overall**.
- Slow I/O is handed off; when it finishes, its callback is queued.
- The **event loop** decides what runs next on the main thread.
- Traditional servers: one thread per request → heavy memory, idle threads.
- Node: one thread + async I/O → handles thousands of concurrent connections cheaply.

## 2. Components
| Component | Role |
|---|---|
| V8 | Runs JS, manages the call stack |
| libuv | Provides the event loop + async I/O |
| OS async (epoll / kqueue / IOCP) | Handles **network I/O** (HTTP, TCP, DB sockets), no extra threads |
| libuv thread pool (default **4** threads) | Handles `fs`, `dns.lookup`, `crypto` (pbkdf2, bcrypt), `zlib` |

- Increase pool size: `UV_THREADPOOL_SIZE=8` (env variable, set before app starts).

## 3. Event loop phases (in order)
1. **Timers**: due `setTimeout` / `setInterval` callbacks
2. **Pending callbacks**: some deferred system errors
3. **Idle / prepare**: internal
4. **Poll**: run I/O callbacks; waits here for new events if nothing else is pending
5. **Check**: `setImmediate` callbacks
6. **Close callbacks**: e.g., `socket.on('close')`

- Timer delay is a **minimum**, not a guarantee.

## 4. Microtask queues (highest priority)
Drained **completely after every callback** (and after the main script), before moving on:
1. `process.nextTick` queue
2. Promise queue (`.then`, `await`, `queueMicrotask`)

**Priority order:**
```
Sync code → nextTick → Promises → timers → poll (I/O) → check (setImmediate) → close
```

- ⚠️ Recursive `nextTick` or endless Promise chains can **starve** the event loop. Prefer `setImmediate`.

## 5. setTimeout(0) vs setImmediate
- **Main script:** order is **not guaranteed** (depends on whether 1ms has passed).
- **Inside an I/O callback:** `setImmediate` **always first** (poll → check comes before timers).

## 6. Blocking the event loop
Long sync work freezes **all** requests, not just the current one.

**Common culprits:**
- Big `JSON.parse` / `JSON.stringify`
- `readFileSync` and other sync APIs in handlers
- Heavy loops, sorting, image processing
- Bad regex on user input (ReDoS)

**Fixes:**
| Fix | When to use |
|---|---|
| Async APIs | Replace any `*Sync` method in request handlers |
| Chunking + `setImmediate` | Medium work that can be split up |
| `worker_threads` | CPU-heavy work inside the same service |
| Job queue (BullMQ, RabbitMQ, SQS) | Reports, exports, video processing at scale |
| Cluster / PM2 | Improves total throughput, but does **not** fix one blocking request |

**Detect it:** monitor **event loop lag** (`perf_hooks.monitorEventLoopDelay`, Datadog, New Relic).

## 7. Interview answer (say it in ~45 seconds)
> Node runs JavaScript on a single thread but delegates I/O to libuv, which uses OS-level async for network calls and a thread pool of 4 threads by default for file system and crypto work. The event loop cycles through phases (timers, poll for I/O callbacks, and check for setImmediate), and between every callback it drains the nextTick queue and then the Promise queue. The main consequence is that CPU-heavy sync code blocks every request, so in production I move that work to worker threads or a job queue and monitor event loop lag.

## 8. Practice questions
<!-- Answer below in your own words -->

### Q1. Why does a single-threaded server handle thousands of concurrent requests well, but fail with CPU-heavy work?

**Answer:**

### Q2. Predict the output and explain each line

```javascript
console.log('A');
setTimeout(() => console.log('B'), 0);
setImmediate(() => console.log('C'));
Promise.resolve().then(() => console.log('D'));
process.nextTick(() => console.log('E'));
console.log('F');
```

**Answer:**

### Q3. Signup API slows down badly under load, but CPU usage is low. Signup uses `bcrypt.hash`. Cause and fix?

**Answer:**