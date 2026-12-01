// Answer Q2 on paper FIRST, then run this to check yourself.
// Run it 5-6 times: watch whether B and C ever swap places.
const fs = require('fs');

console.log('--- Part 1: main script ---');
console.log('A: sync');
setTimeout(() => console.log('B: setTimeout 0'), 0);
setImmediate(() => console.log('C: setImmediate'));
Promise.resolve().then(() => console.log('D: promise'));
process.nextTick(() => console.log('E: nextTick'));
console.log('F: sync');

// Part 2 runs later, from INSIDE an I/O callback (the poll phase).
setTimeout(() => {
  fs.readFile(__filename, () => {
    console.log('\n--- Part 2: inside an I/O callback ---');
    setTimeout(() => console.log('timeout'), 0);
    setImmediate(() => console.log('immediate'));
    Promise.resolve().then(() => console.log('promise'));
    process.nextTick(() => console.log('nextTick'));
  });
}, 50);
