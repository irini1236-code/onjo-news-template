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

  // 영상·포토 가로 스트립: 스크롤바 대신 ‹ › 화살표로 카드 한 칸씩 부드럽게 넘기기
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
    prev.addEventListener('click', function () {
      track.scrollBy({ left: -step(), behavior: 'smooth' });
    });
    next.addEventListener('click', function () {
      track.scrollBy({ left: step(), behavior: 'smooth' });
    });
    track.addEventListener('scroll', sync, { passive: true });
    window.addEventListener('resize', sync);
    sync();
  });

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

  /* ---------------------------------- 타입 A: 1~3위 헤드라인 슬라이드 캐러셀 ---------------------------------- */
  document.querySelectorAll('[data-hero-carousel]').forEach(function (root) {
    var track = root.querySelector('[data-hc-track]');
    var slides = Array.prototype.slice.call(root.querySelectorAll('[data-hc-slide]'));
    var dots = Array.prototype.slice.call(root.querySelectorAll('[data-hc-dot]'));
    var copies = Array.prototype.slice.call(root.querySelectorAll('[data-hc-copy]'));
    var prev = root.querySelector('[data-hc-prev]');
    var next = root.querySelector('[data-hc-next]');
    if (!track || slides.length < 2) return;
    var interval = parseInt(root.getAttribute('data-carousel-interval') || '5500', 10) || 5500;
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
    root.addEventListener('mouseleave', function () { paused = false; });
    root.addEventListener('focusin', function () { paused = true; });
    root.addEventListener('focusout', function () { paused = false; });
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
    var interval = parseInt(root.getAttribute('data-roll-interval') || '6000', 10) || 6000;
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
        new window.google.translate.TranslateElement({ pageLanguage: 'ko', includedLanguages: 'en,ja,zh-CN,vi,es', autoDisplay: false }, 'google_translate_element');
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
})();
