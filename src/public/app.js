/* Reader interactions: ticker rotation, share copy, print, toast. */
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
      // 트랙 좌우 패딩(2px) 때문에 scroll-snap이 2px에서 멈출 수 있어 4px를 맨 앞으로 본다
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

  // Breaking ticker rotation (one visible item at a time)
  var tracks = document.querySelectorAll('[data-ticker]');
  tracks.forEach(function (track) {
    var items = track.querySelectorAll('[data-ticker-item]');
    if (items.length < 2) return;
    var idx = 0;
    var paused = false;
    track.addEventListener('mouseenter', function () { paused = true; });
    track.addEventListener('mouseleave', function () { paused = false; });
    setInterval(function () {
      if (paused || document.hidden) return;
      items[idx].classList.remove('is-on');
      idx = (idx + 1) % items.length;
      items[idx].classList.add('is-on');
    }, 4500);
  });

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
