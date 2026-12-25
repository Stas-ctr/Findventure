/* Правила игры без интерфейса: деньги, спрос, события, значки, советы.
   Файл работает и в браузере, и в Node (см. tests/economy.test.js). */
(function (root) {
  'use strict';

  const DAYS = 5;
  const RENT = 200;
  const START_CASH = 60;
  const THIRD_STAR = 100; // сколько монет должно остаться после аренды для третьей звезды
  const DEFECT_CHANCE = 1 / 3;
  const LOAN = { sum: 30, back: 39 };

  // good: цена порции на проверенной траве, cheap: на сомнительной
  const POTIONS = {
    red:    { name: 'Живчик', short: 'Живчик', price: 10, good: 5, cheap: 3 },
    green:  { name: 'Вечный понедельник', short: 'Понедельник', price: 10, good: 5, cheap: 3 },
    night:  { name: 'На этот раз повезёт', short: 'Повезёт', price: 14, good: 7, cheap: 4 },
    violet: { name: 'Громила', short: 'Громила', price: 18, good: 9, cheap: 5 }
  };

  // demand: сколько порций каждого зелья могут заказать (от и до)
  // gap: пауза между гостями, patience: сколько гость ждёт, секунды
  const DAY_PLAN = [
    { demand: { red: [3, 4], green: [2, 3] },                                   gap: 2.6, patience: 12 },
    { demand: { red: [3, 5], green: [3, 4] },                                   gap: 2.2, patience: 10.5 },
    { demand: { red: [2, 4], green: [3, 4], night: [2, 4] },                    gap: 1.9, patience: 9.5 },
    { demand: { red: [2, 4], green: [2, 3], night: [2, 4], violet: [2, 3] },    gap: 1.8, patience: 9 },
    { demand: { red: [3, 4], green: [2, 4], night: [3, 4], violet: [3, 4] },    gap: 1.6, patience: 8 }
  ];

  const MISSIONS = [
    { text: 'Обслужи 5 гостей',               done: d => d.served >= 5 },
    { text: 'Обслужи 6 гостей подряд',        done: d => d.bestStreak >= 6 },
    { text: 'Выбрось не больше 2 порций',     done: d => d.wasted <= 2 && d.served > 0 },
    { text: 'Ни одного бракованного зелья',   done: d => d.defects === 0 && d.served > 0 },
    { text: 'Обслужи 10 гостей подряд',       done: d => d.bestStreak >= 10 }
  ];

  const CHEST = [5, 10, 20];

  const int = (rng, a, b) => a + Math.floor(rng() * (b - a + 1));
  function shuffle(list, rng) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function newGame(rng) {
    const offersRepair = rng() < 0.5;
    return {
      day: 0, cash: START_CASH, rent: 0, cushion: 0, debt: 0,
      score: 0, streak: 0, bestStreak: 0, repaired: false, sign: false, fewer: 0,
      // события ночей: выбор, поломка, выбор-ловушка, случайность
      nights: [
        offersRepair ? 'repair' : 'sign',
        offersRepair || rng() < 0.5 ? 'cauldron' : 'window',
        rng() < 0.5 ? 'invest' : 'phishing',
        ['roof', 'illness', 'gift'][int(rng, 0, 2)]
      ],
      total: { served: 0, lost: 0, defects: 0, refunds: 0, wasted: 0, wasteCost: 0, income: 0,
               interest: 0, loans: 0, scam: 0, resisted: 0, cushionSaved: 0, perfectDays: 0, rentEarly: false },
      today: null
    };
  }

  function newDay(g, rng) {
    const plan = DAY_PLAN[g.day];
    let orders = [];
    for (const id in plan.demand) {
      const n = int(rng, plan.demand[id][0], plan.demand[id][1]);
      for (let i = 0; i < n; i++) orders.push(id);
    }
    orders = shuffle(orders, rng);
    // после брака часть гостей не возвращается, но лавка не пустеет совсем
    orders.splice(0, Math.min(g.fewer, 3));
    g.fewer = 0;
    g.today = { orders, guests: orders.length, stock: {}, spent: 0, income: 0, tips: 0, refunds: 0, served: 0, lost: 0,
                defects: 0, wasted: 0, wasteCost: 0, bestStreak: 0, chest: 0, repaid: 0 };
    for (const id in plan.demand) g.today.stock[id] = { good: 0, cheap: 0 };
    return g.today;
  }

  function basketCost(basket) {
    let sum = 0;
    for (const id in basket) sum += basket[id].qty * POTIONS[id][basket[id].kind];
    return sum;
  }

  function buy(g, basket) {
    const cost = basketCost(basket);
    if (cost > g.cash) return false;
    g.cash -= cost;
    g.today.spent += cost;
    for (const id in basket) g.today.stock[id][basket[id].kind] += basket[id].qty;
    return true;
  }

  const inStock = (g, id) => g.today.stock[id].good + g.today.stock[id].cheap;
  const multiplier = streak => (streak >= 10 ? 3 : streak >= 6 ? 2 : streak >= 3 ? 1.5 : 1);

  // patience: доля оставшегося терпения гостя, 0..1
  function serve(g, id, patience, rng) {
    const s = g.today.stock[id], p = POTIONS[id];
    const kind = s.good > 0 ? 'good' : 'cheap';
    if (s[kind] <= 0) return null;
    s[kind]--;
    if (kind === 'cheap' && rng() < DEFECT_CHANCE) {
      // брак: деньги возвращаем, трава потрачена, серия сгорела
      g.today.defects++; g.today.refunds += p.price; g.streak = 0; g.fewer++;
      return { defect: true };
    }
    const tip = patience > 0.6 ? 2 : 0;
    g.cash += p.price + tip;
    g.today.income += p.price; g.today.tips += tip; g.today.served++;
    g.streak++;
    g.bestStreak = Math.max(g.bestStreak, g.streak);
    g.today.bestStreak = Math.max(g.today.bestStreak, g.streak);
    const points = Math.round((10 + (tip ? 5 : 0)) * multiplier(g.streak));
    g.score += points;
    return { defect: false, coins: p.price + tip, tip, points };
  }

  function loseGuest(g, polite) {
    g.today.lost++;
    if (!polite) g.streak = 0;
  }

  // Закрытие лавки: остатки вянут, долг возвращается сам
  function closeDay(g) {
    const d = g.today, t = g.total;
    for (const id in d.stock) for (const kind of ['good', 'cheap']) {
      d.wasted += d.stock[id][kind];
      d.wasteCost += d.stock[id][kind] * POTIONS[id][kind];
      d.stock[id][kind] = 0;
    }
    if (g.debt > 0) {
      d.repaid = Math.min(g.debt, g.cash);
      g.cash -= d.repaid; g.debt -= d.repaid;
    }
    d.mission = MISSIONS[g.day].done(d);
    if (d.lost === 0 && d.defects === 0 && d.wasted === 0 && d.served > 0) t.perfectDays++;
    for (const k of ['served', 'lost', 'defects', 'refunds', 'wasted', 'wasteCost']) t[k] += d[k];
    t.income += d.income + d.tips;
    return d;
  }

  function openChest(g, rng) {
    const prizes = shuffle(CHEST, rng);
    return { prizes, take(i) { g.cash += prizes[i]; g.today.chest = prizes[i]; g.score += 25; return prizes[i]; } };
  }

  function takeLoan(g) {
    if (g.debt > 0) return false;
    g.cash += LOAN.sum; g.debt = LOAN.back;
    g.total.loans++; g.total.interest += LOAN.back - LOAN.sum;
    return true;
  }

  function save(g, rent, cushion) {
    rent = Math.min(rent, RENT - g.rent);
    if (rent < 0 || cushion < 0 || rent + cushion > g.cash) return false;
    g.cash -= rent + cushion; g.rent += rent; g.cushion += cushion;
    g.score += rent + cushion;
    if (g.rent >= RENT && g.day < DAYS - 1) g.total.rentEarly = true;
    return true;
  }

  function fromCushion(g, sum) {
    const n = Math.min(sum, g.cushion);
    g.cushion -= n; g.cash += n;
    return n;
  }

  // Непредвиденный расход: подушка, потом деньги на травы, потом долг под процент
  function payUnexpected(g, cost) {
    const cushion = Math.min(cost, g.cushion);
    g.cushion -= cushion;
    let left = cost - cushion;
    const cash = Math.min(left, g.cash);
    g.cash -= cash; left -= cash;
    let debt = 0;
    if (left > 0) {
      debt = Math.ceil(left * 1.3);
      g.debt += debt; g.total.loans++; g.total.interest += debt - left;
    }
    g.total.cushionSaved += cushion;
    return { cost, cushion, cash, borrowed: left, debt };
  }

  const COSTS = { repair: 10, sign: 25, invest: 30, cauldron: 30, window: 25, roof: 25, illness: 25, gift: 20 };

  function decide(g, id, yes) {
    const cost = COSTS[id];
    if (id === 'phishing') {
      if (!yes) { g.total.resisted++; g.score += 50; return { lost: 0 }; }
      const lost = Math.floor(g.cash / 2) + Math.floor(g.cushion / 2);
      g.cash -= Math.floor(g.cash / 2); g.cushion -= Math.floor(g.cushion / 2);
      g.total.scam += lost;
      return { lost };
    }
    if (!yes) {
      if (id === 'invest') { g.total.resisted++; g.score += 50; }
      if (id === 'sign') g.score += 25;
      return { lost: 0 };
    }
    const fromCash = Math.min(cost, g.cash);
    g.cash -= fromCash; g.cushion -= cost - fromCash;
    if (id === 'repair') { g.repaired = true; g.score += 50; }
    if (id === 'sign') g.sign = true;
    if (id === 'invest') g.total.scam += cost;
    return { lost: cost };
  }
  const canPay = (g, id) => id === 'phishing' || g.cash + g.cushion >= COSTS[id];

  // Последний вечер: аренда из копилки, потом подушка и наличные
  function finish(g) {
    const paid = Math.min(RENT, g.rent + g.cushion + g.cash);
    const left = g.rent + g.cushion + g.cash - paid - g.debt;
    const rentPaid = paid >= RENT;
    const stars = !rentPaid ? 1 : left >= THIRD_STAR ? 3 : 2;
    g.score += stars * 100 + Math.max(0, left);
    const t = g.total;
    const badges = {
      rent: rentPaid,
      early: t.rentEarly,
      nodebt: t.loans === 0,
      cushion: t.cushionSaved > 0,
      quality: t.defects === 0,
      scam: t.resisted > 0,
      streak: g.bestStreak >= 12,
      exact: t.perfectDays > 0
    };
    return { rentPaid, short: RENT - paid, left, stars, badges, score: g.score,
             rank: stars === 3 ? 'Казначей гильдии' : stars === 2 ? 'Хозяин лавки' : 'Подмастерье' };
  }

  // Месячный бюджет для калькулятора в финале
  function budget(income, must) {
    const free = income - must;
    if (!(income > 0) || must < 0 || free < 0) return null;
    const cushion = Math.round(Math.min(free, income * 0.1));
    const goal = Math.round(Math.min(free - cushion, income * 0.1));
    const target = must * 3;
    return { must, cushion, goal, fun: free - cushion - goal, target,
             months: cushion > 0 && target > 0 ? Math.ceil(target / cushion) : 0 };
  }

  const api = { DAYS, RENT, THIRD_STAR, START_CASH, LOAN, POTIONS, DAY_PLAN, MISSIONS, COSTS, newGame, newDay, basketCost, buy, inStock,
                multiplier, serve, loseGuest, closeDay, openChest, takeLoan, save, fromCushion, payUnexpected, decide, canPay,
                finish, budget };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Economy = api;
})(typeof window !== 'undefined' ? window : globalThis);
