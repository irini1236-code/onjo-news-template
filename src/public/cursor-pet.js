/* =========================================================
   온조 (Onjo) — 마우스 커서를 따라다니는 온조 친구 (고객사 설정)
   · 관리자 설정(/admin/settings)에서 '마우스 따라다니는 캐릭터 사용'을 켠 사이트에만 포함된다
   · 데스크톱 포인터((hover: hover) and (pointer: fine))에서만 동작 — 모바일·터치 기기 자동 비표시
   · prefers-reduced-motion: reduce 이면 표시하지 않음
   · 이미지·크기·따라오는 동작은 work/onjo-web(onjo.kr) mascot.js 와 동일한 규칙
   · requestAnimationFrame 1개 루프, transform: translate3d 만 갱신 · pointer-events: none
   ========================================================= */
(function () {
  'use strict';

  var SIZE = 30;          // 표시 크기(px)
  var OFF_X = 13;         // 커서 오른쪽 아래에 살짝 붙어 따라온다
  var OFF_Y = 15;
  var FOLLOW_MS = 105;    // 따라오는 지연(easing) 시간상수
  var EDGE = 4;           // 화면 가장자리 여백

  var pet = document.getElementById('cursorPet');
  if (!pet) return;

  var mqFine = window.matchMedia('(hover: hover) and (pointer: fine)');
  var mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');

  var active = false;   // 기능 켜짐 여부
  var shown = false;    // 커서를 한 번이라도 움직였는지
  var raf = 0;
  var lastT = 0;
  var x = 0, y = 0, tx = 0, ty = 0;
  var svx = 0, tilt = 0, flip = 1, phase = 0;

  function isEnabled() {
    return mqFine.matches && !mqReduce.matches;
  }

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function maxX() { return Math.max(EDGE, window.innerWidth - SIZE - EDGE); }
  function maxY() { return Math.max(EDGE, window.innerHeight - SIZE - EDGE); }

  function schedule() {
    if (raf || !active || !shown) return;
    raf = window.requestAnimationFrame(frame);
  }

  function frame(t) {
    raf = 0;
    if (!active || !shown) return;

    var dt = lastT ? Math.min(48, t - lastT) : 16.7;
    lastT = t;
    phase += dt;

    // 지연 있는 easing 으로 커서 쪽 목표점을 부드럽게 따라간다
    var k = 1 - Math.exp(-dt / FOLLOW_MS);
    var stepX = (tx - x) * k;
    var stepY = (ty - y) * k;
    x = clamp(x + stepX, EDGE, maxX());
    y = clamp(y + stepY, EDGE, maxY());

    // 좌우 이동 속도 → 살짝 기울기, 좌우로 날아가는 방향으로 고개 돌리기
    svx += ((dt > 0 ? stepX / dt : 0) - svx) * Math.min(1, dt / 70); // px/ms
    tilt += (clamp(svx * 6, -10, 10) - tilt) * Math.min(1, dt / 120);
    if (svx < -0.045) flip = -1;
    else if (svx > 0.045) flip = 1;

    // 살짝 떠다니며 날아가는 느낌
    var bobY = Math.sin(phase * 0.0072) * 1.5;
    var rock = Math.sin(phase * 0.0052 + 0.8) * 2.2;

    pet.style.transform =
      'translate3d(' + x.toFixed(2) + 'px,' + (y + bobY).toFixed(2) + 'px,0)' +
      ' rotate(' + (tilt + rock).toFixed(2) + 'deg)' +
      ' scale(' + flip.toFixed(3) + ',1)';

    schedule();
  }

  function onMove(e) {
    if (!active) return;
    tx = clamp(e.clientX + OFF_X, EDGE, maxX());
    ty = clamp(e.clientY + OFF_Y, EDGE, maxY());
    if (!shown) {
      shown = true;
      x = tx;
      y = ty;
      lastT = 0;
      svx = 0;
      tilt = 0;
      flip = 1;
      pet.hidden = false;
      window.requestAnimationFrame(function () {
        if (shown) pet.classList.add('is-on');
      });
    }
    schedule();
  }

  function onLeave() {
    if (!shown) return;
    pet.classList.remove('is-on');
  }

  function onEnter() {
    if (!shown) return;
    pet.classList.add('is-on');
  }

  function onResize() {
    tx = clamp(tx, EDGE, maxX());
    ty = clamp(ty, EDGE, maxY());
    x = clamp(x, EDGE, maxX());
    y = clamp(y, EDGE, maxY());
  }

  function enable() {
    if (active) return;
    active = true;
    window.addEventListener('mousemove', onMove, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });
    document.addEventListener('mouseleave', onLeave);
    document.addEventListener('mouseenter', onEnter);
  }

  function disable() {
    if (!active) return;
    active = false;
    if (raf) { window.cancelAnimationFrame(raf); raf = 0; }
    window.removeEventListener('mousemove', onMove);
    window.removeEventListener('resize', onResize);
    document.removeEventListener('mouseleave', onLeave);
    document.removeEventListener('mouseenter', onEnter);
    pet.classList.remove('is-on');
    pet.hidden = true;
    shown = false;
  }

  function sync() {
    if (isEnabled()) enable();
    else disable();
  }

  if (mqFine.addEventListener) {
    mqFine.addEventListener('change', sync);
    mqReduce.addEventListener('change', sync);
  } else if (mqFine.addListener) {
    mqFine.addListener(sync);
    mqReduce.addListener(sync);
  }

  sync();
})();
