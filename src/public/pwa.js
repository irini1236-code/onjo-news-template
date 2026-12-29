/* 온조 PWA 앱 설치 도우미 (v1)
 *  - /sw.js 서비스 워커 등록
 *  - beforeinstallprompt → 하단 '📱 앱 설치' 바
 *  - iOS Safari → '공유 → 홈 화면에 추가' 1줄 안내
 *  - 푸터 [data-pwa-install] 진입점 → 언제든 설치/안내 */
(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  var DISMISS_KEY = 'onjo_pwa_install_dismissed_at';
  var DISMISS_MS = 14 * 24 * 60 * 60 * 1000;
  var deferred = null;
  var bar = null;
  var guide = null;
  var guideTimer = null;

  function isStandalone() {
    try {
      if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return true;
    } catch (e) { /* ignore */ }
    return window.navigator.standalone === true;
  }
  function isDismissed() {
    try {
      var t = Number(window.localStorage.getItem(DISMISS_KEY) || 0);
      return t > 0 && (Date.now() - t) < DISMISS_MS;
    } catch (e) { return false; }
  }
  function setDismissed() {
    try { window.localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch (e) { /* ignore */ }
  }
  function clearDismissed() {
    try { window.localStorage.removeItem(DISMISS_KEY); } catch (e) { /* ignore */ }
  }
  var ua = String((window.navigator && window.navigator.userAgent) || '');
  var isIOS = /iPad|iPhone|iPod/.test(ua) || (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
  var isAndroid = /Android/i.test(ua);

  /* ---------- 서비스 워커 ---------- */
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      try {
        navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(function () { /* ignore */ });
      } catch (e) { /* ignore */ }
    });
  }

  /* ---------- 하단 설치 바 ---------- */
  function ensureBar() {
    if (bar) return bar;
    bar = document.createElement('div');
    bar.id = 'pwaInstallBar';
    bar.className = 'pwa-install-bar';
    bar.setAttribute('role', 'dialog');
    bar.setAttribute('aria-label', '앱 설치');
    bar.hidden = true;
    bar.innerHTML =
      '<div class="pwa-install-copy">' +
        '<span class="pwa-install-icon" aria-hidden="true">📱</span>' +
        '<span class="pwa-install-text"><strong>앱으로 열기</strong><small>홈 화면에 추가하면 앱처럼 빠르게 열려요</small></span>' +
      '</div>' +
      '<div class="pwa-install-actions">' +
        '<button type="button" class="pwa-install-go" data-pwa-install>📱 앱 설치</button>' +
        '<button type="button" class="pwa-install-close" aria-label="닫기" title="닫기">✕</button>' +
      '</div>';
    document.body.appendChild(bar);
    bar.querySelector('.pwa-install-close').addEventListener('click', function () {
      setDismissed();
      bar.hidden = true;
    });
    return bar;
  }
  function showBar() {
    if (isStandalone() || isDismissed()) return;
    ensureBar().hidden = false;
  }
  function hideBar() { if (bar) bar.hidden = true; }

  /* ---------- 안내 팝업 ---------- */
  function ensureGuide() {
    if (guide) return guide;
    guide = document.createElement('div');
    guide.id = 'pwaInstallGuide';
    guide.className = 'pwa-guide';
    guide.hidden = true;
    guide.innerHTML =
      '<div class="pwa-guide-card" role="dialog" aria-modal="true" aria-labelledby="pwaGuideTitle">' +
        '<p class="pwa-guide-title" id="pwaGuideTitle"><span aria-hidden="true">📱</span> 홈 화면에 앱으로 추가</p>' +
        '<p class="pwa-guide-step"></p>' +
        '<div class="pwa-guide-actions"><button type="button" class="pwa-guide-ok">확인</button></div>' +
      '</div>';
    document.body.appendChild(guide);
    guide.addEventListener('click', function (ev) {
      if (ev.target === guide) hideGuide();
    });
    guide.querySelector('.pwa-guide-ok').addEventListener('click', hideGuide);
    return guide;
  }
  function guideText() {
    if (isIOS) return 'Safari 아래 <b>공유(⬆)</b> 버튼을 누르고 <b>‘홈 화면에 추가’</b>를 선택하면 홈 화면에 앱처럼 설치됩니다.';
    if (isAndroid) return '브라우저 오른쪽 위 <b>⋮</b> 메뉴에서 <b>‘앱 설치’</b> 또는 <b>‘홈 화면에 추가’</b>를 선택하세요.';
    return '주소창 오른쪽의 <b>설치 아이콘</b>을 누르거나 브라우저 메뉴에서 <b>‘앱 설치’</b>를 선택하세요.';
  }
  function showGuide() {
    var g = ensureGuide();
    g.querySelector('.pwa-guide-step').innerHTML = guideText();
    g.hidden = false;
  }
  function hideGuide() { if (guide) guide.hidden = true; }

  /* ---------- 설치 실행 ---------- */
  function promptInstall() {
    if (isStandalone()) { hideBar(); return; }
    if (!deferred) {
      showGuide();
      return;
    }
    var ev = deferred;
    deferred = null;
    hideBar();
    try {
      ev.prompt();
      ev.userChoice.then(function (choice) {
        if (choice && choice.outcome === 'accepted') {
          clearDismissed();
          hideBar();
        } else {
          setDismissed();
          hideBar();
        }
      }).catch(function () { /* ignore */ });
    } catch (e) {
      showGuide();
    }
  }

  window.addEventListener('beforeinstallprompt', function (ev) {
    ev.preventDefault();
    deferred = ev;
    showBar();
  });
  window.addEventListener('appinstalled', function () {
    deferred = null;
    hideBar();
    hideGuide();
    clearDismissed();
    try { window.localStorage.setItem('onjo_pwa_installed', '1'); } catch (e) { /* ignore */ }
    document.querySelectorAll('[data-pwa-install]').forEach(function (el) { if (el.classList.contains('footer-pwa-install')) el.hidden = true; });
  });

  /* ---------- 푸터 등 상시 진입점 ---------- */
  document.addEventListener('click', function (ev) {
    var btn = ev.target && ev.target.closest ? ev.target.closest('[data-pwa-install]') : null;
    if (!btn) return;
    ev.preventDefault();
    if (isStandalone()) { hideBar(); return; }
    promptInstall();
  });

  /* ---------- 초기 상태 ---------- */
  function init() {
    if (isStandalone()) {
      document.querySelectorAll('.footer-pwa-install').forEach(function (el) { el.hidden = true; });
      return;
    }
    // iOS Safari(또는 iOS 브라우저)는 beforeinstallprompt 가 없으므로 1줄 안내를 잠깐 띄운다.
    if (isIOS && !isDismissed()) {
      guideTimer = window.setTimeout(function () {
        var g = ensureGuide();
        if (g.hidden && !deferred) {
          g.querySelector('.pwa-guide-step').innerHTML = 'Safari 아래 <b>공유(⬆)</b> 버튼 → <b>‘홈 화면에 추가’</b>를 누르면 앱처럼 설치됩니다. <button type="button" class="pwa-guide-never" style="border:0;background:none;color:#6b7280;font-size:12px;text-decoration:underline;cursor:pointer;padding:0 2px">다시 보지 않기</button>';
          g.hidden = false;
          var never = g.querySelector('.pwa-guide-never');
          if (never) never.addEventListener('click', function (e2) { e2.stopPropagation(); setDismissed(); hideGuide(); });
        }
      }, 1600);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
