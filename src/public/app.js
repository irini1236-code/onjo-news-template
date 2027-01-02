/* Reader interactions: 2차 submenu, hero carousel/roll, language switcher, share copy, print, toast. */
(function () {
  'use strict';

  var toastEl = document.getElementById('toast');
  var toastTimer = null;
  function toast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.hidden = false;
    requestAnimationFrame(function () { toastEl.classList.add('is-show'); });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toastEl.classList.remove('is-show');
      setTimeout(function () { toastEl.hidden = true; }, 260);
    }, 2200);
  }

  function copyText(text, okMsg) {
    if (!text) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast(okMsg); }, function () { fallbackCopy(text, okMsg); });
    } else {
      fallbackCopy(text, okMsg);
    }
  }
  function fallbackCopy(text, okMsg) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); toast(okMsg); } catch (e) { window.prompt('복사할 주소를 선택하세요', text); }
    document.body.removeChild(ta);
  }

  document.addEventListener('click', function (ev) {
    var kakaoBtn = ev.target.closest('[data-share-kakao]');
    if (kakaoBtn) {
      ev.preventDefault();
      var shareUrl = kakaoBtn.getAttribute('data-share-url') || window.location.href;
      if (shareUrl.charAt(0) === '/') shareUrl = window.location.origin + shareUrl;
      var shareTitle = kakaoBtn.getAttribute('data-share-title') || document.title;
      var kakaoFallback = function () { copyText(shareUrl, '카카오톡에 붙여넣을 기사 링크가 복사되었습니다'); };
      // v12: 모바일에서는 폰 기본 공유 시트(navigator.share)로 카카오톡 등을 바로 고를 수 있게 한다.
      //      사용자가 공유 시트를 닫으면(AbortError) 토스트 없이 조용히 끝내고, 지원하지 않거나 다른 오류면 링크 복사로 대체한다.
      if (typeof navigator.share === 'function') {
        try {
          var sharePromise = navigator.share({ title: shareTitle, url: shareUrl });
          if (sharePromise && typeof sharePromise.catch === 'function') {
            sharePromise.catch(function (err) {
              if (err && err.name === 'AbortError') return;
              kakaoFallback();
            });
          }
        } catch (e) {
          kakaoFallback();
        }
        return;
      }
      kakaoFallback();
      return;
    }
    var copyUrl = ev.target.closest('[data-copy-url]');
    if (copyUrl) {
      ev.preventDefault();
      var url = copyUrl.getAttribute('data-copy-url') || window.location.href;
      if (url.charAt(0) === '/') url = window.location.origin + url;
      copyText(url, '기사 링크가 복사되었습니다');
      return;
    }
    var copyTxt = ev.target.closest('[data-copy-text]');
    if (copyTxt) {
      ev.preventDefault();
      copyText(copyTxt.getAttribute('data-copy-text') || '', '계좌번호가 복사되었습니다');
      return;
    }
    var printBtn = ev.target.closest('[data-print]');
    if (printBtn) {
      ev.preventDefault();
      window.print();
      return;
    }
    var fsBtn = ev.target.closest('[data-font-dec], [data-font-inc]');
    if (fsBtn) {
      ev.preventDefault();
      var artEl = document.querySelector('.article');
      var bodyEl = document.querySelector('.art-body');
      if (!artEl || !bodyEl) return;
      var cur = parseFloat(getComputedStyle(bodyEl).fontSize) || 18;
      var next = Math.round(cur + (fsBtn.hasAttribute('data-font-inc') ? 1 : -1));
      next = Math.min(24, Math.max(14, next));
      artEl.style.setProperty('--art-fs', next + 'px');
      toast('본문 글자 크기 ' + next + 'px');
    }
  });

  // 영상·포토 가로 스트립: 스크롤바 대신 ‹ › 화살표로 카드 한 칸씩 부드럽게 넘기기.
  // data-autoroll(ms)이 붙은 스트립(포토)은 한 칸 틀 안에서 자동 롤링하고, 마우스 호버·포커스·터치 중에는 멈춘다.
  var reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var mediaStrips = document.querySelectorAll('[data-media-strip]');
  mediaStrips.forEach(function (strip) {
    var track = strip.querySelector('[data-media-track]');
    var prev = strip.querySelector('[data-media-prev]');
    var next = strip.querySelector('[data-media-next]');
    if (!track || !prev || !next) return;
    var step = function () {
      var first = track.firstElementChild;
      if (!first) return Math.round(track.clientWidth * 0.8);
      var cs = getComputedStyle(track);
      var gap = parseFloat(cs.columnGap || cs.gap || '0') || 0;
      return Math.round(first.getBoundingClientRect().width + gap);
    };
    var sync = function () {
      var max = track.scrollWidth - track.clientWidth;
      prev.disabled = track.scrollLeft <= 4;
      next.disabled = max <= 4 || track.scrollLeft >= max - 4;
    };
    var interval = parseInt(strip.getAttribute('data-autoroll') || '0', 10) || 0;
    var timer = null;
    var stopAuto = function () {
      if (timer) { clearInterval(timer); timer = null; }
    };
    var startAuto = function () {
      stopAuto();
      if (!interval || reduceMotion) return;
      timer = setInterval(function () {
        if (document.hidden) return;
        var max = track.scrollWidth - track.clientWidth;
        if (max <= 4) return;
        if (track.scrollLeft >= max - 4) {
          track.scrollTo({ left: 0, behavior: 'smooth' });
        } else {
          track.scrollBy({ left: step(), behavior: 'smooth' });
        }
      }, interval);
    };
    prev.addEventListener('click', function () {
      track.scrollBy({ left: -step(), behavior: 'smooth' });
      startAuto();
    });
    next.addEventListener('click', function () {
      track.scrollBy({ left: step(), behavior: 'smooth' });
      startAuto();
    });
    track.addEventListener('scroll', sync, { passive: true });
    window.addEventListener('resize', sync);
    if (interval) {
      strip.addEventListener('mouseenter', stopAuto);
      strip.addEventListener('mouseleave', startAuto);
      strip.addEventListener('focusin', stopAuto);
      strip.addEventListener('focusout', startAuto);
      strip.addEventListener('touchstart', stopAuto, { passive: true });
      strip.addEventListener('touchend', startAuto, { passive: true });
      document.addEventListener('visibilitychange', function () {
        if (document.hidden) stopAuto(); else startAuto();
      });
      startAuto();
    }
    sync();
  });

  /* ---------------------------------- v14.30: 메인 영상판 ‹ › 3개씩 넘기기 ---------------------------------- */
  document.querySelectorAll('[data-video-board]').forEach(function (board) {
    var cards = Array.prototype.slice.call(board.querySelectorAll('[data-vb-card]'));
    var sec = board.closest('.video-theater') || board.parentNode;
    var prev = sec.querySelector('[data-vb-prev]');
    var next = sec.querySelector('[data-vb-next]');
    if (!cards.length || !prev || !next) return;
    var per = Math.max(1, parseInt(board.getAttribute('data-vb-per') || '3', 10) || 3);
    var pages = Math.ceil(cards.length / per);
    if (pages <= 1) { var nav = sec.querySelector('[data-vb-nav]'); if (nav) nav.hidden = true; return; }
    var page = 0;
    var go = function (p, dir) {
      page = ((p % pages) + pages) % pages;
      cards.forEach(function (c, i) {
        if (Math.floor(i / per) === page) c.removeAttribute('hidden'); else c.setAttribute('hidden', '');
      });
      board.classList.remove('vb-next', 'vb-prev');
      void board.offsetWidth;
      board.classList.add(dir < 0 ? 'vb-prev' : 'vb-next');
    };
    // v14.64: 모바일(≤680px)에서는 영상 카드가 한 줄 가로 스와이프(캐러셀)로 보이므로 ‹ › 단추도 페이지 전환 대신
    //        스크롤 컨테이너를 카드 한 장씩 부드럽게 넘긴다(현재 카드 전체 + 다음 카드 끝 살짝).
    var isSwipe = function () { return !!(window.matchMedia && window.matchMedia('(max-width: 680px)').matches); };
    var cardStep = function () {
      var cs = getComputedStyle(board);
      var gap = parseFloat(cs.columnGap || cs.gap || '0') || 0;
      return Math.round((cards[0] ? cards[0].getBoundingClientRect().width : board.clientWidth * 0.85) + gap);
    };
    var syncNav = function () {
      if (!isSwipe()) { prev.disabled = false; next.disabled = false; return; }
      var max = board.scrollWidth - board.clientWidth;
      prev.disabled = board.scrollLeft <= 4;
      next.disabled = max <= 4 || board.scrollLeft >= max - 4;
    };
    board.addEventListener('scroll', syncNav, { passive: true });
    window.addEventListener('resize', syncNav);
    syncNav();
    prev.addEventListener('click', function () {
      if (isSwipe()) { board.scrollBy({ left: -cardStep(), behavior: reduceMotion ? 'auto' : 'smooth' }); return; }
      go(page - 1, -1);
    });
    next.addEventListener('click', function () {
      if (isSwipe()) { board.scrollBy({ left: cardStep(), behavior: reduceMotion ? 'auto' : 'smooth' }); return; }
      go(page + 1, 1);
    });
  });

  /* ---------------------------------- v14.30: 영상 시어터 ‹ 이전 / 다음 › 전환 (같은 페이지에서 대표 iframe·제목·메타 즉시 교체) ---------------------------------- */
  document.querySelectorAll('.vt-theater [data-vt-nav]').forEach(function (nav) {
    var theater = nav.closest('.vt-theater');
    var screen = theater ? theater.querySelector('[data-vt-screen]') : null;
    var titleBox = theater ? theater.querySelector('[data-vt-title]') : null;
    var metaBox = theater ? theater.querySelector('[data-vt-meta]') : null;
    var countEl = theater ? theater.querySelector('[data-vt-count]') : null;
    var cards = Array.prototype.slice.call(document.querySelectorAll('.video-theater-page [data-video-card]'));
    if (!theater || !screen || !titleBox || !cards.length) return;
    var titleLink = titleBox.querySelector('a');
    var featPoster = screen.querySelector('.vt-theater-poster img');
    var items = [{
      id: theater.getAttribute('data-article-id') || '',
      yt: theater.getAttribute('data-youtube-id') || '',
      title: titleLink ? titleLink.textContent.trim() : '',
      href: titleLink ? titleLink.getAttribute('href') : '#',
      metaHtml: metaBox ? metaBox.innerHTML : '',
      poster: featPoster ? featPoster.getAttribute('src') : '',
      el: null
    }];
    cards.forEach(function (c) {
      var link = c.querySelector('.vt-card-title a');
      var img = c.querySelector('.vt-img');
      var meta = c.querySelector('.vt-card-body .lc-meta');
      items.push({
        id: c.getAttribute('data-article-id') || '',
        yt: c.getAttribute('data-youtube-id') || '',
        title: link ? link.textContent.trim() : '',
        href: link ? link.getAttribute('href') : '#',
        metaHtml: meta ? meta.outerHTML : '',
        poster: img ? img.getAttribute('src') : '',
        el: c
      });
    });
    var cur = 0;
    var show = function (i) {
      cur = ((i % items.length) + items.length) % items.length;
      var it = items[cur];
      screen.innerHTML = '';
      if (it.yt) {
        var wrap = document.createElement('div');
        wrap.className = 'video-embed';
        var ifr = document.createElement('iframe');
        ifr.src = 'https://www.youtube.com/embed/' + encodeURIComponent(it.yt) + '?autoplay=1&rel=0';
        ifr.title = it.title;
        ifr.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
        ifr.setAttribute('allowfullscreen', '');
        wrap.appendChild(ifr);
        screen.appendChild(wrap);
      } else {
        var pdiv = document.createElement('div');
        pdiv.className = 'vt-theater-poster';
        if (it.poster) { var pim = document.createElement('img'); pim.src = it.poster; pim.alt = it.title; pdiv.appendChild(pim); }
        screen.appendChild(pdiv);
      }
      if (titleLink) { titleLink.textContent = it.title; titleLink.setAttribute('href', it.href); }
      if (metaBox) metaBox.innerHTML = it.metaHtml;
      theater.setAttribute('data-article-id', it.id);
      if (it.yt) theater.setAttribute('data-youtube-id', it.yt); else theater.removeAttribute('data-youtube-id');
      items.forEach(function (x, k) { if (x.el) x.el.classList.toggle('is-playing', k === cur); });
      if (countEl) countEl.textContent = (cur + 1) + ' / ' + items.length;
    };
    nav.querySelector('[data-vt-prev]').addEventListener('click', function () { show(cur - 1); });
    nav.querySelector('[data-vt-next]').addEventListener('click', function () { show(cur + 1); });
  });

  /* ---------------------------------- v5 포토 1장 쇼케이스 (4.5초 자동 롤링 · 호버·포커스·터치 정지) ---------------------------------- */
  document.querySelectorAll('[data-photo-showcase]').forEach(function (root) {
    var track = root.querySelector('[data-ps-track]');
    var slides = Array.prototype.slice.call(root.querySelectorAll('[data-ps-slide]'));
    var copies = Array.prototype.slice.call(root.querySelectorAll('[data-ps-copy]'));
    var prev = root.querySelector('[data-ps-prev]');
    var next = root.querySelector('[data-ps-next]');
    var count = root.querySelector('[data-ps-count]');
    if (!track || !slides.length) return;
    var interval = parseInt(root.getAttribute('data-autoroll') || '4500', 10) || 4500;
    var idx = 0;
    var paused = false;
    var timer = null;
    var setLinkTab = function (el, on) { var a = el.querySelector('a'); if (a) { if (on) a.removeAttribute('tabindex'); else a.setAttribute('tabindex', '-1'); } };
    var render = function () {
      track.style.transform = 'translate3d(' + (-idx * 100) + '%,0,0)';
      slides.forEach(function (s, i) {
        s.classList.toggle('is-active', i === idx);
        s.setAttribute('aria-hidden', i === idx ? 'false' : 'true');
        setLinkTab(s, i === idx);
      });
      copies.forEach(function (c, i) {
        c.classList.toggle('is-active', i === idx);
        if (i === idx) c.removeAttribute('hidden'); else c.setAttribute('hidden', '');
        setLinkTab(c, i === idx);
      });
      if (count) count.textContent = (idx + 1) + ' / ' + slides.length;
      root.setAttribute('data-index', String(idx));
    };
    var restart = function () {
      clearInterval(timer);
      if (slides.length < 2) return;
      timer = setInterval(function () {
        if (paused || document.hidden) return;
        idx = (idx + 1) % slides.length;
        render();
      }, interval);
    };
    var go = function (n) { idx = (n + slides.length) % slides.length; render(); restart(); };
    var setPaused = function (v) { paused = v; root.setAttribute('data-paused', v ? 'true' : 'false'); };
    if (prev) prev.addEventListener('click', function (ev) { ev.preventDefault(); go(idx - 1); });
    if (next) next.addEventListener('click', function (ev) { ev.preventDefault(); go(idx + 1); });
    root.addEventListener('mouseenter', function () { setPaused(true); });
    root.addEventListener('mouseleave', function () { setPaused(false); });
    root.addEventListener('focusin', function (ev) {
      try { if (ev.target && ev.target.matches(':focus-visible')) setPaused(true); } catch (e) { /* ignore */ }
    });
    root.addEventListener('focusout', function () { setPaused(false); });
    root.addEventListener('touchstart', function () { setPaused(true); }, { passive: true });
    root.addEventListener('touchend', function () { setPaused(false); }, { passive: true });
    render();
    restart();
  });

  /* ---------------------------------- v5 오른쪽 사이드바 sticky (화면보다 크면 하단 고정) ---------------------------------- */
  var homeSides = Array.prototype.slice.call(document.querySelectorAll('[data-home-side]'));
  function updateStickySides() {
    if (!homeSides.length) return;
    var vh = window.innerHeight || 900;
    homeSides.forEach(function (side) {
      var h = side.scrollHeight;
      if (h + 18 > vh) {
        side.style.top = (vh - h - 18) + 'px';
        side.setAttribute('data-sticky-mode', 'bottom');
      } else {
        side.style.top = '';
        side.setAttribute('data-sticky-mode', 'top');
      }
    });
  }
  updateStickySides();
  window.addEventListener('resize', updateStickySides);
  window.addEventListener('load', updateStickySides);
  // v14.19: 사이드바 내용(배너 이미지·랭킹)이 늦게 자리 잡아 높이가 바뀌어도 하단 고정 모드를 다시 계산한다.
  if (typeof ResizeObserver !== 'undefined') {
    homeSides.forEach(function (side) {
      try { new ResizeObserver(updateStickySides).observe(side); } catch (e) { /* ignore */ }
    });
  }

  /* ---------------------------------- v6 상단 메뉴 바 sticky (스크롤 시 상단에 56~60px 고정) ---------------------------------- */
  (function initStickyNav() {
    var header = document.querySelector('.site-header');
    if (!header) return;
    var nav = header.querySelector('.nav-classic, .nav-mag, .nav-brief, .nav-feed');
    if (!nav) return;
    var spacer = null;
    var navDocTop = 0;
    var pinned = false;
    var scrollY = function () { return window.pageYOffset || document.documentElement.scrollTop || 0; };
    var measure = function () {
      if (pinned) return;
      navDocTop = nav.getBoundingClientRect().top + scrollY();
    };
    var pin = function (on) {
      if (on === pinned) return;
      pinned = on;
      if (on) {
        var h = nav.getBoundingClientRect().height;
        spacer = document.createElement('div');
        spacer.className = 'nav-pin-spacer';
        spacer.setAttribute('aria-hidden', 'true');
        spacer.style.height = h + 'px';
        if (nav.parentNode) nav.parentNode.insertBefore(spacer, nav.nextSibling);
        header.classList.add('is-nav-pinned');
      } else {
        header.classList.remove('is-nav-pinned');
        if (spacer && spacer.parentNode) spacer.parentNode.removeChild(spacer);
        spacer = null;
      }
    };
    var update = function () {
      var y = scrollY();
      if (!pinned && y > navDocTop) pin(true);
      else if (pinned && y <= navDocTop) pin(false);
    };
    var refresh = function () {
      var wasPinned = pinned;
      if (wasPinned) pin(false);
      measure();
      if (wasPinned) pin(true);
      update();
    };
    measure();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', refresh);
    window.addEventListener('load', refresh);
    update();
  })();

  /* ---------------------------------- 2차 하위 메뉴 (가로 한 줄 펼침 / 세로 드로다운) ---------------------------------- */
  document.querySelectorAll('.nav-wrap').forEach(function (wrap) {
    var triggers = wrap.querySelectorAll('[data-submenu-trigger]');
    if (!triggers.length) return;
    var style = wrap.getAttribute('data-submenu-style') || 'horizontal';
    var canHover = !!(window.matchMedia && window.matchMedia('(hover: hover)').matches);
    var closeTimer = null;
    var panelFor = function (slug) { return wrap.querySelector('[data-submenu-panel="' + slug + '"]'); };
    var closeAll = function (except) {
      wrap.querySelectorAll('[data-submenu-panel]').forEach(function (p) {
        if (except && p === except) return;
        p.hidden = true;
        p.classList.remove('is-open');
        var t = wrap.querySelector('[data-submenu-trigger="' + p.getAttribute('data-submenu-parent') + '"]');
        if (t) {
          t.setAttribute('aria-expanded', 'false');
          if (t.parentNode) t.parentNode.classList.remove('is-open');
        }
      });
    };
    var open = function (trigger) {
      var panel = panelFor(trigger.getAttribute('data-submenu-trigger'));
      if (!panel) return;
      clearTimeout(closeTimer);
      closeAll(panel);
      if (style === 'dropdown') {
        var left = trigger.offsetLeft - 6;
        var maxLeft = Math.max(0, wrap.clientWidth - Math.min(220, panel.offsetWidth || 190));
        left = Math.max(0, Math.min(left, maxLeft));
        panel.style.setProperty('--sub-left', left + 'px');
      }
      panel.hidden = false;
      panel.classList.add('is-open');
      // v14.15: 항목이 적은 가로 서브메뉴는 양끝으로 벌리지 않고 부모 메뉴 바로 아래 모여 뜨게(--sub-x) — 넘치면 우측 정렬 보정
      if (style === 'horizontal') {
        var inner = panel.querySelector('.submenu-in');
        if (inner) {
          panel.classList.remove('is-compact');
          inner.style.removeProperty('--sub-x');
          var links = inner.querySelectorAll('.submenu-link');
          var ics = getComputedStyle(inner);
          var padL = parseFloat(ics.paddingLeft) || 0;
          var padR = parseFloat(ics.paddingRight) || 0;
          var ir = inner.getBoundingClientRect();
          var tr = trigger.getBoundingClientRect();
          var total = 0;
          links.forEach(function (l) { total += l.getBoundingClientRect().width; });
          var gapW = Math.max(0, links.length - 1) * 6;
          var avail = ir.width - padL - padR;
          if (links.length && ir.width > 0 && total + gapW < avail * 0.62) {
            var x = Math.round(tr.left - ir.left);
            var pad = Math.max(padL, x);
            if (pad + total + gapW > ir.width - padR) pad = Math.max(padL, Math.floor(ir.width - padR - total - gapW));
            panel.classList.add('is-compact');
            inner.style.setProperty('--sub-x', pad + 'px');
          }
        }
      }
      trigger.setAttribute('aria-expanded', 'true');
      if (trigger.parentNode) trigger.parentNode.classList.add('is-open');
    };
    var scheduleClose = function () {
      clearTimeout(closeTimer);
      closeTimer = setTimeout(function () { closeAll(null); }, 180);
    };
    triggers.forEach(function (t) {
      var panel = panelFor(t.getAttribute('data-submenu-trigger'));
      if (canHover) {
        t.addEventListener('mouseenter', function () { open(t); });
        t.addEventListener('mouseleave', scheduleClose);
        if (panel) {
          panel.addEventListener('mouseenter', function () { clearTimeout(closeTimer); });
          panel.addEventListener('mouseleave', scheduleClose);
        }
      }
      // 닫혀 있으면 먼저 펼치고(터치·키보드), 이미 열려 있으면 상위 카테고리 링크로 이동한다.
      t.addEventListener('click', function (ev) {
        if (panel && panel.hidden) { ev.preventDefault(); open(t); }
      });
      // 키보드(Tab)로 포커스가 닿았을 때만 펼친다 — 터치 탭에서 포커스만으로 열려 바로 이동하는 것을 막는다.
      t.addEventListener('focus', function () {
        try { if (t.matches(':focus-visible')) open(t); } catch (e) { /* ignore */ }
      });
    });
    document.addEventListener('click', function (ev) { if (!wrap.contains(ev.target)) closeAll(null); });
    document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') closeAll(null); });
  });

  /* ---------------------------------- D타입 최신뉴스 한 줄 롤링 티커 (한 줄씩 위로 슬라이드·페이드) ---------------------------------- */
  document.querySelectorAll('[data-ticker-v]').forEach(function (root) {
    var items = Array.prototype.slice.call(root.querySelectorAll('[data-ticker-v-item]'));
    if (items.length < 2) return;
    var reduced = false;
    try { reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { /* ignore */ }
    if (reduced) return;
    var idx = 0, timer = null, paused = false, LEAVE_MS = 520, INTERVAL_MS = 3600;
    var setCurrent = function (n) {
      var prev = items[idx];
      var next = items[n];
      if (!next || prev === next) return;
      prev.classList.remove('is-active');
      prev.classList.add('is-leave');
      var pa = prev.querySelector('a'); if (pa) pa.setAttribute('tabindex', '-1');
      setTimeout(function () { prev.classList.remove('is-leave'); }, LEAVE_MS);
      next.classList.remove('is-leave');
      next.classList.add('is-active');
      var na = next.querySelector('a'); if (na) na.removeAttribute('tabindex');
      idx = n;
      root.setAttribute('data-index', String(idx));
    };
    var advance = function () { setCurrent((idx + 1) % items.length); };
    root.addEventListener('mouseenter', function () { paused = true; });
    root.addEventListener('mouseleave', function () { paused = false; });
    root.addEventListener('focusin', function () { paused = true; });
    root.addEventListener('focusout', function () { paused = false; });
    root.setAttribute('data-index', '0');
    timer = setInterval(function () { if (!paused && !document.hidden) advance(); }, INTERVAL_MS);
  });

  /* ---------------------------------- 타입 A: 1~3위 헤드라인 슬라이드 캐러셀 ---------------------------------- */
  document.querySelectorAll('[data-hero-carousel]').forEach(function (root) {
    var track = root.querySelector('[data-hc-track]');
    var slides = Array.prototype.slice.call(root.querySelectorAll('[data-hc-slide]'));
    var dots = Array.prototype.slice.call(root.querySelectorAll('[data-hc-dot]'));
    var copies = Array.prototype.slice.call(root.querySelectorAll('[data-hc-copy]'));
    var prev = root.querySelector('[data-hc-prev]');
    var next = root.querySelector('[data-hc-next]');
    if (!track || slides.length < 2) return;
    var interval = parseInt(root.getAttribute('data-carousel-interval') || '4500', 10) || 4500;
    var idx = 0;
    var paused = false;
    var timer = null;
    var render = function () {
      track.style.transform = 'translate3d(' + (-idx * 100) + '%,0,0)';
      slides.forEach(function (s, i) {
        s.classList.toggle('is-active', i === idx);
        s.setAttribute('aria-hidden', i === idx ? 'false' : 'true');
        if (i === idx) s.removeAttribute('tabindex'); else s.setAttribute('tabindex', '-1');
      });
      dots.forEach(function (d, i) {
        d.classList.toggle('is-active', i === idx);
        d.setAttribute('aria-selected', i === idx ? 'true' : 'false');
      });
      copies.forEach(function (c, i) {
        c.classList.toggle('is-active', i === idx);
        if (i === idx) c.removeAttribute('hidden'); else c.setAttribute('hidden', '');
      });
      root.setAttribute('data-index', String(idx));
    };
    var restart = function () {
      clearInterval(timer);
      timer = setInterval(function () {
        if (paused || document.hidden) return;
        idx = (idx + 1) % slides.length;
        render();
      }, interval);
    };
    var go = function (n) { idx = (n + slides.length) % slides.length; render(); restart(); };
    if (prev) prev.addEventListener('click', function () { go(idx - 1); });
    if (next) next.addEventListener('click', function () { go(idx + 1); });
    dots.forEach(function (d, i) { d.addEventListener('click', function () { go(i); }); });
    root.addEventListener('mouseenter', function () { paused = true; });
    // v14.19: 마우스를 벗어나면 간격을 가득 채운 뒤 다음 슬라이드로 — 흔어지던 타이머 위상 의존 제거
    root.addEventListener('mouseleave', function () { paused = false; restart(); });
    root.addEventListener('focusin', function () { paused = true; });
    root.addEventListener('focusout', function () { paused = false; restart(); });
    root.setAttribute('data-paused', 'false');
    root.addEventListener('mouseenter', function () { root.setAttribute('data-paused', 'true'); });
    root.addEventListener('mouseleave', function () { root.setAttribute('data-paused', 'false'); });
    render();
    restart();
  });

  /* ---------------------------------- 타입 B: OTN뉴스식 와이드 롤링 헤드라인 (6초 간격) ---------------------------------- */
  document.querySelectorAll('[data-hero-roll]').forEach(function (root) {
    var slides = Array.prototype.slice.call(root.querySelectorAll('[data-roll-slide]'));
    var tabs = Array.prototype.slice.call(root.querySelectorAll('[data-roll-tab]'));
    if (slides.length < 2) return;
    var interval = parseInt(root.getAttribute('data-roll-interval') || '5000', 10) || 5000;
    var idx = 0;
    var timer = null;
    var render = function () {
      slides.forEach(function (s, i) {
        s.classList.toggle('is-active', i === idx);
        s.setAttribute('aria-hidden', i === idx ? 'false' : 'true');
        if (i === idx) s.removeAttribute('tabindex'); else s.setAttribute('tabindex', '-1');
      });
      tabs.forEach(function (t, i) {
        t.classList.toggle('is-active', i === idx);
        t.setAttribute('aria-selected', i === idx ? 'true' : 'false');
      });
      root.setAttribute('data-index', String(idx));
    };
    var restart = function () {
      clearInterval(timer);
      timer = setInterval(function () {
        if (document.hidden) return;
        idx = (idx + 1) % slides.length;
        render();
      }, interval);
    };
    var go = function (n) { idx = (n + slides.length) % slides.length; render(); restart(); };
    tabs.forEach(function (t, i) {
      t.addEventListener('mouseenter', function () { if (idx !== i) go(i); });
      t.addEventListener('click', function (ev) {
        if (idx !== i) { ev.preventDefault(); go(i); }
      });
    });
    render();
    restart();
  });

  /* ---------------------------------- 타입 D: 3/4 메인 포스터 + 1/4 롤링 목록 (v14.6 · PC 전용 4.8초) ---------------------------------- */
  // 큰 화면(>820px)에서만 자동 롤링한다. 오른쪽 1/4 작은 카드를 클릭하면 왼쪽 3/4 포스터가 즉시 그 기사로 바뀐다.
  // hover·키보드 포커스 중에는 진행 바와 타이머를 함께 멈추고, 벗어나면 남은 시간만큼 이어서 돈다.
  document.querySelectorAll('[data-feed-roll]').forEach(function (root) {
    var slides = Array.prototype.slice.call(root.querySelectorAll('[data-fh-slide]'));
    var tabs = Array.prototype.slice.call(root.querySelectorAll('[data-fh-tab]'));
    if (slides.length < 2 || tabs.length < 2) return;
    var mq = window.matchMedia ? window.matchMedia('(min-width: 821px)') : null;
    var reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    var interval = parseInt(root.getAttribute('data-roll-interval') || '4800', 10) || 4800;
    var idx = 0;
    var active = false;
    var hoverPaused = false;
    var focusPaused = false;
    var paused = false;
    var timer = null;
    var remain = interval;
    var startedAt = 0;
    var render = function () {
      slides.forEach(function (s, i) {
        s.classList.toggle('is-active', i === idx);
        s.setAttribute('aria-hidden', i === idx ? 'false' : 'true');
      });
      tabs.forEach(function (t, i) {
        t.classList.toggle('is-active', i === idx);
        var a = t.querySelector('a');
        if (a) { if (i === idx) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); }
      });
      root.setAttribute('data-index', String(idx));
    };
    var clear = function () { if (timer) { clearTimeout(timer); timer = null; } };
    var schedule = function () {
      clear();
      if (!active || paused || document.hidden) return;
      startedAt = Date.now();
      timer = setTimeout(function () {
        timer = null;
        if (!active || paused || document.hidden) return;
        idx = (idx + 1) % slides.length;
        render();
        remain = interval;
        schedule();
      }, remain);
    };
    var syncPaused = function () {
      var next = hoverPaused || focusPaused;
      if (next === paused) return;
      paused = next;
      root.classList.toggle('is-paused', paused);
      root.setAttribute('data-paused', paused ? 'true' : 'false');
      if (paused) {
        clear();
        remain = Math.max(0, remain - (Date.now() - startedAt));
      } else {
        schedule();
      }
    };
    var go = function (n) {
      idx = (n + slides.length) % slides.length;
      render();
      remain = interval;
      schedule();
    };
    var sync = function () {
      var wide = mq ? mq.matches : window.innerWidth > 820;
      var on = wide && !(reduce && reduce.matches);
      if (on === active) return;
      active = on;
      root.setAttribute('data-rolling', active ? 'true' : 'false');
      if (!on) {
        clear();
        if (idx !== 0) { idx = 0; render(); }
        hoverPaused = false; focusPaused = false; paused = false;
        root.classList.remove('is-paused');
        root.setAttribute('data-paused', 'false');
        remain = interval;
      } else {
        remain = interval;
        schedule();
      }
    };
    tabs.forEach(function (t, i) {
      var a = t.querySelector('a');
      if (!a) return;
      // 지금 큰 화면에 뜬 카드(idx === i)를 누르면 기사로 이동하고, 다른 카드를 누르면 그 기사로 큰 화면을 바꾼다.
      a.addEventListener('click', function (ev) {
        if (idx !== i) { ev.preventDefault(); go(i); }
      });
      a.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter' && idx !== i) { ev.preventDefault(); go(i); }
      });
    });
    root.addEventListener('mouseenter', function () { hoverPaused = true; syncPaused(); });
    root.addEventListener('mouseleave', function () { hoverPaused = false; syncPaused(); });
    root.addEventListener('focusin', function (ev) {
      // 마우스 클릭으로 생긴 포커스는 멈추지 않는다(키보드 Tab·:focus-visible만 일시 정지).
      var kb = false;
      try { kb = !!(ev.target && ev.target.matches && ev.target.matches(':focus-visible')); } catch (e) { kb = false; }
      if (kb) { focusPaused = true; syncPaused(); }
    });
    root.addEventListener('focusout', function (ev) {
      if (ev.relatedTarget && root.contains(ev.relatedTarget)) return;
      focusPaused = false;
      syncPaused();
    });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        if (!paused) {
          clear();
          remain = Math.max(0, remain - (Date.now() - startedAt));
          paused = true;
          root.classList.add('is-paused');
          root.setAttribute('data-paused', 'true');
        }
      } else if (!hoverPaused && !focusPaused && paused) {
        paused = false;
        root.classList.remove('is-paused');
        root.setAttribute('data-paused', 'false');
        schedule();
      }
    });
    if (mq && mq.addEventListener) mq.addEventListener('change', sync);
    else if (mq && mq.addListener) mq.addListener(sync);
    if (reduce && reduce.addEventListener) reduce.addEventListener('change', sync);
    render();
    root.setAttribute('data-paused', 'false');
    root.setAttribute('data-rolling', 'false');
    sync();
  });

  /* ---------------------------------- 상단 국기 다국어 번역 (무료 Google Translate 위젯) ---------------------------------- */
  var langSwitch = document.querySelector('[data-lang-switch]');
  if (langSwitch) {
    var langBtns = Array.prototype.slice.call(langSwitch.querySelectorAll('[data-lang-btn]'));
    var cookieVal = '';
    try {
      var cm = document.cookie.match(/(?:^|;\s*)googtrans=([^;]+)/);
      if (cm) cookieVal = decodeURIComponent(cm[1]);
    } catch (e) { /* ignore */ }
    var current = 'ko';
    if (cookieVal) {
      var gm = /^\/ko\/([^;]+)$/.exec(cookieVal);
      if (gm && gm[1] && gm[1] !== 'ko') current = gm[1];
    }
    if (current === 'ko') {
      try {
        var saved = window.localStorage.getItem('onjo_lang');
        if (saved && saved !== 'ko') current = saved;
      } catch (e) { /* ignore */ }
    }
    var reflect = function (code) {
      document.documentElement.setAttribute('data-lang', code);
      langBtns.forEach(function (b) {
        var on = b.getAttribute('data-lang') === code;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    };
    var setCookie = function (code) {
      var host = window.location.hostname;
      var parts = host.split('.');
      var domains = ['', '; domain=' + host];
      if (parts.length >= 2) domains.push('; domain=.' + parts.slice(-2).join('.'));
      try {
        if (code === 'ko') {
          domains.forEach(function (d) { document.cookie = 'googtrans=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/' + d; });
          window.localStorage.setItem('onjo_lang', 'ko');
        } else {
          var val = '/ko/' + code;
          domains.forEach(function (d) { document.cookie = 'googtrans=' + val + '; path=/' + d; });
          window.localStorage.setItem('onjo_lang', code);
        }
      } catch (e) { /* ignore */ }
    };
    window.__onjoGoogleInit = function () {
      try {
        if (!window.google || !window.google.translate || !window.google.translate.TranslateElement) return;
        var el = document.getElementById('google_translate_element');
        if (!el) return;
        // v14.19: 국기 버튼 7개 언어(ko·en·zh-CN·vi·th·ja·ru) 전부를 위젯 includedLanguages 에도 넣는다.
        //        (이전 ≤en,ja,zh-CN,vi,es≥ 에서 th·ru 가 빠져 태국어·러시아어가 번역되지 않았다)
        new window.google.translate.TranslateElement({ pageLanguage: 'ko', includedLanguages: 'en,zh-CN,vi,th,ja,ru', autoDisplay: false }, 'google_translate_element');
        document.documentElement.setAttribute('data-translate-widget', 'ready');
      } catch (e) {
        document.documentElement.setAttribute('data-translate-widget', 'unavailable');
      }
    };
    var loadGoogleScript = function () {
      if (window.__onjoTranslateRequested) return;
      window.__onjoTranslateRequested = true;
      document.documentElement.setAttribute('data-translate-widget', 'loading');
      try {
        var s = document.createElement('script');
        s.async = true;
        s.src = 'https://translate.google.com/translate_a/element.js?cb=__onjoGoogleInit';
        s.onerror = function () { document.documentElement.setAttribute('data-translate-widget', 'unavailable'); };
        s.onload = function () {
          if (window.google && window.google.translate) window.__onjoGoogleInit();
          setTimeout(function () {
            if (document.documentElement.getAttribute('data-translate-widget') !== 'ready') document.documentElement.setAttribute('data-translate-widget', 'unavailable');
          }, 1500);
        };
        (document.head || document.body).appendChild(s);
      } catch (e) {
        document.documentElement.setAttribute('data-translate-widget', 'unavailable');
      }
    };
    reflect(current);
    if (current !== 'ko') loadGoogleScript();
    langBtns.forEach(function (b) {
      b.addEventListener('click', function () {
        var code = b.getAttribute('data-lang') || 'ko';
        reflect(code);
        setCookie(code);
        // 쿠키(googtrans)를 반영해 페이지를 다시 그리면 Google 번역 위젯이 번역을 시작한다.
        setTimeout(function () { window.location.reload(); }, 30);
      });
    });
  }

  // 메인 레이어 팝업(popup 배너): 닫기(×)는 지금만 닫고,
  // ‘오늘 하루 보지 않기’는 팝업별 localStorage에 다음 자정까지 숨김 시각을 저장한다.
  var popupRoot = document.getElementById('homePopup');
  if (popupRoot) {
    var POPUP_KEY = 'onjo_popup_hide_';
    var nowTs = Date.now();
    var hiddenToday = function (id) {
      if (!id) return false;
      try { return Number(window.localStorage.getItem(POPUP_KEY + id) || 0) > nowTs; } catch (e) { return false; }
    };
    var removePopup = function () {
      if (popupRoot.parentNode) popupRoot.parentNode.removeChild(popupRoot);
    };
    popupRoot.querySelectorAll('.home-popup-card').forEach(function (card) {
      if (hiddenToday(card.getAttribute('data-popup-id'))) {
        if (card.parentNode) card.parentNode.removeChild(card);
      }
    });
    if (!popupRoot.querySelector('.home-popup-card')) {
      removePopup();
    } else {
      popupRoot.hidden = false;
      popupRoot.addEventListener('click', function (ev) {
        var todayBtn = ev.target.closest('[data-popup-today]');
        if (todayBtn) {
          ev.preventDefault();
          var card = todayBtn.closest('.home-popup-card');
          var id = card ? card.getAttribute('data-popup-id') : '';
          if (id) {
            var d = new Date();
            d.setHours(24, 0, 0, 0);
            try { window.localStorage.setItem(POPUP_KEY + id, String(d.getTime())); } catch (e) { /* ignore */ }
          }
          if (card && card.parentNode) card.parentNode.removeChild(card);
          if (!popupRoot.querySelector('.home-popup-card')) removePopup();
          return;
        }
        if (ev.target.closest('[data-popup-close]')) {
          ev.preventDefault();
          removePopup();
        }
      });
      document.addEventListener('keydown', function (ev) {
        if (ev.key === 'Escape' && popupRoot.parentNode) removePopup();
      });
    }
  }
  /* ---------------------------------- v5 네티즌 의견(댓글) — 0/300자 카운터 · 캡차 새로고침 · 등록 ---------------------------------- */
  document.querySelectorAll('[data-comments]').forEach(function (root) {
    var form = root.querySelector('[data-comment-form]');
    if (!form) return;
    var articleId = root.getAttribute('data-article-id');
    var isMember = root.getAttribute('data-member') === '1';
    var viewerName = root.getAttribute('data-viewer-name') || '';
    var memberCsrf = root.getAttribute('data-csrf') || '';
    var nameInput = form.querySelector('input[name="author_name"]');
    var contentInput = form.querySelector('[data-comment-content]');
    var answerInput = form.querySelector('[data-captcha-answer]');
    var tokenInput = form.querySelector('[data-captcha-token]');
    var capImg = form.querySelector('[data-captcha-img]');
    var capBtn = form.querySelector('[data-captcha-refresh]');
    var counter = form.querySelector('[data-comment-counter]');
    var alertEl = form.querySelector('[data-comment-alert]');
    var list = root.querySelector('[data-comment-list]');
    var emptyEl = root.querySelector('[data-comment-empty]');
    var countEl = root.querySelector('[data-comment-count]');
    var showAlert = function (msg) { if (!alertEl) return; alertEl.textContent = msg || ''; alertEl.hidden = !msg; };
    if (contentInput && counter) {
      var syncCount = function () { counter.textContent = contentInput.value.length + '/300자'; };
      contentInput.addEventListener('input', syncCount);
      syncCount();
    }
    var refreshCaptcha = function () {
      fetch('/api/captcha', { headers: { Accept: 'application/json' }, cache: 'no-store' })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          if (!j || !j.ok) return;
          if (tokenInput) tokenInput.value = j.token;
          if (capImg) capImg.src = j.svg_url + '?t=' + Date.now();
          if (answerInput) answerInput.value = '';
        })
        .catch(function () { /* ignore */ });
    };
    if (capBtn) capBtn.addEventListener('click', refreshCaptcha);
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      showAlert('');
      var authorName = isMember ? (viewerName || '') : (nameInput ? nameInput.value : '').trim();
      var content = (contentInput ? contentInput.value : '').trim();
      var answer = isMember ? '' : (answerInput ? answerInput.value : '').trim();
      if (!isMember && (authorName.length < 2 || authorName.length > 20)) { showAlert('작성자명은 2~20자로 입력해 주세요.'); if (nameInput) nameInput.focus(); return; }
      if (!content) { showAlert('의견 내용을 입력해 주세요.'); if (contentInput) contentInput.focus(); return; }
      if (content.length > 300) { showAlert('의견은 최대 300자까지 입력할 수 있습니다.'); return; }
      if (!isMember && !answer) { showAlert('스팸방지 그림 문자를 입력해 주세요.'); if (answerInput) answerInput.focus(); return; }
      var btn = form.querySelector('.cm-submit');
      if (btn) btn.disabled = true;
      fetch('/api/articles/' + encodeURIComponent(articleId) + '/comments', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ author_name: authorName, content: content, captcha_token: tokenInput ? tokenInput.value : '', captcha_answer: answer }),
      }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (res) {
          if (btn) btn.disabled = false;
          if (!res.ok || !res.j || !res.j.ok) {
            showAlert((res.j && res.j.message) || '의견을 등록하지 못했습니다.');
            refreshCaptcha();
            return;
          }
          var c = res.j.comment;
          if (list) {
            var li = document.createElement('li');
            li.className = 'comment-item'; li.setAttribute('data-comment-id', c.id);
            var head = document.createElement('div'); head.className = 'cm-item-head';
            var av = document.createElement('span'); av.className = 'cm-avatar'; av.setAttribute('aria-hidden', 'true'); av.textContent = Array.from(String(c.author_name || 'ㅇ'))[0];
            var meta = document.createElement('div'); meta.className = 'cm-item-meta';
            var strong = document.createElement('strong'); strong.className = 'cm-author'; strong.textContent = c.author_name;
            var tm = document.createElement('time'); tm.textContent = (c.created_at || '').slice(0, 16).replace('T', ' ').replace(/-/g, '.');
            meta.appendChild(strong); meta.appendChild(tm); head.appendChild(av); head.appendChild(meta);
            var p = document.createElement('p'); p.className = 'cm-text'; p.textContent = c.content;
            li.appendChild(head); li.appendChild(p);
            if (res.j.can_delete && memberCsrf) {
              var delForm = document.createElement('form');
              delForm.method = 'post'; delForm.action = '/comments/' + encodeURIComponent(c.id) + '/delete'; delForm.className = 'cm-del-form';
              var csrfIn = document.createElement('input'); csrfIn.type = 'hidden'; csrfIn.name = '_csrf'; csrfIn.value = memberCsrf; delForm.appendChild(csrfIn);
              var delBtn = document.createElement('button'); delBtn.type = 'submit'; delBtn.className = 'cm-del-btn'; delBtn.textContent = '삭제'; delForm.appendChild(delBtn);
              head.appendChild(delForm);
            }
            list.insertBefore(li, list.firstChild);
          }
          if (emptyEl) emptyEl.hidden = true;
          if (countEl) countEl.innerHTML = '총 <b>' + (res.j.count || 0) + '</b>개';
          if (contentInput) { contentInput.value = ''; if (counter) counter.textContent = '0/300자'; }
          if (answerInput) answerInput.value = '';
          toast('의견이 등록되었습니다');
          refreshCaptcha();
        })
        .catch(function () { if (btn) btn.disabled = false; showAlert('서버와 통신하지 못했습니다. 잠시 후 다시 시도해 주세요.'); });
    });
  });

  /* ---------------------------------- v14.16 최종편집 시각(KST) — 서버 초기값을 1초마다 현재 Asia/Seoul 시각으로 갱신 ---------------------------------- */
  (function initKstClock() {
    var els = document.querySelectorAll('[data-kst-now]');
    if (!els.length) return;
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    var stamp = function () {
      var d = new Date(Date.now() + 9 * 3600 * 1000);
      return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()) + ' ' + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes());
    };
    var lastName = '';
    var tick = function () {
      var s = stamp();
      if (s === lastName) return; // v14.20: 분이 바뀔 때만 갱신(번역기와 매초 재번역 충돌·깜빡임 방지)
      lastName = s;
      for (var i = 0; i < els.length; i += 1) els[i].textContent = s;
    };
    tick();
    setInterval(tick, 1000);
  })();

  /* ---------------------------------- v14.20 기사 상세 — 사진 돋보기·라이트박스 + 세로/안내 포스터 좌측 420px ---------------------------------- */
  (function initArticlePhotos() {
    var root = document.querySelector('.article-page');
    if (!root) return;
    var imgs = Array.prototype.slice.call(root.querySelectorAll('.art-figure img, .art-body img'));
    if (!imgs.length) return;
    var ZOOM_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"></circle><path d="M15.5 15.5L21 21"></path><path d="M8 10.5h5M10.5 8v5"></path></svg>';
    var entries = [];
    imgs.forEach(function (img) {
      var wrap = img.parentElement;
      if (!(wrap && wrap.classList && wrap.classList.contains('art-zoom-wrap'))) {
        wrap = document.createElement('span');
        wrap.className = 'art-zoom-wrap';
        img.parentNode.insertBefore(wrap, img);
        wrap.appendChild(img);
      }
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'art-zoom-btn';
      btn.setAttribute('aria-label', '사진 크게 보기');
      btn.setAttribute('data-zoom-open', '');
      btn.innerHTML = ZOOM_SVG;
      wrap.appendChild(btn);
      var applyShape = function () {
        if (!img.naturalWidth || !img.naturalHeight) return;
        var portrait = img.naturalHeight >= img.naturalWidth * 0.85;
        wrap.classList.toggle('is-portrait', portrait);
        wrap.classList.toggle('is-landscape', !portrait);
      };
      if (img.complete && img.naturalWidth) applyShape();
      else img.addEventListener('load', applyShape);
      img.addEventListener('error', function () { wrap.classList.add('is-broken'); });
      entries.push({ img: img, wrap: wrap });
      wrap.setAttribute('data-zoom-index', String(entries.length - 1));
    });

    var lb = document.createElement('div');
    lb.className = 'art-lightbox';
    lb.setAttribute('role', 'dialog');
    lb.setAttribute('aria-modal', 'true');
    lb.setAttribute('aria-label', '사진 크게 보기');
    lb.hidden = true;
    lb.innerHTML = '<div class="art-lb-dim" data-lb-close></div>'
      + '<figure class="art-lb-stage"><img class="art-lb-img" alt=""><figcaption class="art-lb-cap"></figcaption></figure>'
      + '<button type="button" class="art-lb-close" data-lb-close aria-label="닫기">×</button>'
      + '<button type="button" class="art-lb-nav art-lb-prev" data-lb-prev aria-label="이전 사진">‹</button>'
      + '<button type="button" class="art-lb-nav art-lb-next" data-lb-next aria-label="다음 사진">›</button>'
      + '<span class="art-lb-count"></span>';
    document.body.appendChild(lb);
    var lbImg = lb.querySelector('.art-lb-img');
    var lbCap = lb.querySelector('.art-lb-cap');
    var lbCount = lb.querySelector('.art-lb-count');
    var lbPrev = lb.querySelector('[data-lb-prev]');
    var lbNext = lb.querySelector('[data-lb-next]');
    var cur = 0;
    var lastFocus = null;
    var open = function (idx) {
      if (idx < 0 || idx >= entries.length) return;
      cur = idx;
      var e = entries[idx];
      lbImg.src = e.img.currentSrc || e.img.src;
      lbImg.alt = e.img.alt || '';
      var fig = e.img.closest('figure');
      var cap = fig ? fig.querySelector('figcaption') : null;
      lbCap.textContent = cap ? cap.textContent.trim() : '';
      lbCap.hidden = !cap;
      lbCount.textContent = entries.length > 1 ? (idx + 1) + ' / ' + entries.length : '';
      lbPrev.hidden = entries.length < 2;
      lbNext.hidden = entries.length < 2;
      lastFocus = document.activeElement;
      lb.hidden = false;
      document.documentElement.classList.add('lb-open');
      lb.querySelector('.art-lb-close').focus();
    };
    var close = function () {
      if (lb.hidden) return;
      lb.hidden = true;
      document.documentElement.classList.remove('lb-open');
      if (lastFocus && lastFocus.focus) lastFocus.focus();
    };
    var step = function (d) {
      if (entries.length < 2) return;
      open((cur + d + entries.length) % entries.length);
    };
    root.addEventListener('click', function (ev) {
      var wrap = ev.target.closest ? ev.target.closest('.art-zoom-wrap') : null;
      if (!wrap) return;
      var idx = parseInt(wrap.getAttribute('data-zoom-index'), 10);
      if (!isFinite(idx)) return;
      ev.preventDefault();
      open(idx);
    });
    lb.addEventListener('click', function (ev) {
      if (ev.target.closest('[data-lb-close]')) { close(); return; }
      if (ev.target.closest('[data-lb-prev]')) { step(-1); return; }
      if (ev.target.closest('[data-lb-next]')) { step(1); return; }
    });
    document.addEventListener('keydown', function (ev) {
      if (lb.hidden) return;
      if (ev.key === 'Escape') close();
      else if (ev.key === 'ArrowLeft') step(-1);
      else if (ev.key === 'ArrowRight') step(1);
    });
  })();

  /* ---------------------------------- v14.20 기사 상세 — 스크롤 고정 제목 바(로고 + 제목) ---------------------------------- */
  (function initArtStickyBar() {
    var bar = document.querySelector('[data-art-sticky]');
    var title = document.querySelector('.art-title');
    if (!bar || !title) return;
    var header = document.querySelector('.site-header');
    var nav = header ? header.querySelector('.nav-classic, .nav-mag, .nav-brief, .nav-feed') : null;
    var update = function () {
      var navRect = nav ? nav.getBoundingClientRect() : null;
      var navBottom = 0;
      if (navRect) {
        // 메뉴 줄이 상단 고정(is-nav-pinned)일 때는 그 높이 아래에 바를 붙인다. (아니면 화면 맨 위)
        navBottom = header.classList.contains('is-nav-pinned') ? Math.max(0, Math.round(navRect.bottom)) : 0;
      }
      bar.style.top = navBottom + 'px';
      var show = title.getBoundingClientRect().bottom < navBottom + 4 && window.pageYOffset > 60;
      if (show === bar.classList.contains('is-show')) return;
      bar.classList.toggle('is-show', show);
      bar.setAttribute('aria-hidden', show ? 'false' : 'true');
    };
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    window.addEventListener('load', update);
    update();
  })();

  /* ---------------------------------- v14.22 푸터 맨 위로(^) 버튼 — 누르면 맨 위로 부드럽게 올라간다 ---------------------------------- */
  (function initToTop() {
    var btns = document.querySelectorAll('.to-top');
    if (!btns.length) return;
    var toTop = function (ev) {
      ev.preventDefault();
      var reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
      try { window.scrollTo({ top: 0, left: 0, behavior: reduce ? 'auto' : 'smooth' }); }
      catch (e) { window.scrollTo(0, 0); }
    };
    for (var i = 0; i < btns.length; i += 1) btns[i].addEventListener('click', toTop);
  })();
})();
/* v14.55: 공개 화면 삭제 폼 확인창 (본인 댓글 삭제 등) */
document.querySelectorAll('form[data-confirm]').forEach(function (form) {
  form.addEventListener('submit', function (ev) {
    if (form.getAttribute('data-confirmed') === '1') return;
    var msg = form.getAttribute('data-confirm') || '계속하시겠습니까?';
    if (!window.confirm(msg)) { ev.preventDefault(); return; }
    form.setAttribute('data-confirmed', '1');
  });
});


