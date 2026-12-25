/* Звуки и музыка. Запускаются только после первого нажатия, как требуют браузеры */
(function (root) {
  'use strict';
  const names = ['angry', 'break', 'click', 'coin', 'coins', 'gem', 'knock', 'magic', 'metal', 'page', 'pour', 'reward', 'tip',
                 'star1', 'star2', 'star3', 'star4', 'star5', 'star6'];
  const volume = { click: 0.35, coin: 0.5, tip: 0.45, pour: 0.5, angry: 0.5, knock: 0.6, star1: 0.45, star2: 0.45, star3: 0.45, star4: 0.45, star5: 0.45 };
  const pool = {};
  let on = true, music = null;
  try { on = localStorage.getItem('findventure.sound') !== 'off'; } catch (e) { /* хранилище закрыто */ }

  for (const n of names) {
    const a = new Audio('audio/' + n + '.mp3');
    a.preload = 'auto';
    pool[n] = [a];
  }
  function play(name) {
    if (!on || !pool[name]) return;
    let a = pool[name].find(x => x.paused || x.ended);
    if (!a) {
      if (pool[name].length >= 4) return;
      a = pool[name][0].cloneNode();
      pool[name].push(a);
    }
    a.volume = volume[name] || 0.6;
    a.currentTime = 0;
    a.play().catch(() => {});
  }
  function startMusic() {
    if (!on) return;
    if (!music) { music = new Audio('audio/music.mp3'); music.loop = true; music.volume = 0.22; }
    music.play().catch(() => {});
  }
  function toggle() {
    on = !on;
    try { localStorage.setItem('findventure.sound', on ? 'on' : 'off'); } catch (e) { /* не страшно */ }
    if (on) startMusic(); else if (music) music.pause();
    return on;
  }
  document.addEventListener('visibilitychange', () => {
    if (!music) return;
    if (document.hidden) music.pause(); else if (on) music.play().catch(() => {});
  });
  root.Sound = { play, startMusic, toggle, isOn: () => on };
})(window);
