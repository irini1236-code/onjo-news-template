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
})();
