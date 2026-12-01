// Fires real concurrent requests at the server and prints how long each took.
// Usage: node scripts/load-test.js <blocking | worker | signup | signupSync | errors>
const BASE = `http://localhost:${process.env.PORT || 5050}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t0 = performance.now();

async function timed(label, url, options) {
  const start = performance.now();
  try {
    const res = await fetch(BASE + url, options);
    const body = await res.text();
    const took = Math.round(performance.now() - start);
    const finishedAt = Math.round(performance.now() - t0);
    const preview = res.ok ? '' : `  ${body.slice(0, 80)}`;
    console.log(`${label.padEnd(26)} ${res.status}  took ${String(took).padStart(5)}ms  (finished at ${finishedAt}ms)${preview}`);
  } catch (err) {
    console.log(`${label.padEnd(26)} FAILED: ${err.cause?.code || err.message}. Is the server running?`);
  }
}

const json = (body) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});
const user = { email: 'user@shopease.com', password: 'supersecret123' };

const scenarios = {
  // Admin opens the report; 100ms later a normal user hits /health.
  async blocking() {
    const report = timed('sales report (blocking)', '/reports/sales-blocking');
    await sleep(100);
    await Promise.all([report, timed('health check', '/health')]);
  },

  async worker() {
    const report = timed('sales report (worker)', '/reports/sales');
    await sleep(100);
    await Promise.all([report, timed('health check', '/health')]);
  },

  // 8 users sign up at the same moment.
  async signup() {
    await Promise.all(
      Array.from({ length: 8 }, (_, i) => timed(`signup #${i + 1}`, '/auth/signup', json(user)))
    );
  },

  async signupSync() {
    const signups = Array.from({ length: 4 }, (_, i) =>
      timed(`signup-sync #${i + 1}`, '/auth/signup-sync', json(user))
    );
    await sleep(50);
    await Promise.all([...signups, timed('health check', '/health')]);
  },

  // Every error path should return a clean status code, never crash or hang.
  async errors() {
    await timed('invoice found', '/invoices/INV-1001');
    await timed('invoice missing', '/invoices/INV-9999');
    await timed('invoice bad id', '/invoices/..%2F..%2Fsecret');
    await timed('signup short password', '/auth/signup', json({ email: 'a@b.com', password: '123' }));
    await timed('signup malformed JSON', '/auth/signup', json('{"email": '));
    await timed('report invalid orders', '/reports/sales?orders=abc');
    await timed('report worker crash', '/reports/sales?crash=true');
    await timed('order empty items', '/orders', json({ items: [] }));
    await timed('order valid', '/orders', json({ items: ['mouse'] }));
    await timed('unknown route', '/does-not-exist');
  },
};

const name = process.argv[2];
if (!scenarios[name]) {
  console.log(`Usage: node scripts/load-test.js <${Object.keys(scenarios).join(' | ')}>`);
  process.exit(1);
}
console.log(`\n=== Scenario: ${name} ===`);
scenarios[name]();
