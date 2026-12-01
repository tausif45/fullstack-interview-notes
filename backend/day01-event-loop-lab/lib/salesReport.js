// Simulates aggregating sales across N orders. This is pure CPU work:
// no I/O, so there is nothing for Node to "wait on" asynchronously.
function computeSalesReport(orderCount) {
  const start = Date.now();
  let revenue = 0;
  let maxOrder = 0;
  const byCategory = [0, 0, 0, 0, 0];

  for (let i = 0; i < orderCount; i++) {
    const amount = ((i * 7919) % 5000) + 100; // deterministic fake order amount
    revenue += amount;
    if (amount > maxOrder) maxOrder = amount;
    byCategory[i % 5] += amount;
  }

  return {
    orders: orderCount,
    revenue,
    averageOrder: Math.round(revenue / orderCount),
    maxOrder,
    byCategory,
    computeMs: Date.now() - start,
  };
}

module.exports = { computeSalesReport };