/* ---------------------------------- v15.10: 홈 히어로 세로·정사각형 사진 자동 감지 → 블러 배경 + contain ---------------------------------- */
/* 큰 히어로 칸(가로 롤링 .roll-slide · 피드 커버 .fh-box · 캐러셀 .hc-slide · 브리핑 리드 .brief-lead-thumb)의
   사진이 세로·정사각형(naturalHeight > naturalWidth * 0.9)이면, 얼굴이 잘리지 않도록 같은 사진을 흐리게 깐
   배경(--hero-bg) 위에 원본 비율(object-fit: contain)로 온전히 보여 준다. 가로 사진은 기존 cover 그대로. */
(function initHeroPortrait() {
  var HERO_IMG = '.mag-roll .roll-slide > img, .feed-hero .fh-box .fh-photo > img, .hero-carousel .hc-slide > img, .brief-lead-thumb > img';
  var apply = function (img) {
    if (!img || !img.naturalWidth || !img.naturalHeight) return;
    var slide = img.closest('.roll-slide, .fh-box, .hc-slide, .brief-lead-thumb');
    if (!slide) return;
    var portrait = img.naturalHeight > img.naturalWidth * 0.9;
    slide.classList.toggle('is-portrait', portrait);
    if (portrait) {
      var url = String(img.currentSrc || img.src || '').replace(/"/g, '%22');
      if (url) slide.style.setProperty('--hero-bg', 'url("' + url + '")');
    } else {
      slide.style.removeProperty('--hero-bg');
    }
  };
  var imgs = document.querySelectorAll(HERO_IMG);
  for (var i = 0; i < imgs.length; i += 1) {
    (function (img) {
      if (img.complete && img.naturalWidth) apply(img);
      else img.addEventListener('load', function () { apply(img); });
    })(imgs[i]);
  }
})();

/* ---------------------------------- v15.20: 홈 '| 오피니언' 대표 인물 사진 — 세로·정사각형이면 원본 비율(contain) + 은은한 블러 배경 ---------------------------------- */
/* 사진 틀 크기·비율·위아래 배치는 그대로 두고, 세로·정사각형 인물(증명)사진은 얼굴·턱·어깨가 잘리지 않도록
   원본 비율 그대로(object-fit: contain) 가운데에 담는다. 뒤에는 같은 사진을 은은하게 흐린 배경(--op-bg · blur(20px) brightness(.72))을 깐다.
   · 굿뉴스365(D타입 홈) '| 오피니언' 칸 대표 사진: .feed-local-col.is-opinion .feed-local-lead .feed-card-thumb
   · 시사픽(B타입 홈) '| 오피니언' 판 대표 필자 사진: .home-magazine .mag-side .opinion-panel .op-thumb
   가로 사진은 기존 cover 그대로. */
(function initOpinionLeadPortrait() {
  var SELECTORS = [
    '.feed-local-col.is-opinion .feed-local-lead .feed-card-thumb > img',
    '.feed-local-col[data-region="opinion"] .feed-local-lead .feed-card-thumb > img',
    '.home-magazine .mag-side .opinion-panel .op-thumb > img'
  ];
  var imgs = [];
  for (var s = 0; s < SELECTORS.length; s += 1) {
    var found = document.querySelectorAll(SELECTORS[s]);
    for (var k = 0; k < found.length; k += 1) {
      if (imgs.indexOf(found[k]) === -1) imgs.push(found[k]);
    }
  }
  var apply = function (img) {
    if (!img || !img.naturalWidth || !img.naturalHeight) return;
    var box = img.closest('.feed-card-thumb, .op-thumb');
    if (!box) return;
    var portrait = img.naturalHeight > img.naturalWidth * 0.9;
    box.classList.toggle('is-portrait', portrait);
    if (portrait) {
      var url = String(img.currentSrc || img.src || '').replace(/"/g, '%22');
      if (url) box.style.setProperty('--op-bg', 'url("' + url + '")');
    } else {
      box.style.removeProperty('--op-bg');
    }
  };
  for (var i = 0; i < imgs.length; i += 1) {
    (function (img) {
      if (img.complete && img.naturalWidth) apply(img);
      else img.addEventListener('load', function () { apply(img); });
    })(imgs[i]);
  }
})();
