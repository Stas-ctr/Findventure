// Запуск: node tests/economy.test.js
const assert = require('assert');
const E = require('../js/economy.js');

function rngFrom(seed) {
  return () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Бот играет партию целиком. skill: доля обслуженных гостей, kind: какую траву берёт
function play(seed, { skill, kind, buyAt, yes, saves }) {
  const rng = rngFrom(seed), g = E.newGame(rng);
  for (g.day = 0; g.day < E.DAYS; g.day++) {
    const d = E.newDay(g, rng), basket = {};
    if (g.cash < 20 && g.cushion) E.fromCushion(g, 30);
    if (g.cash < 20) E.takeLoan(g);
    for (const id in d.stock) {
      const [a, b] = E.DAY_PLAN[g.day].demand[id];
      basket[id] = { kind, qty: Math.round(a + (b - a) * buyAt) };
    }
    while (E.basketCost(basket) > g.cash) {
      const id = Object.keys(basket).sort((x, y) => basket[y].qty - basket[x].qty)[0]; basket[id].qty--;
    }
    assert(E.buy(g, basket));
    for (const id of d.orders) {
      if (!E.inStock(g, id)) E.loseGuest(g, true);
      else if (rng() > skill) E.loseGuest(g, false);
      else E.serve(g, id, rng() < skill ? 0.8 : 0.4, rng);
    }
    E.closeDay(g);
    if (d.mission) E.openChest(g, rng).take(0);
    if (g.day < E.DAYS - 1) {
      const need = 70, spare = Math.max(0, g.cash - need);
      if (saves) { const c = Math.min(spare, Math.max(0, 30 - g.cushion)); E.save(g, Math.min(spare - c, E.RENT - g.rent), c); }
      const ev = g.nights[g.day];
      if (ev === 'gift') g.cash += E.COSTS.gift;
      else if (['repair', 'sign', 'invest', 'phishing'].includes(ev)) E.decide(g, ev, (yes === 'wise' ? ev === 'repair' : yes) && E.canPay(g, ev));
      else if (!(ev === 'cauldron' && g.repaired)) E.payUnexpected(g, E.COSTS[ev]);
    }
    for (const k of ['cash', 'rent', 'cushion', 'debt']) assert(g[k] >= 0 && Number.isInteger(g[k]), k + '=' + g[k]);
  }
  return E.finish(g);
}

function stat(name, o) {
  const n = 3000, stars = [0, 0, 0, 0]; let left = 0;
  for (let i = 0; i < n; i++) { const r = play(i, o); stars[r.stars]++; left += r.left - r.short; }
  const pct = stars.map(x => Math.round(x / n * 100));
  console.log(name.padEnd(34), '1★', pct[1] + '%', ' 2★', pct[2] + '%', ' 3★', pct[3] + '%', ' остаток', Math.round(left / n));
  return pct;
}

const wise   = stat('Планирует, проверенная трава',  { skill: 0.96, kind: 'good',  buyAt: 0.6, yes: 'wise', saves: true });
const slow   = stat('Планирует, но медленный',       { skill: 0.8,  kind: 'good',  buyAt: 0.6, yes: 'wise', saves: true });
const cheap  = stat('Экономит на качестве',          { skill: 0.96, kind: 'cheap', buyAt: 0.6, yes: 'wise', saves: true });
const greedy = stat('Соглашается на всё, не копит',  { skill: 0.9,  kind: 'good',  buyAt: 1,   yes: true,   saves: false });
const worst  = stat('Дешёвое, на всё согласен',      { skill: 0.8,  kind: 'cheap', buyAt: 1,   yes: true,   saves: false });

// Смысл игры: разумные решения должны побеждать
assert(wise[3] > 60, 'разумный игрок обычно берёт три звезды');
assert(cheap[3] < wise[3] / 2, 'дешёвая трава заметно хуже');
assert(greedy[3] < wise[3], 'согласие на всё хуже');
assert(worst[1] > 50, 'плохие решения обычно оставляют без аренды');

const b = E.budget(20000, 12000);
assert.deepStrictEqual([b.cushion, b.goal, b.fun, b.months], [2000, 2000, 4000, 18]);
assert.strictEqual(E.budget(1000, 2000), null);
assert.strictEqual(E.budget(1000, 1000).cushion, 0);
console.log('Все проверки пройдены');
