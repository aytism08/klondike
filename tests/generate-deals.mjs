import '../js/engine.js';
import { writeFileSync } from 'node:fs';

const { deal, solve } = globalThis.Klondike;
const catalog = { 1: [], 3: [] };
for (const mode of [1, 3]) {
  for (let seed = 1; catalog[mode].length < 160; seed++) {
    if (solve(deal(seed, mode), 2400)) catalog[mode].push(seed);
  }
  console.log(`Draw ${mode}: ${catalog[mode].length} verified deals`);
}
writeFileSync(new URL('../js/deals.js', import.meta.url),
  `// Deterministic deals verified by tests/generate-deals.mjs.\nglobalThis.SolvableDeals = ${JSON.stringify(catalog)};\n`);
