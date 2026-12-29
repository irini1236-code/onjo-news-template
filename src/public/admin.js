/* Admin CMS interactions: confirm dialogs, copy buttons, color picker, image preview, embargo toggle. */
(function () {
  'use strict';

  document.querySelectorAll('form[data-confirm]').forEach(function (form) {
    form.addEventListener('submit', function (ev) {
      var msg = form.getAttribute('data-confirm') || '계속하시겠습니까?';
      if (!window.confirm(msg)) { ev.preventDefault(); ev.stopImmediatePropagation(); }
    });
  });

  function copy(text, label) {
    if (!text) return;
    var done = function () { flash(label || '복사되었습니다'); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { legacy(text); done(); });
    } else { legacy(text); done(); }
  }
  function legacy(text) {
    var ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.left = '-9999px';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e) { /* ignore */ }
    document.body.removeChild(ta);
  }
  var flashTimer = null;
  function flash(msg) {
    var el = document.getElementById('admToast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'admToast';
      el.style.cssText = 'position:fixed;left:50%;bottom:26px;transform:translateX(-50%);z-index:99;padding:10px 18px;border-radius:999px;background:rgba(17,24,39,.92);color:#fff;font-size:13.5px;font-weight:600;box-shadow:0 16px 40px -16px rgba(0,0,0,.5);transition:opacity .2s;';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.style.opacity = '1';
    clearTimeout(flashTimer);
    flashTimer = setTimeout(function () { el.style.opacity = '0'; }, 2000);
  }

  document.addEventListener('click', function (ev) {
    var btn = ev.target.closest('[data-copy-field]');
    if (btn) {
      var field = document.getElementById(btn.getAttribute('data-copy-field'));
      if (field) copy(field.value || field.textContent, '복사되었습니다');
    }
  });

  // Brand color picker / swatches
  var picker = document.getElementById('brandColorPicker');
  var input = document.getElementById('brandColorInput');
  if (picker && input) {
    picker.addEventListener('input', function () {
      input.value = picker.value.toUpperCase();
      document.querySelectorAll('.swatch').forEach(function (s) { s.classList.toggle('is-active', s.getAttribute('data-color') === input.value.toUpperCase()); });
    });
    input.addEventListener('input', function () {
      var v = input.value.trim().toUpperCase();
      if (/^#[0-9A-F]{6}$/.test(v)) { picker.value = v; }
      document.querySelectorAll('.swatch').forEach(function (s) { s.classList.toggle('is-active', s.getAttribute('data-color') === input.value.trim().toUpperCase()); });
    });
  }
  // v14.15: 강조 색(accent_color) 피커 동기화
  var aPicker = document.getElementById('accentColorPicker');
  var aInput = document.getElementById('accentColorInput');
  if (aPicker && aInput) {
    aPicker.addEventListener('input', function () { aInput.value = aPicker.value.toUpperCase(); });
    aInput.addEventListener('input', function () {
      var av = aInput.value.trim().toUpperCase();
      if (/^#[0-9A-F]{6}$/.test(av)) { aPicker.value = av; }
    });
  }
  document.querySelectorAll('.swatch[data-color]').forEach(function (sw) {
    sw.addEventListener('click', function () {
      var c = sw.getAttribute('data-color');
      if (input) input.value = c;
      if (picker) picker.value = c;
      document.querySelectorAll('.swatch').forEach(function (s) { s.classList.toggle('is-active', s === sw); });
    });
  });

  // Image preview before upload
  document.querySelectorAll('input[type="file"][name="image"], input[type="file"][name="logo"]').forEach(function (fileInput) {
    fileInput.addEventListener('change', function () {
      var f = fileInput.files && fileInput.files[0];
      if (!f) return;
      var box = (fileInput.name === 'logo') ? document.querySelector('.logo-preview') : document.getElementById('imgPreview');
      if (!box) return;
      var url = URL.createObjectURL(f);
      if (f.type.indexOf('video/') === 0) box.innerHTML = '<video src="' + url + '" muted autoplay loop playsinline></video>';
      else box.innerHTML = '<img src="' + url + '" alt="미리보기">';
    });
  });

  // Embargo field visibility in the article editor
  var embargoField = document.getElementById('embargoField');
  var statusRadios = document.querySelectorAll('input[name="status"]');
  function syncEmbargo() {
    if (!embargoField) return;
    var checked = document.querySelector('input[name="status"]:checked');
    var on = checked && checked.value === 'embargo';
    embargoField.style.display = on ? '' : 'none';
    var field = embargoField.querySelector('input');
    if (field) field.required = !!on;
  }
  if (embargoField && statusRadios.length) {
    statusRadios.forEach(function (r) { r.addEventListener('change', syncEmbargo); });
    syncEmbargo();
  }

  // v14.14: 동영상뉴스(article_type=video) 선택 시에만 동영상 iframe·유튜브 URL 입력 칸을 연다.
  var videoField = document.getElementById('videoField');
  var typeRadios = document.querySelectorAll('input[name="article_type"]');
  function syncVideoField() {
    if (!videoField) return;
    var checked = document.querySelector('input[name="article_type"]:checked');
    var on = !!(checked && checked.value === 'video');
    videoField.hidden = !on;
    videoField.style.display = on ? '' : 'none';
  }
  if (videoField && typeRadios.length) {
    typeRadios.forEach(function (r) { r.addEventListener('change', syncVideoField); });
    syncVideoField();
  }
  if (videoField && typeRadios.length) {
    typeRadios.forEach(function (r) { r.addEventListener('change', syncVideoField); });
    syncVideoField();
  }

  // v14.20: D타입 홈 모듈 관리 — 순서 이동(▲/▼)·노출 ON/OFF·개수/높이 옵션을 hidden input(home_modules JSON)으로 직렬화
  var hmList = document.getElementById('homeModulesList');
  var hmInput = document.getElementById('homeModulesInput');
  if (hmList && hmInput) {
    var hmRenumber = function () {
      Array.prototype.forEach.call(hmList.children, function (li, i) {
        var p = li.querySelector('[data-hm-pos]');
        if (p) p.textContent = String(i + 1);
      });
    };
    var hmSerialize = function () {
      var out = [];
      Array.prototype.forEach.call(hmList.children, function (li) {
        var item = {
          id: li.getAttribute('data-hm-id') || '',
          type: li.getAttribute('data-hm-type') || '',
          on: !!(li.querySelector('[data-hm-on]') && li.querySelector('[data-hm-on]').checked),
          opts: {},
        };
        var slug = li.getAttribute('data-hm-slug');
        if (slug) item.slug = slug;
        Array.prototype.forEach.call(li.querySelectorAll('[data-hm-opt]'), function (el) {
          var k = el.getAttribute('data-hm-opt');
          if (el.type === 'checkbox') item.opts[k] = !!el.checked;
          else if (el.type === 'number') { var n = parseInt(el.value, 10); if (isFinite(n)) item.opts[k] = n; }
          else item.opts[k] = el.value;
        });
        out.push(item);
      });
      hmInput.value = JSON.stringify(out);
    };
    hmList.addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-hm-up], [data-hm-down]');
      if (!btn) return;
      var li = btn.closest('.hm-item');
      if (!li) return;
      if (btn.hasAttribute('data-hm-up')) {
        var prev = li.previousElementSibling;
        if (prev) hmList.insertBefore(li, prev);
      } else {
        var next = li.nextElementSibling;
        if (next) hmList.insertBefore(next, li);
      }
      hmRenumber();
      hmSerialize();
    });
    hmList.addEventListener('change', function (ev) {
      var li = ev.target.closest('.hm-item');
      if (li && ev.target.hasAttribute('data-hm-on')) li.classList.toggle('is-off', !ev.target.checked);
      hmSerialize();
    });
    hmList.addEventListener('input', hmSerialize);
    var hmForm = hmInput.closest('form');
    if (hmForm) hmForm.addEventListener('submit', hmSerialize, true);
    hmRenumber();
    hmSerialize();
  }
})();
