/* Интерфейс и игровой цикл: утро (закупка), день (гости), вечер (итог и копилки), ночь (событие) */
(function () {
  'use strict';
  const E = window.Economy, T = window.Texts, S = window.Sound;
  const $ = id => document.getElementById(id);
  const rnd = Math.random;
  const pick = list => list[Math.floor(rnd() * list.length)];
  const plural = (n, one, few, many) => {
    const a = Math.abs(n) % 100, b = a % 10;
    return a > 10 && a < 20 ? many : b === 1 ? one : b > 1 && b < 5 ? few : many;
  };
  const coins = n => `${n} ${plural(n, 'монета', 'монеты', 'монет')}`;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const pic = (name, cls) => `<img src="img/${name}.webp" alt="" class="${cls || ''}">`;
  const SLOTS = 3, POUR = 0.55;

  let g = null;      // состояние партии (js/economy.js)
  let shift = null;  // текущая смена: гости, таймер, налив

  /* ---------- Верхняя панель ---------- */
  function hud() {
    $('cash').textContent = g ? g.cash : E.START_CASH;
    $('score').textContent = g ? g.score : 0;
    const rent = g ? g.rent : 0;
    $('rentText').textContent = `${rent}/${E.RENT}`;
    $('rentBar').style.width = Math.min(100, rent / E.RENT * 100) + '%';
    $('dayText').textContent = `День ${g ? Math.min(g.day + 1, E.DAYS) : 1} из ${E.DAYS}`;
    $('mission').textContent = g ? 'Задание: ' + E.MISSIONS[Math.min(g.day, E.DAYS - 1)].text.toLowerCase() : '';
    $('sign').hidden = !(g && g.sign);
  }
  function bump(id) {
    const el = $(id);
    el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
  }

  /* ---------- Окна ---------- */
  // Показывает окно и ждёт нажатия на кнопку с data-act
  function show(html, setup) {
    const panel = $('panel');
    panel.innerHTML = `<div class="sheet">${html}</div>`;
    $('overlay').hidden = false;
    panel.scrollTop = 0;
    panel.classList.remove('in'); void panel.offsetWidth; panel.classList.add('in');
    const h = panel.querySelector('h1,h2');
    if (h) panel.setAttribute('aria-label', h.textContent);
    panel.focus({ preventScroll: true });
    if (setup) setup(panel);
    return new Promise(done => {
      panel.onclick = ev => {
        const b = ev.target.closest('[data-act]');
        if (!b || b.disabled) return;
        S.play('click');
        done(b.dataset.act);
      };
    });
  }
  const hide = () => { $('overlay').hidden = true; $('panel').onclick = null; };
  const button = (act, text, cls) => `<button type="button" data-act="${act}" class="btn ${cls || ''}">${text}</button>`;

  /* ---------- Старт ---------- */
  function best() { try { return +localStorage.getItem('findventure.best') || 0; } catch (e) { return 0; } }

  async function start() {
    $('bottles').innerHTML = '';
    $('dayline').classList.add('off');
    hud();
    const record = best();
    await show(`
      <div class="cover">${pic('guest-girl')}${pic('guest-morven', 'mid')}${pic('guest-smith')}</div>
      <h1>Findventure</h1>
      <p class="lead">Пять дней в лавке зелий. Удержи её на плаву и научись держать на плаву свой кошелёк.</p>
      <ol class="steps">
        <li>${pic('icon-bag')}<span>Утром закупи травы по спросу</span></li>
        <li>${pic('potion-red')}<span>Днём успей обслужить гостей</span></li>
        <li>${pic('chest')}<span>Вечером отложи на аренду и на беду</span></li>
      </ol>
      ${button('go', 'Открыть лавку', 'main')}
      ${record ? `<p class="small">Твой рекорд: ${record}</p>` : ''}`);
    S.startMusic();
    g = E.newGame(rnd);
    run();
  }

  async function run() {
    $('dayline').classList.remove('off');
    for (g.day = 0; g.day < E.DAYS; g.day++) {
      E.newDay(g, rnd);
      hud();
      await market();
      await serveDay();
      await evening();
      if (g.day < E.DAYS - 1) { await savings(); await night(); }
    }
    g.day = E.DAYS - 1;
    await final();
  }

  /* ---------- Утро: закупка ---------- */
  const averageNeed = day => {
    let sum = 0;
    const demand = E.DAY_PLAN[day].demand;
    for (const id in demand) sum += (demand[id][0] + demand[id][1]) / 2 * E.POTIONS[id].good;
    return Math.round(sum);
  };

  async function market() {
    const demand = E.DAY_PLAN[g.day].demand, basket = {};
    for (const id in demand) basket[id] = { qty: 0, kind: 'good' };
    const lostGuests = g.day > 0 ? prevDefects : 0;

    const row = id => {
      const p = E.POTIONS[id], [a, b] = demand[id];
      return `<div class="herb" data-id="${id}">
        ${pic('potion-' + id)}
        <div class="about"><b>${p.name}</b><span><i>Закажут ${a}–${b},</i> <i>цена ${p.price}</i></span></div>
        <div class="step"><button type="button" data-add="-1" aria-label="Меньше: ${p.name}">−</button><output>0</output><button type="button" data-add="1" aria-label="Больше: ${p.name}">+</button></div>
        <div class="kinds" role="group" aria-label="Качество травы">
          <button type="button" data-kind="good" aria-pressed="true"><span>Проверенная</span> <b>${pic('coin')}${p.good}</b></button>
          <button type="button" data-kind="cheap" aria-pressed="false"><span>Сомнительная</span> <b>${pic('coin')}${p.cheap}</b></button>
        </div></div>`;
    };

    const act = show(`
      <h2>Утро. Закупка трав</h2>
      <p>${T.marketHints[g.day]}</p>
      ${lostGuests ? `<p class="warn">После вчерашнего брака не ${plural(lostGuests, 'вернётся', 'вернутся', 'вернутся')} ${lostGuests} ${plural(lostGuests, 'гость', 'гостя', 'гостей')}. Закажут меньше, чем обычно.</p>` : ''}
      <div class="herbs">${Object.keys(demand).map(row).join('')}</div>
      <div class="help" id="help"></div>
      <div class="foot"><p class="sum" id="sum" role="status"></p>${button('open', 'Открыть лавку', 'main')}</div>`, panel => {
      const refresh = () => {
        const cost = E.basketCost(basket), left = g.cash - cost;
        let qty = 0;
        panel.querySelectorAll('.herb').forEach(el => {
          const id = el.dataset.id, x = basket[id];
          qty += x.qty;
          el.querySelector('output').textContent = x.qty;
          el.querySelectorAll('[data-kind]').forEach(b => b.setAttribute('aria-pressed', b.dataset.kind === x.kind));
          el.querySelector('[data-add="-1"]').disabled = x.qty === 0;
          el.querySelector('[data-add="1"]').disabled = E.POTIONS[id][x.kind] > left || x.qty >= 9;
        });
        $('sum').innerHTML = `Травы: <b>${cost}</b>. Останется: <b>${left}</b>`;
        panel.querySelector('[data-act="open"]').textContent = qty ? 'Открыть лавку' : 'Открыть с пустыми полками';
        $('help').innerHTML =
          (g.cushion > 0 ? `<button type="button" class="btn slim" data-help="cushion">Взять ${Math.min(10, g.cushion)} из подушки (там ${g.cushion})</button>` : '') +
          (g.debt === 0 && g.cash < 20 ? `<button type="button" class="btn slim" data-help="loan">Занять ${E.LOAN.sum} у Морвена, вечером вернуть ${E.LOAN.back}</button>` : '') +
          (g.debt > 0 ? `<p class="warn">Долг: ${coins(g.debt)}. Вечером заберут из выручки.</p>` : '');
        hud();
      };
      panel.addEventListener('click', panel._market = ev => {
        const b = ev.target.closest('button');
        if (!b || b.disabled) return;
        const el = b.closest('.herb'), x = el && basket[el.dataset.id];
        if (b.dataset.add) { x.qty += +b.dataset.add; S.play('knock'); }
        else if (b.dataset.kind) {
          x.kind = b.dataset.kind; S.play('click');
          // проверенная трава дороже: лишнее, на что не хватает монет, убираем
          while (x.qty > 0 && E.basketCost(basket) > g.cash) x.qty--;
        }
        else if (b.dataset.help === 'cushion') { E.fromCushion(g, 10); S.play('coin'); }
        else if (b.dataset.help === 'loan') { E.takeLoan(g); S.play('coins'); }
        else return;
        refresh();
      });
      refresh();
    });
    await act;
    $('panel').removeEventListener('click', $('panel')._market);
    E.buy(g, basket);
    S.play('metal');
    hud(); hide();
  }
  let prevDefects = 0;

  /* ---------- День: гости ---------- */
  function drawBottles() {
    $('bottles').innerHTML = Object.keys(g.today.stock).map((id, i) => `
      <button type="button" class="bottle" data-id="${id}">
        <span class="fill"></span>${pic('potion-' + id)}
        <b class="count"></b><span class="name"><span class="long">${E.POTIONS[id].name}</span><span class="short">${E.POTIONS[id].short}</span></span><kbd>${i + 1}</kbd>
      </button>`).join('');
    countBottles();
  }
  function countBottles() {
    document.querySelectorAll('.bottle').forEach(b => {
      const n = E.inStock(g, b.dataset.id), old = b.querySelector('.count').textContent;
      b.querySelector('.count').textContent = n || 'нет';
      b.classList.toggle('empty', n === 0);
      b.setAttribute('aria-label', `${E.POTIONS[b.dataset.id].name}, осталось ${n}`);
      if (old && old !== String(n || 'нет')) { b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump'); }
    });
  }

  function serveDay() {
    const plan = E.DAY_PLAN[g.day], orders = g.today.orders.slice();
    drawBottles();
    $('guests').innerHTML = '';
    return new Promise(done => {
      shift = { orders, plan, guests: [], slots: Array(SLOTS).fill(null), time: 0, nextIn: 0.3, pour: null, queued: null,
                limit: orders.length * plan.gap + plan.patience, frozen: g.day === 0, last: 0, faces: [], done };
      if (g.day === 0) tip('Нажми на зелье, которое просит гость');
      streakBadge();
      requestAnimationFrame(tick);
    });
  }

  function tick(now) {
    const s = shift;
    if (!s) return;
    const dt = s.last ? Math.min(0.05, (now - s.last) / 1000) : 0;
    s.last = now;

    // пока новичок не обслужил первого гостя, время стоит
    if (!(s.frozen && s.guests.some(x => x.state === 'wait'))) {
      s.time += dt;
      s.nextIn -= dt;
      const slot = [1, 0, 2].find(i => !s.slots[i]);
      if (s.nextIn <= 0 && s.orders.length && slot !== undefined) { arrive(s.orders.shift(), slot); s.nextIn = s.plan.gap; }
      for (const x of s.guests) if (x.state === 'wait' && !x.reserved) {
        x.left -= dt;
        const part = Math.max(0, x.left / s.plan.patience);
        x.bar.style.width = part * 100 + '%';
        x.bar.style.background = part > 0.6 ? 'var(--green)' : part > 0.3 ? 'var(--gold)' : 'var(--red)';
        x.el.classList.toggle('worried', part < 0.3);
        if (x.left <= 0) { E.loseGuest(g, false); S.play('angry'); leave(x, 'angry', pick(T.left)); streakBadge(); }
      }
    }
    if (s.pour) {
      s.pour.t += dt;
      s.pour.fill.style.height = Math.min(1, s.pour.t / POUR) * 100 + '%';
      if (s.pour.t >= POUR) handOver();
    }
    $('timeBar').style.width = Math.max(0, 1 - s.time / s.limit) * 100 + '%';

    const busy = s.guests.some(x => x.state !== 'gone');
    if (s.time >= s.limit) {
      for (; s.orders.length; s.orders.shift()) E.loseGuest(g, false);
      for (const x of s.guests) if (x.state === 'wait' && !x.reserved) { E.loseGuest(g, false); leave(x, 'angry', pick(T.left)); }
    }
    if (!s.orders.length && !busy) { const end = s.done; shift = null; tip(''); streakBadge(); setTimeout(end, 250); return; }
    requestAnimationFrame(tick);
  }

  function arrive(order, slot) {
    const s = shift;
    if (!s.faces.length) s.faces = T.guests.slice().sort(() => rnd() - 0.5);
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'guest walk';
    el.setAttribute('aria-label', `Гость просит: ${E.POTIONS[order].name}`);
    el.innerHTML = `<span class="bubble">${pic('potion-' + order)}<span class="bar"><i></i></span></span>${pic('guest-' + s.faces.pop(), 'body')}`;
    $('guests').append(el);
    const x = { el, order, slot, left: s.plan.patience, state: 'come', bar: el.querySelector('.bar i') };
    s.guests.push(x); s.slots[slot] = x;
    el.onclick = () => tap(order, x);
    void el.offsetWidth;
    el.style.left = (slot + 0.5) / SLOTS * 100 + '%';
    setTimeout(() => { if (x.state === 'come') { x.state = 'wait'; el.classList.remove('walk'); el.classList.add('ready'); S.play('knock'); } }, 600);
  }

  function say(x, text) {
    const b = document.createElement('span');
    b.className = 'say'; b.textContent = text;
    x.el.append(b);
  }

  function leave(x, mood, text) {
    x.state = 'leave';
    shift.slots[x.slot] = null;
    x.el.classList.remove('ready', 'worried');
    x.el.classList.add('served');
    x.el.insertAdjacentHTML('beforeend', pic('emote-' + mood, 'mood'));
    say(x, text);
    const s = shift;
    setTimeout(() => { x.el.classList.add('walk', 'out'); x.el.style.left = '-25%'; }, 750);
    setTimeout(() => { x.el.remove(); x.state = 'gone'; s.guests = s.guests.filter(y => y !== x); }, 1400);
  }

  // Нажатие на бутылку или на самого гостя
  function tap(id, guest) {
    const s = shift;
    if (!s) return;
    if (s.pour) { s.queued = { id, guest }; return; }
    const x = guest && guest.state === 'wait' ? guest
      : s.guests.filter(y => y.state === 'wait' && y.order === id).sort((a, b) => a.left - b.left)[0];
    if (!x) {
      if (guest || s.guests.some(y => y.state === 'come' && y.order === id)) return;
      if (s.guests.some(y => y.state === 'wait')) { g.streak = 0; S.play('angry'); float('Этого никто не просил', $('counter'), 'bad'); streakBadge(); }
      return;
    }
    if (!E.inStock(g, x.order)) {
      E.loseGuest(g, true);
      S.play('knock');
      leave(x, 'think', pick(T.sorry));
      s.frozen = false;
      return;
    }
    const b = document.querySelector(`.bottle[data-id="${x.order}"]`);
    x.reserved = true;
    b.classList.add('pouring');
    s.pour = { x, t: 0, fill: b.querySelector('.fill'), b };
    S.play('pour');
  }

  function handOver() {
    const s = shift, { x, b, fill } = s.pour;
    b.classList.remove('pouring'); fill.style.height = '0';
    s.pour = null; s.frozen = false;
    const before = E.multiplier(g.streak);
    const r = E.serve(g, x.order, x.left / s.plan.patience, rnd);
    countBottles();
    if (r.defect) {
      S.play('break');
      leave(x, 'angry', pick(T.defect));
      float('Брак! Деньги вернули', x.el, 'bad');
      tip('Сомнительная трава подвела.' + (g.day < E.DAYS - 1 ? ' Завтра этот гость не придёт.' : ' Монеты за зелье вернули.'));
    } else {
      S.play('star' + Math.min(6, Math.ceil(g.streak / 2)));
      S.play(r.tip ? 'tip' : 'coin');
      leave(x, r.tip ? 'love' : 'happy', pick(T.served));
      float(`+${r.coins}${r.tip ? ' с чаевыми' : ''}`, x.el, 'good');
      flyCoins(x.el, r.tip ? 4 : 3);
      if (g.day === 0 && g.today.served === 1) tip('Успеешь быстро, получишь чаевые. Обслуживай подряд, и очки растут');
      else if (g.today.served === 4) tip('');
      if (E.multiplier(g.streak) > before) { S.play('magic'); float(`Серия! Очки ×${E.multiplier(g.streak)}`.replace('.', ','), $('counter'), 'gold'); }
    }
    hud(); streakBadge();
    if (s.queued) { const q = s.queued; s.queued = null; tap(q.id, q.guest); }
  }

  function streakBadge() {
    const el = $('streak'), m = E.multiplier(g.streak);
    el.classList.toggle('show', g.streak >= 2 && !!shift);
    el.innerHTML = `Подряд: ${g.streak}${m > 1 ? `<b>×${String(m).replace('.', ',')}</b>` : ''}`;
  }

  function tip(text) { $('tip').hidden = !text; $('tip').textContent = text; }

  /* ---------- Мелкие эффекты ---------- */
  function place(el, over) {
    const a = over.getBoundingClientRect(), b = $('game').getBoundingClientRect();
    return [a.left - b.left + a.width / 2, a.top - b.top + Math.min(a.height / 2, 90)];
  }
  function float(text, over, cls) {
    const el = document.createElement('div'), [x, y] = place(el, over);
    el.className = 'float ' + cls; el.textContent = text;
    $('fx').append(el);
    const half = el.offsetWidth / 2 + 8, w = $('game').clientWidth;
    el.style.left = Math.max(half, Math.min(w - half, x)) + 'px'; el.style.top = y + 'px';
    setTimeout(() => el.remove(), 1300);
  }
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  function flyCoins(from, n) {
    if (calm.matches) return bump('cash');
    const [x, y] = place(null, from), [tx, ty] = place(null, $('cash'));
    for (let i = 0; i < n; i++) {
      const c = document.createElement('img');
      c.src = 'img/coin.webp'; c.className = 'fly'; c.alt = '';
      $('fx').append(c);
      const dx = (rnd() - 0.5) * 90;
      c.animate([
        { transform: `translate(${x}px,${y}px) scale(.6)` },
        { transform: `translate(${x + dx}px,${y - 50 - rnd() * 40}px) scale(1)`, offset: 0.35, easing: 'ease-in' },
        { transform: `translate(${tx}px,${ty}px) scale(.6)` }
      ], { duration: 650 + i * 70, easing: 'ease-out' }).onfinish = () => { c.remove(); if (i === n - 1) bump('cash'); };
    }
  }
  function confetti() {
    if (calm.matches) return;
    const w = $('game').clientWidth, h = $('game').clientHeight;
    for (let i = 0; i < 46; i++) {
      const c = document.createElement('i');
      c.className = 'conf'; c.style.background = pick(['#f9b916', '#8dda76', '#e2574c', '#9a4fd0', '#f4e3bd']);
      $('fx').append(c);
      const x = rnd() * w;
      c.animate([{ transform: `translate(${x}px,-20px) rotate(0)` }, { transform: `translate(${x + (rnd() - 0.5) * 160}px,${h + 20}px) rotate(${rnd() * 900}deg)` }],
        { duration: 1800 + rnd() * 1600, delay: rnd() * 500, fill: 'backwards' }).onfinish = () => c.remove();
    }
  }

  /* ---------- Вечер: итог дня ---------- */
  async function evening() {
    const d = E.closeDay(g);
    prevDefects = Math.min(g.fewer, 3);
    hud();
    S.play('page');
    const line = (name, n, note) => `<tr><th>${name}${note ? `<small>${note}</small>` : ''}</th><td class="${n < 0 ? 'minus' : 'plus'}">${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}</td></tr>`;
    const profit = d.income + d.tips - d.spent;
    await show(`
      <h2>Вечер. Итог дня</h2>
      <table class="bill">
        ${line('Продажи', d.income, `${d.served} ${plural(d.served, 'гость', 'гостя', 'гостей')} из ${d.guests}`)}
        ${line('Чаевые за скорость', d.tips)}
        ${line('Травы', -d.spent, d.wasted ? `выброшено на ${d.wasteCost}` : d.spent ? 'всё пошло в дело' : '')}
        <tr class="total"><th>Прибыль</th><td class="${profit < 0 ? 'minus' : 'plus'}">${profit > 0 ? '+' : profit < 0 ? '−' : ''}${Math.abs(profit)}</td></tr>
        ${d.repaid ? line('Возврат долга', -d.repaid) : ''}
      </table>
      ${d.defects ? `<p class="warn">Брак: ${d.defects} ${plural(d.defects, 'зелье', 'зелья', 'зелий')}. Монеты пришлось вернуть, мимо кассы прошло ${d.refunds}.</p>` : ''}
      <p class="task ${d.mission ? 'ok' : ''}">${pic('notice')}<span>${E.MISSIONS[g.day].text}: ${d.mission ? 'выполнено. Тебя ждёт сундук' : g.day < E.DAYS - 1 ? 'не вышло. Завтра будет новое задание' : 'не вышло'}</span></p>
      ${button('next', d.mission ? 'Выбрать сундук' : 'Дальше', 'main')}`);
    if (d.mission) await chest();
  }

  async function chest() {
    const box = E.openChest(g, rnd);
    const act = await show(`
      <h2>Награда за задание</h2>
      <p>В сундуках 5, 10 и 20 монет. Открыть можно один.</p>
      <div class="chests">${[0, 1, 2].map(i => `<button type="button" data-act="${i}" aria-label="Сундук ${i + 1}">${pic('chest')}<b></b></button>`).join('')}</div>`);
    const prize = box.take(+act);
    S.play('reward');
    const all = document.querySelectorAll('.chests button');
    all.forEach((b, i) => { b.disabled = true; b.querySelector('b').textContent = box.prizes[i]; b.classList.add(i === +act ? 'won' : 'other'); });
    flyCoins(all[+act], 6);
    hud();
    await wait(300);
    document.querySelector('.sheet').insertAdjacentHTML('beforeend', button('next', `Забрать ${coins(prize)}`, 'main'));
    await new Promise(r => { $('panel').onclick = ev => { if (ev.target.closest('[data-act="next"]')) { S.play('coins'); r(); } }; });
  }

  /* ---------- Вечер: копилки ---------- */
  async function savings() {
    const need = averageNeed(g.day + 1), daysLeft = E.DAYS - 1 - g.day;
    const rentMax = E.RENT - g.rent;
    let rent = 0, cushion = 0;
    await show(`
      <h2>Разложи монеты</h2>
      <p>${rentMax > 0 ? `До аренды не хватает ${rentMax}. ${daysLeft === 1 ? 'Остался один день' : `Осталось ${daysLeft} ${plural(daysLeft, 'день', 'дня', 'дней')}`}, значит, откладывай примерно по ${Math.ceil(rentMax / (daysLeft + 1) / 5) * 5} за вечер.` : 'Копилка на аренду полная. Можно растить подушку.'}</p>
      <label class="jar">${pic('chest')}<span class="jt"><b>Аренда</b><small>в копилке ${g.rent} из ${E.RENT}</small></span><output id="o1">0</output>
        <input type="range" id="r1" min="0" max="${Math.min(g.cash, rentMax)}" step="1" value="0" ${rentMax ? '' : 'disabled'}></label>
      <label class="jar">${pic('icon-bag')}<span class="jt"><b>Подушка</b><small>запас на беду, сейчас&nbsp;${g.cushion}</small></span><output id="o2">0</output>
        <input type="range" id="r2" min="0" max="${g.cash}" step="1" value="0"></label>
      <p class="sum" id="rest" role="status"></p>
      ${button('ok', 'Закрыть лавку на ночь', 'main')}`, panel => {
      const a = panel.querySelector('#r1'), b = panel.querySelector('#r2');
      const refresh = () => {
        const rest = g.cash - rent - cushion;
        $('o1').textContent = '+' + rent; $('o2').textContent = '+' + cushion;
        for (const r of [a, b]) r.style.setProperty('--p', (+r.max ? r.value / r.max * 100 : 0) + '%');
        $('rest').innerHTML = `На травы останется <b>${rest}</b>, нужно около ${need}.` + (rest < need * 0.8 ? ' <span class="minus">Маловато.</span>' : '');
      };
      a.oninput = () => { rent = Math.min(+a.value, g.cash - cushion); a.value = rent; refresh(); };
      b.oninput = () => { cushion = Math.min(+b.value, g.cash - rent); b.value = cushion; refresh(); };
      refresh();
    });
    E.save(g, rent, cushion);
    if (rent + cushion) S.play('coins');
    hud();
  }

  /* ---------- Ночь: событие ---------- */
  async function night() {
    let id = g.nights[g.day];
    if (id === 'cauldron' && g.repaired) id = 'cauldronOk';
    const ev = T.nights[id];
    const card = (text, buttons, extra) => `
      <div class="event">${pic(ev.who, 'who')}<div><p class="from">${ev.name}</p><h2>${ev.title}</h2></div></div>
      <p class="speech">${text}</p>${extra || ''}<div class="row">${buttons}</div>`;

    if (ev.choice) {
      const can = E.canPay(g, id);
      const act = await show(card(ev.text, button('no', ev.no, 'main') + `<button type="button" data-act="yes" class="btn main" ${can ? '' : 'disabled'}>${ev.yes}</button>`,
        `<p class="small">Наличные: ${g.cash}. Подушка: ${g.cushion}.${can ? '' : ' На это не хватает.'}</p>`));
      const r = E.decide(g, id, act === 'yes');
      const bad = r.lost && (id === 'invest' || id === 'phishing');
      S.play(bad ? 'break' : act === 'yes' ? 'coins' : 'gem');
      hud();
      await show(card(act === 'yes' ? ev.onYes : ev.onNo, button('next', 'Встретить утро', 'main'), r.lost ? `<p class="cost">−${coins(r.lost)}</p>` : ''));
    } else if (id === 'gift' || id === 'cauldronOk') {
      if (id === 'gift') g.cash += E.COSTS.gift;
      S.play('reward'); hud();
      await show(card(ev.text, button('next', 'Встретить утро', 'main'), id === 'gift' ? `<p class="cost good">+${coins(E.COSTS.gift)}</p>` : ''));
    } else {
      S.play('break');
      const p = E.payUnexpected(g, E.COSTS[id]);
      hud();
      const parts = [];
      if (p.cushion) parts.push(`из подушки ${p.cushion}`);
      if (p.cash) parts.push(`из денег на травы ${p.cash}`);
      if (p.borrowed) parts.push(`в долг ${p.borrowed}, вернуть придётся ${p.debt}`);
      const moral = p.borrowed ? 'Без запаса любая беда превращается в долг.' : p.cash === 0 ? 'Подушка закрыла всё. Завтрашняя закупка не пострадала.' : p.cushion ? 'Подушка смягчила удар, но не до конца.' : 'Подушки не было, поэтому завтра трав будет меньше.';
      await show(card(ev.text, button('next', 'Встретить утро', 'main'), `<p class="cost">−${coins(p.cost)}</p><p>Заплачено: ${parts.join(', ')}. ${moral}</p>`));
    }
  }

  /* ---------- Финал ---------- */
  async function final() {
    const r = E.finish(g), old = best(), record = r.score > old;
    if (record) try { localStorage.setItem('findventure.best', r.score); } catch (e) { /* без рекорда */ }
    hud();
    S.play(r.rentPaid ? 'reward' : 'page');
    if (r.rentPaid) confetti();
    const got = Object.values(r.badges).filter(Boolean).length;
    const advice = T.advice.filter(a => a.on(g.total)).slice(0, 3);
    const html = `
      <p class="from">${r.rank}</p>
      <h2>${r.rentPaid ? 'Лавка остаётся за тобой' : 'На аренду не хватило ' + r.short}</h2>
      <div class="stars" role="img" aria-label="Звёзд: ${r.stars} из 3">${[1, 2, 3].map(i => pic('star', i <= r.stars ? 'on' : 'no')).join('')}</div>
      <p>${r.stars === 3 ? `После аренды осталось ${coins(r.left)}. С таким запасом не страшен даже котёл.`
         : r.rentPaid ? (r.left >= 0 ? `После аренды осталось ${coins(r.left)}. Для третьей звезды нужно ${E.THIRD_STAR}.` : `Аренда уплачена, но остался долг: ${coins(-r.left)}. Для третьей звезды нужно ${E.THIRD_STAR} монет запаса.`)
         : 'Хозяин дома дал ещё неделю. Посмотри, куда ушли монеты, и попробуй снова.'}</p>
      <div class="score"><span>Очки<b>${r.score}</b></span><span>${record ? 'Новый рекорд' : 'Рекорд'}<b>${Math.max(r.score, old)}</b></span><span>Гостей<b>${g.total.served}</b></span></div>
      <h3>Что взять с собой в жизнь</h3>
      <ul class="advice">${advice.map(a => `<li><b>${a.game(g.total)}</b> ${a.life}</li>`).join('')}</ul>
      <h3>Достижения: ${got} из ${Object.keys(r.badges).length}</h3>
      <div class="badges">${Object.entries(T.badges).map(([id, [img, name, how]]) =>
        `<div class="${r.badges[id] ? 'got' : ''}">${pic(img)}<b>${name}</b><small>${r.badges[id] ? 'Получено' : how}</small></div>`).join('')}</div>
      <div class="row">${button('budget', 'Посчитать свой бюджет', 'main')}${button('again', 'Сыграть ещё раз')}${button('share', 'Поделиться')}</div>
      <p class="small credit">Анимации сделаны с помощью ИИ-ассистента Claude.</p>`;
    for (;;) {
      const act = await show(html);
      if (act === 'again') { g = null; prevDefects = 0; return start(); }
      if (act === 'budget') await budget();
      if (act === 'share') await share(r);
    }
  }

  async function share(r) {
    const text = `Findventure: ${r.score} очков, ${r.stars} из 3 звёзд. Удержишь лавку зелий пять дней?`;
    const url = location.protocol.startsWith('http') ? location.origin + location.pathname : '';
    let msg = 'Результат скопирован.';
    try {
      if (navigator.share) { await navigator.share({ text, url: url || undefined }); msg = ''; }
      else await navigator.clipboard.writeText((text + ' ' + url).trim());
    } catch (e) { msg = e.name === 'AbortError' ? '' : text; }
    if (msg) {
      await show(`<h2>Поделиться</h2><p>${msg}</p>${msg === text ? '<p class="small">Скопируй этот текст вручную.</p>' : ''}${button('back', 'К результатам', 'main')}`);
    }
  }

  // Полезное действие в конце: свой бюджет на месяц. Числа никуда не отправляются
  async function budget() {
    const money = n => n.toLocaleString('ru-RU') + ' ₽';
    await show(`
      <h2>Мой бюджет на месяц</h2>
      <p>Правило лавки: сначала обязательное, потом запас, потом хотелки. Числа остаются на этой странице.</p>
      <div class="fields">
        <label>Приходит за месяц, ₽<input type="number" id="inc" inputmode="numeric" min="0" step="500" value="20000"></label>
        <label>Обязательные траты, ₽<input type="number" id="must" inputmode="numeric" min="0" step="500" value="12000"></label>
      </div>
      <div id="plan" role="status"></div>
      ${button('back', 'К результатам', 'main')}`, () => {
      const refresh = () => {
        const inc = Math.round(+$('inc').value), must = Math.round(+$('must').value), b = E.budget(inc, must);
        if (!b) { $('plan').innerHTML = `<p class="warn">${inc > 0 ? 'Обязательных трат больше, чем денег. Начни с них: что можно сократить или на чём сэкономить?' : 'Впиши, сколько денег приходит за месяц.'}</p>`; return; }
        const row = (name, n, cls) => `<div class="part"><span>${name}</span><b>${money(n)}</b><i class="${cls}" style="width:${Math.max(n ? 2 : 0, n / inc * 100)}%"></i></div>`;
        $('plan').innerHTML = row('Обязательное', b.must, 'a') + row('Подушка', b.cushion, 'b') + row('Цель', b.goal, 'c') + row('На жизнь и хотелки', b.fun, 'd') +
          (b.months ? `<p>Подушка на три месяца обязательных трат: <b>${money(b.target)}</b>. Если откладывать по ${money(b.cushion)}, соберёшь за ${b.months} ${plural(b.months, 'месяц', 'месяца', 'месяцев')}.</p>` : '');
      };
      $('inc').oninput = $('must').oninput = refresh;
      refresh();
    });
  }

  /* ---------- Управление ---------- */
  $('bottles').addEventListener('click', ev => {
    const b = ev.target.closest('.bottle');
    if (b) tap(b.dataset.id);
  });
  addEventListener('keydown', ev => {
    if (!shift || !$('overlay').hidden) return;
    const b = document.querySelectorAll('.bottle')[+ev.key - 1];
    if (b) tap(b.dataset.id);
  });
  const soundIcon = () => { $('sound').setAttribute('aria-pressed', S.isOn()); };
  $('sound').onclick = () => { S.toggle(); soundIcon(); };
  soundIcon();
  start();
})();
