/* Admin CMS interactions: confirm dialogs, copy buttons, color picker, image preview, embargo toggle. */
(function () {
  'use strict';
  var quotaCard=document.getElementById('aiQuotaCard'),quotaBusy=false;
  async function pollAiQuota(){
    if(!quotaCard||quotaBusy||document.hidden)return;
    quotaBusy=true;
    try{
      const res=await fetch('/api/admin/ai-usage',{credentials:'same-origin',cache:'no-store'}),j=await res.json(),u=j.usage;
      const fmt=n=>Number(n||0).toLocaleString('ko-KR');
      if(!u||!Number.isSafeInteger(u.used))return;
      const used=quotaCard.querySelector('.ai-quota-used strong'),usedLabel=quotaCard.querySelector('.ai-quota-used span'),pill=quotaCard.querySelector('.ai-quota-pill'),pillStrong=quotaCard.querySelector('.ai-quota-pill strong'),bar=quotaCard.querySelector('.ai-quota-bar'),meta=quotaCard.querySelectorAll('.ai-quota-meta strong'),note=quotaCard.querySelector('.ai-quota-source'),month=quotaCard.querySelector('.ai-quota-month'),parts=String(u.month||'').split('-');
      // v14.42: 본사 무제한 — 이번 달 N건 사용 · 본사 무제한
      if(u.unlimited){
        quotaCard.dataset.month=u.month;quotaCard.dataset.limit='unlimited';quotaCard.dataset.used=u.used;quotaCard.dataset.remaining='unlimited';quotaCard.dataset.unlimited='1';
        quotaCard.classList.add('is-unlimited');quotaCard.classList.remove('is-empty','is-low');
        if(month)month.textContent=parts[0]+'년 '+Number(parts[1])+'월 · 본사 무제한';
        if(used)used.textContent=fmt(u.used);if(usedLabel)usedLabel.textContent='건 사용 · 본사 무제한';
        if(pill){pill.classList.add('is-unlimited');pill.textContent='무제한';}
        if(meta.length===3){meta[0].textContent=fmt(u.used)+'건';meta[1].textContent='무제한';meta[2].textContent='무제한';}
        if(note)note.textContent='본사 무제한';
        return;
      }
      if(!Number.isSafeInteger(u.limit)||!Number.isSafeInteger(u.remaining))return;
      quotaCard.dataset.month=u.month;quotaCard.dataset.limit=u.limit;quotaCard.dataset.used=u.used;quotaCard.dataset.remaining=u.remaining;
      quotaCard.classList.toggle('is-empty',u.remaining===0);quotaCard.classList.toggle('is-low',u.remaining>0&&u.used>=u.limit*.8);
      if(month)month.textContent=parts[0]+'년 '+Number(parts[1])+'월 · 월 한도 '+fmt(u.limit)+'건';
      if(used)used.textContent=fmt(u.used);if(usedLabel)usedLabel.textContent='건 사용 / 월 한도 '+fmt(u.limit)+'건';if(pillStrong)pillStrong.textContent=fmt(u.remaining);
      if(bar){bar.setAttribute('aria-valuenow',u.used);bar.setAttribute('aria-valuemax',u.limit);bar.querySelector('i').style.width=Math.min(100,u.limit?100*u.used/u.limit:100)+'%';}
      if(meta.length===3){meta[0].textContent=fmt(u.used)+'건';meta[1].textContent=fmt(u.limit)+'건';meta[2].textContent=fmt(u.remaining)+'건';}
      if(note)note.textContent=u.source==='license'?'라이선스 서버 동기화':u.source==='license_unavailable'?'라이선스 연결 필요 (AI 작성 중지)':'서버 자체 집계';
    }catch{}finally{quotaBusy=false;}
  }
  if(quotaCard)setInterval(pollAiQuota,10000);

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
  // v14.82: 관리자 로그인 화면 배경색(login_bg_color) 피커 동기화 — 비워 두면(빈 값) 대표 색상 사용
  var lPicker = document.getElementById('loginColorPicker');
  var lInput = document.getElementById('loginColorInput');
  if (lPicker && lInput) {
    lPicker.addEventListener('input', function () { lInput.value = lPicker.value.toUpperCase(); });
    lInput.addEventListener('input', function () {
      var lv = lInput.value.trim().toUpperCase();
      if (/^#[0-9A-F]{6}$/.test(lv)) { lPicker.value = lv; }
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

  // v14.47/14.52: 기사 본문 정렬 4종(양쪽·왼쪽·가운데·오른쪽) — 편집 중인 본문 textarea 미리보기에 즉시 반영
  (function initBodyAlign() {
    var form = document.getElementById('editorForm');
    if (!form) return;
    var ta = form.querySelector('textarea[name="body"]');
    var radios = form.querySelectorAll('input[name="body_align"]');
    if (!ta || !radios.length) return;
    var allowed = { justify: 1, left: 1, center: 1, right: 1 };
    var sync = function () {
      var checked = form.querySelector('input[name="body_align"]:checked');
      var v = checked && allowed[checked.value] ? checked.value : 'justify';
      ta.style.textAlign = v;
      ta.style.textAlignLast = v === 'justify' ? 'left' : v;
      ta.style.textJustify = 'auto';
      ta.style.wordBreak = 'normal';
      ta.style.overflowWrap = 'break-word';
      ta.setAttribute('data-body-align', v);
    };
    Array.prototype.forEach.call(radios, function (r) { r.addEventListener('change', sync); });
    sync();
  })();

  // v14.52: 카테고리 1차 → 2차 연동 드롭다운 — 1차를 바꾸면 2차 목록이 그 하위 카테고리로 즉시 갱신된다.
  // v14.61: 지역(17개 시·도) → 하위분류(시·군·구)도 같은 방식으로 따로 연동한다(별도 데이터 regionTreeData).
  (function initCategoryCascade() {
    function readTree(id) {
      var dataEl = document.getElementById(id);
      if (!dataEl) return [];
      try { return JSON.parse(dataEl.textContent || '[]'); } catch (e) { return []; }
    }
    function bind(tree, pri, sec, labelWithKids, labelNoKids) {
    if (!pri || !sec || !tree.length) return;
    var fill = function (keep) {
      var node = null;
      for (var i = 0; i < tree.length; i++) if (String(tree[i].id) === String(pri.value)) { node = tree[i]; break; }
      var kids = node && node.children ? node.children : [];
      sec.innerHTML = '';
      var none = document.createElement('option');
      none.value = '';
      none.textContent = kids.length ? labelWithKids : labelNoKids;
      sec.appendChild(none);
      kids.forEach(function (k) {
        var o = document.createElement('option');
        o.value = String(k.id);
        o.textContent = k.name;
        if (keep && String(keep) === String(k.id)) o.selected = true;
        sec.appendChild(o);
      });
      sec.disabled = kids.length === 0;
      if (!kids.length) sec.value = '';
    };
    pri.addEventListener('change', function () { fill(''); });
    fill(sec.value);
    }
    bind(readTree('catTreeData'), document.getElementById('catPrimary'), document.getElementById('catSecondary'), '없음 (1차만 적용)', '없음 (하위 없음)');
    bind(readTree('regionTreeData'), document.getElementById('regionPrimary'), document.getElementById('regionSecondary'), '없음 (지역만 적용)', '없음 (지역만 적용)');
  })();

  // v14.52: 기자명 선택 드롭다운 — 고르면 기자 이메일 칸을 그 기자의 이메일로 즉시 채운다(직접 입력도 가능).
  // v14.69: 이름만 입력해도(예: '송경화') 저장 시 '기자'가 자동으로 붙으므로 화면에서도 ‘송경화 기자’로 맞춰 보여 준다.
  (function initReporterPick() {
    var pick = document.querySelector('[data-reporter-pick]');
    if (!pick) return;
    var form = document.getElementById('editorForm');
    var nameEl = form ? form.querySelector('input[name="reporter"]') : null;
    var emailEl = form ? form.querySelector('input[name="reporter_email"]') : null;
    var TITLE_ENDINGS = ['기자', '기자단', '취재기자단', '편집국', '취재팀', '특별취재팀', '보도국', '보도팀', '편집팀', '편집부', '사회부', '정치부', '경제부', '문화부', '사진부', '영상팀', '뉴스룸', '논설위원', '편집위원', '앵커', '객원기자', '명예기자', '시민기자', '통신원', '특파원', '홍보팀', '홍보실', '공보관', '대변인', '취재단', '칼럼니스트', '데스크', '본부', '부장', '국장', '실장', '팀장', '팀', '부', '실', '국'];
    var normReporter = function (raw) {
      var v = String(raw == null ? '' : raw).replace(/^[\s\/／|｜·•]+/, '').replace(/\s+/g, ' ').trim();
      if (!v) return '';
      for (var i = 0; i < TITLE_ENDINGS.length; i += 1) { if (v === TITLE_ENDINGS[i] || v.slice(-TITLE_ENDINGS[i].length) === TITLE_ENDINGS[i]) return v; }
      return v + ' 기자';
    };
    pick.addEventListener('change', function () {
      var v = pick.value;
      if (!v) { if (nameEl) { try { nameEl.focus(); } catch (e) {} } return; }
      if (nameEl) { nameEl.value = normReporter(v); nameEl.dispatchEvent(new Event('input', { bubbles: true })); }
      var opt = pick.options[pick.selectedIndex];
      var em = opt ? (opt.getAttribute('data-email') || '') : '';
      if (emailEl) { emailEl.value = em; emailEl.dispatchEvent(new Event('input', { bubbles: true })); }
    });
    if (nameEl) nameEl.addEventListener('input', function () {
      var typed = normReporter(nameEl.value);
      var match = false;
      for (var i = 0; i < pick.options.length; i++) {
        var ov = pick.options[i].value;
        if (ov && (ov === nameEl.value || normReporter(ov) === typed)) { pick.selectedIndex = i; match = true; break; }
      }
      if (!match) pick.value = '';
    });
  })();

  // v14.95: AI 기사 작성 패널이 체크한 자사 연관 기사를 하단 ‘관련기사’(related_ids) 에 연결할 수 있도록 훅을 공유한다.
  var relatedAddHook = null;
  // v14.68: 관련기사 — 접힘/펼침(details) + 본문 내용 기반 자동 추천 + 좌우 셔틀 박스(체크 → 추가 →/← 삭제).
  //   왼쪽 후보(추천·검색)를 체크해 오른쪽으로 옮긴 기사만 hidden related_ids 로 저장된다. 순서 변경(↑/↓) · 개별 빼기 유지.
  (function initRelatedManager() {
    var card = document.getElementById('relatedCard');
    var input = document.getElementById('relatedIdsInput');
    var list = document.getElementById('relCurrentList');
    if (!card || !input || !list) return;
    var countEl = document.getElementById('relCount');
    var selCountEl = document.getElementById('relSelCount');
    var candCountEl = document.getElementById('relCandCount');
    var searchInput = document.getElementById('relSearchInput');
    var searchBtn = document.getElementById('relSearchBtn');
    var suggestBtn = document.getElementById('relSuggestBtn');
    var results = document.getElementById('relResults');
    var status = document.getElementById('relSearchStatus');
    var addBtn = document.getElementById('relAddBtn');
    var removeBtn = document.getElementById('relRemoveBtn');
    var endpoint = card.getAttribute('data-search-endpoint') || '/admin/api/articles/search';
    var suggestEndpoint = card.getAttribute('data-suggest-endpoint') || '/admin/api/articles/related-suggest';
    var currentId = card.getAttribute('data-current-id') || '';
    var csrf = card.getAttribute('data-csrf') || '';
    var form = document.getElementById('editorForm');
    var state = [];
    var candidates = [];
    var candMode = '';
    var checkedCand = {};
    var checkedSel = {};
    var suggestLoaded = false;
    var suggestBusy = false;
    var EMPTY_SEL_MSG = '아직 붙인 관련기사가 없습니다. 왼쪽 추천 후보를 체크해 [추가 →]를 누르거나, 위 검색창에서 제목·기사 번호로 찾아 추가하세요.';
    Array.prototype.forEach.call(list.querySelectorAll('li[data-id]'), function (li) {
      state.push({ id: Number(li.getAttribute('data-id')), title: li.getAttribute('data-title') || '', meta: li.getAttribute('data-meta') || '' });
    });
    var escHtml = function (x) { return String(x == null ? '' : x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
    var setStatus = function (msg, kind) { if (!status) return; status.textContent = msg || ''; status.className = 'rel-search-status' + (kind ? ' is-' + kind : ''); };
    var metaOf = function (it) {
      var date = String(it.published_at || '').slice(0, 10);
      return '#' + Number(it.id) + (date ? ' · ' + date : '')
        + (it.parent_category_name ? ' · ' + it.parent_category_name : '')
        + (it.category_name ? ' › ' + it.category_name : '')
        + (it.status && it.status !== 'published' ? ' · ' + (it.status === 'draft' ? '출력대기' : it.status === 'embargo' ? '엠바고' : it.status) : '');
    };
    var mapItem = function (it) {
      return { id: Number(it.id), title: String(it.title || ''), meta: metaOf(it), matched: Array.isArray(it.matched) ? it.matched : [] };
    };
    var inState = function (id) { for (var i = 0; i < state.length; i += 1) if (state[i].id === id) return true; return false; };
    var checkedCandIds = function () {
      var out = [];
      for (var i = 0; i < candidates.length; i += 1) {
        var id = candidates[i].id;
        if (checkedCand[id] && !inState(id) && out.indexOf(id) < 0) out.push(id);
      }
      return out;
    };
    var checkedSelIds = function () {
      var out = [];
      for (var i = 0; i < state.length; i += 1) if (checkedSel[state[i].id]) out.push(state[i].id);
      return out;
    };
    var updateButtons = function () {
      if (addBtn) addBtn.disabled = checkedCandIds().length === 0;
      if (removeBtn) removeBtn.disabled = checkedSelIds().length === 0;
    };
    var renderCandidates = function () {
      if (!results) { updateButtons(); return; }
      var visible = candidates.filter(function (c) { return !inState(c.id); });
      if (candCountEl) candCountEl.textContent = visible.length ? visible.length + '건' : '';
      if (!visible.length) {
        var msg = candMode === 'search' ? '검색 결과가 없습니다.' : (candMode === 'suggest' ? '추천 후보가 없습니다. 검색창에서 직접 찾아 보세요.' : '‘관련기사’를 펼치면 제목·본문 내용이 비슷한 기사를 자동으로 추천합니다.');
        results.innerHTML = '<li class="rel-empty" id="relCandEmpty">' + escHtml(msg) + '</li>';
        updateButtons();
        return;
      }
      // v14.69: 후보는 ‘체크박스 + 제목’만 — ID·메타·키워드 배지는 표시하지 않고 툴팁(title)으로만 남긴다.
      results.innerHTML = visible.map(function (it) {
        var checked = checkedCand[it.id] ? ' checked' : '';
        return '<li class="rel-result-item" data-id="' + it.id + '" data-title="' + escHtml(it.title) + '" data-meta="' + escHtml(it.meta) + '">'
          + '<label class="rel-check" title="선택"><input type="checkbox" data-rel-cand-check value="' + it.id + '" aria-label="' + escHtml(it.title) + ' 선택"' + checked + '></label>'
          + '<span class="rel-cur-title" title="' + escHtml(it.title + (it.meta ? ' · ' + it.meta : '')) + '">' + escHtml(it.title) + '</span></li>';
      }).join('');
      updateButtons();
    };
    var sync = function () {
      input.value = state.map(function (x) { return x.id; }).join(',');
      if (countEl) countEl.textContent = state.length + '건';
      if (selCountEl) selCountEl.textContent = state.length + '건';
      var keep = {};
      state.forEach(function (x) { if (checkedSel[x.id]) keep[x.id] = true; });
      checkedSel = keep;
      if (!state.length) {
        list.innerHTML = '<li class="rel-empty" id="relEmpty">' + escHtml(EMPTY_SEL_MSG) + '</li>';
      } else {
        list.innerHTML = state.map(function (x, i) {
          var checked = checkedSel[x.id] ? ' checked' : '';
          return '<li class="rel-cur-item" data-id="' + x.id + '" data-title="' + escHtml(x.title) + '" data-meta="' + escHtml(x.meta) + '">'
            + '<label class="rel-check" title="선택"><input type="checkbox" data-rel-sel-check value="' + x.id + '" aria-label="' + escHtml(x.title) + ' 선택"' + checked + '></label>'
            + '<span class="rel-cur-title" title="' + escHtml(x.title + (x.meta ? ' · ' + x.meta : '')) + '">' + escHtml(x.title) + '</span>'
            + '<span class="rel-cur-tools"><button type="button" class="btn-adm btn-adm-xs btn-adm-ghost" data-rel-up title="위로" aria-label="위로"' + (i === 0 ? ' disabled' : '') + '>↑</button>'
            + '<button type="button" class="btn-adm btn-adm-xs btn-adm-ghost" data-rel-down title="아래로" aria-label="아래로"' + (i === state.length - 1 ? ' disabled' : '') + '>↓</button>'
            + '<button type="button" class="btn-adm btn-adm-xs btn-adm-danger" data-rel-remove title="빼기" aria-label="빼기">빼기</button></span></li>';
        }).join('');
      }
      renderCandidates();
      updateButtons();
    };
    // v14.95: AI 기사 작성 패널에서 체크한 자사 최근 연관 기사를 오른쪽 ‘선택된 관련기사’에 추가한다.
    relatedAddHook = function (items) {
      var added = 0;
      (items || []).forEach(function (it) {
        var id = Number(it && it.id);
        if (!id || inState(id)) return;
        state.push({ id: id, title: String(it.title || ''), meta: String(it.meta || '') });
        added += 1;
      });
      if (added) sync();
      return added;
    };
    list.addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('[data-rel-up],[data-rel-down],[data-rel-remove]') : null;
      if (!btn) return;
      var li = btn.closest('li[data-id]');
      if (!li) return;
      var id = Number(li.getAttribute('data-id'));
      var idx = -1;
      for (var i = 0; i < state.length; i += 1) if (state[i].id === id) { idx = i; break; }
      if (idx < 0) return;
      if (btn.hasAttribute('data-rel-remove')) { state.splice(idx, 1); delete checkedSel[id]; }
      else if (btn.hasAttribute('data-rel-up') && idx > 0) { var t = state[idx - 1]; state[idx - 1] = state[idx]; state[idx] = t; }
      else if (btn.hasAttribute('data-rel-down') && idx < state.length - 1) { var t2 = state[idx + 1]; state[idx + 1] = state[idx]; state[idx] = t2; }
      sync();
    });
    list.addEventListener('change', function (ev) {
      var cb = ev.target;
      if (!cb || !cb.hasAttribute || !cb.hasAttribute('data-rel-sel-check')) return;
      var id = Number(cb.value);
      if (cb.checked) checkedSel[id] = true; else delete checkedSel[id];
      updateButtons();
    });
    if (results) results.addEventListener('change', function (ev) {
      var cb = ev.target;
      if (!cb || !cb.hasAttribute || !cb.hasAttribute('data-rel-cand-check')) return;
      var id = Number(cb.value);
      if (cb.checked) checkedCand[id] = true; else delete checkedCand[id];
      updateButtons();
    });
    if (addBtn) addBtn.addEventListener('click', function () {
      var ids = checkedCandIds();
      if (!ids.length) { setStatus('왼쪽 후보에서 관련기사로 추가할 기사를 먼저 체크해 주세요.', 'err'); return; }
      var added = 0;
      ids.forEach(function (id) {
        var c = null;
        for (var i = 0; i < candidates.length; i += 1) if (candidates[i].id === id) { c = candidates[i]; break; }
        if (!c || inState(id)) return;
        state.push({ id: c.id, title: c.title, meta: c.meta });
        added += 1;
      });
      checkedCand = {};
      sync();
      setStatus(added + '건을 관련기사에 추가했습니다. ‘저장’을 눌러야 기사에 반영됩니다.', 'ok');
    });
    if (removeBtn) removeBtn.addEventListener('click', function () {
      var ids = checkedSelIds();
      if (!ids.length) { setStatus('오른쪽 관련기사에서 뺄 기사를 먼저 체크해 주세요.', 'err'); return; }
      state = state.filter(function (x) { return ids.indexOf(x.id) < 0; });
      checkedSel = {};
      sync();
      setStatus(ids.length + '건을 관련기사에서 뺐습니다. ‘저장’을 눌러야 기사에 반영됩니다.', 'ok');
    });
    var doSearch = function () {
      var q = searchInput ? String(searchInput.value || '').trim() : '';
      if (!q) { setStatus('찾을 기사 제목·키워드나 기사 번호(ID)를 입력해 주세요.', 'err'); if (searchInput) searchInput.focus(); return; }
      candMode = 'search'; checkedCand = {};
      setStatus('찾는 중…', 'info');
      if (results) results.innerHTML = '<li class="rel-empty">찾는 중…</li>';
      fetch(endpoint + '?q=' + encodeURIComponent(q) + (currentId ? '&exclude=' + encodeURIComponent(currentId) : ''), { credentials: 'same-origin', cache: 'no-store', headers: { 'X-Requested-With': 'fetch' } })
        .then(function (r) { return r.json().catch(function () { return { ok: false, message: '응답을 읽을 수 없습니다.' }; }); })
        .then(function (d) {
          if (!d || !d.ok) { candidates = []; renderCandidates(); setStatus((d && d.message) || '찾기에 실패했습니다.', 'err'); return; }
          candidates = (d.items || []).map(mapItem);
          renderCandidates();
          if (!candidates.length) setStatus('‘' + q + '’ 검색 결과가 없습니다.', 'err');
          else setStatus('검색 결과 ' + candidates.length + '건 — 체크한 뒤 [추가 →]를 누르면 관련기사로 연결됩니다.', 'ok');
        })
        .catch(function () { candidates = []; renderCandidates(); setStatus('네트워크 오류로 찾기에 실패했습니다.', 'err'); });
    };
    var formValue = function (name) {
      var el = form ? form.querySelector('[name="' + name + '"]') : null;
      return el ? String(el.value || '') : '';
    };
    var loadSuggest = function (force) {
      if (suggestBusy) return;
      if (!force && suggestLoaded) return;
      var payload = {
        exclude: currentId || '',
        title: formValue('title').slice(0, 300),
        subtitle: formValue('subtitle').slice(0, 400),
        tags: formValue('tags').slice(0, 300),
        body: formValue('body').slice(0, 20000),
        selected: state.map(function (x) { return x.id; }).join(',')
      };
      if (!(payload.title + payload.subtitle + payload.tags + payload.body).trim()) {
        candMode = 'suggest';
        setStatus('제목·본문을 입력한 뒤 ‘추천 다시’를 누르면 내용이 비슷한 기사를 찾아 드립니다.', 'info');
        return;
      }
      suggestBusy = true; suggestLoaded = true; candMode = 'suggest'; checkedCand = {};
      if (suggestBtn) suggestBtn.disabled = true;
      setStatus('본문 내용이 비슷한 기사를 찾는 중…', 'info');
      if (results && !candidates.length) results.innerHTML = '<li class="rel-empty">추천 불러오는 중…</li>';
      fetch(suggestEndpoint, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf, 'X-Requested-With': 'fetch' }, body: JSON.stringify(payload) })
        .then(function (r) { return r.json().catch(function () { return { ok: false, message: '응답을 읽을 수 없습니다.' }; }); })
        .then(function (d) {
          suggestBusy = false; if (suggestBtn) suggestBtn.disabled = false;
          if (!d || !d.ok) { candidates = []; renderCandidates(); setStatus((d && d.message) || '추천을 불러오지 못했습니다. 검색으로 찾아 주세요.', 'err'); return; }
          candidates = (d.items || []).map(mapItem);
          renderCandidates();
          if (!candidates.length) setStatus('본문과 비슷한 기사를 찾지 못했습니다. 검색창에서 키워드나 기사 번호로 찾아 보세요.', 'err');
          else setStatus('본문 내용과 비슷한 기사 ' + candidates.length + '건을 추천했습니다. 체크한 뒤 [추가 →]를 누르세요.', 'ok');
        })
        .catch(function () {
          suggestBusy = false; if (suggestBtn) suggestBtn.disabled = false;
          candidates = []; renderCandidates();
          setStatus('네트워크 오류로 추천을 불러오지 못했습니다. 검색으로 찾아 주세요.', 'err');
        });
    };
    if (searchBtn) searchBtn.addEventListener('click', doSearch);
    if (searchInput) searchInput.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); doSearch(); } });
    if (suggestBtn) suggestBtn.addEventListener('click', function () { loadSuggest(true); });
    card.addEventListener('toggle', function () { if (card.open && !suggestLoaded) loadSuggest(false); });
    sync();
  })();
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
  var hmRenumber = null;
  var hmSerialize = null;
  if (hmList && hmInput) {
    hmRenumber = function () {
      Array.prototype.forEach.call(hmList.children, function (li, i) {
        var p = li.querySelector('[data-hm-pos]');
        if (p) p.textContent = String(i + 1);
      });
    };
    hmSerialize = function () {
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
      var btn = ev.target.closest('[data-hm-up], [data-hm-down], [data-hm-del]');
      if (!btn) return;
      var li = btn.closest('.hm-item');
      if (!li) return;
      if (btn.hasAttribute('data-hm-del')) {
        // v15.04: 모듈 빼기 — 목록에서 빼고, 다시 ‘모듈 추가’ 목록에 넣는다.
        var delType = li.getAttribute('data-hm-type') || '';
        li.remove();
        if (delType && delType !== 'cat_feed') hmAddOption(delType);
        if (hmAddSel && hmAddBtn) hmAddBtn.disabled = !hmAddSel.value;
        hmRenumber();
        hmSerialize();
        return;
      }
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

  // v15.04: 홈 모듈 ‘끼우기’ — 비어 있는 모듈을 골라 목록 맨 아래에 추가(그 뒤 ▲로 원하는 자리로 이동) · 빼기는 [data-hm-del]
  var hmList2 = document.getElementById('homeModulesList');
  var hmAddSel = document.getElementById('homeModuleAddSelect');
  var hmAddBtn = document.getElementById('homeModuleAddBtn');
  var hmTpls = document.getElementById('homeModuleTemplates');
  var hmAddOption = function (type) {
    if (!hmAddSel || !hmTpls || !type) return;
    for (var i = 0; i < hmAddSel.options.length; i += 1) if (hmAddSel.options[i].value === type || hmAddSel.options[i].value === '') return;
    var tpl = hmTpls.querySelector('[data-hm-template="' + type + '"]');
    if (!tpl || !tpl.content) return;
    var nm = tpl.content.querySelector('.hm-name');
    var label = nm ? String(nm.childNodes[0].textContent || type).trim() : type;
    var opt = document.createElement('option');
    opt.value = type; opt.textContent = label;
    hmAddSel.appendChild(opt);
  };
  if (hmList2 && hmAddSel && hmAddBtn && hmTpls) {
    hmAddBtn.disabled = !hmAddSel.value;
    hmAddBtn.addEventListener('click', function () {
      var type = hmAddSel.value;
      if (!type) return;
      var tpl = hmTpls.querySelector('[data-hm-template="' + type + '"]');
      if (!tpl || !tpl.content) return;
      var li = tpl.content.firstElementChild.cloneNode(true);
      hmList2.appendChild(li);
      var cur = hmAddSel.options[hmAddSel.selectedIndex];
      if (cur) cur.remove();
      hmAddBtn.disabled = !hmAddSel.value;
      if (hmRenumber) hmRenumber();
      if (hmSerialize) hmSerialize();
    });
  }

  // Manual edit assistant. Never save or publish automatically; preserve all other editor fields.
  (function initAiEditor(){
    var panel=document.getElementById('aiEditorTools'), form=document.getElementById('editorForm');
    if(!panel||!form)return;
    var get=function(id){return document.getElementById(id);};
    var field=function(n){return form.querySelector('[name="'+n+'"]');};
    var val=function(n){var e=field(n);return e?String(e.value||''):'';};
    var set=function(n,v){var e=field(n);if(e&&v!==undefined){e.value=String(v);e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));}};
    var result=null, pending=false, original=null, status=get('aiEditorStatus');
    var clear=function(){result=null;get('aiEditorPreview').hidden=true;};
    var busy=function(on){pending=on;get('aiEditorSummary').disabled=on;get('aiEditorRewrite').disabled=on;get('aiEditorClearSummary').disabled=on;};
    var run=function(mode){
      if(pending)return;
      if(mode==='rewrite'&&!window.confirm('AI 재교정에 성공하면 월 기사 사용량에서 1건 차감됩니다. 계속할까요?'))return;
      clear();busy(true);
      original={title:val('title'),subtitle:val('subtitle'),article_body:val('body'),ai_summary:val('ai_summary')};
      status.textContent='AI 작업 중입니다…';
      var payload=Object.assign({mode:mode,type:get('aiEditorStyle').value,article_id:panel.dataset.articleId,_csrf:panel.dataset.csrf},original);
      fetch('/api/admin/ai-draft',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-CSRF-Token':panel.dataset.csrf},body:JSON.stringify(payload)}).then(function(r){return r.json();}).then(function(d){
        if(!d.ok){status.textContent=d.message||'AI 작업에 실패했습니다.';return;}
        var draft=d.draft||d;result={mode:mode,draft:draft};get('aiEditorResult').value=mode==='summary'?String(d.ai_summary||''):[draft.title,draft.subtitle,draft.body].filter(Boolean).join('\n\n');
        get('aiEditorPreview').hidden=false;status.textContent=(mode==='summary'?'요약 생성 완료 (0건 차감)':('재교정 완료 ('+(d.charged===0?'기존 결과 재사용, 추가 차감 없음':'1건 차감')+')'))+(d.usage&&d.usage.remaining!=null?' · 잔여 '+d.usage.remaining+'건':'')+'. 확인 후 적용해 주세요.';
      }).catch(function(){status.textContent='서버 응답을 확인하지 못했습니다. 자동 재호출하지 않습니다.';}).finally(function(){busy(false);});
    };
    get('aiEditorSummary').addEventListener('click',function(){run('summary');});
    get('aiEditorRewrite').addEventListener('click',function(){run('rewrite');});
    get('aiEditorClearSummary').addEventListener('click',function(){if(!pending){set('ai_summary','');clear();status.textContent='요약을 제외했습니다. 저장해야 반영됩니다.';}});
    get('aiEditorDiscard').addEventListener('click',function(){clear();status.textContent='결과를 적용하지 않았습니다.';});
    get('aiEditorApply').addEventListener('click',function(){
      if(!result)return;
      if(val('title')!==original.title||val('subtitle')!==original.subtitle||val('body')!==original.article_body||val('ai_summary')!==original.ai_summary){
        status.textContent='AI 실행 후 편집한 내용이 있습니다. 안전을 위해 덮어쓰지 않습니다.';clear();return;
      }
      if(result.mode==='summary')set('ai_summary',result.draft.ai_summary);
      else{set('title',result.draft.title);set('subtitle',result.draft.subtitle);set('body',result.draft.body);}
      clear();status.textContent='편집창에 반영했습니다. 검토 후 기사 저장을 눌러 주세요.';
    });
  })();

  /* ---------------------------------- v14.33: AI 기사 자동 작성 패널 (POST /api/admin/ai-draft) ---------------------------------- */
  // 새 기사 작성 화면(#aiDraftPanel)에서만 동작한다. 서버 세션 쿠키 + CSRF 토큰을 함께 보내고,
  // AI API 키는 브라우저에 내려오지 않는다(서버가 생성한 결과 JSON만 반환).
  var aiPanel = document.getElementById('aiDraftPanel');
  if (aiPanel) {
    var aiBtn = document.getElementById('aiDraftBtn');
    var aiSource = document.getElementById('aiDraftSource');
    var aiStatus = document.getElementById('aiDraftStatus');
    var aiQuotaEl = document.getElementById('aiDraftQuota');

    /* ---------- v14.95: 자사 최근 연관 기사 찾기 (수동 버튼 + 0.8초 디바운스 자동 조회) ---------- */
    //  · 자동 조회는 10자 이상 입력 시에만 · 같은 내용 중복 호출 방지 · AbortController 로 이전 요청 취소.
    //  · 자동/수동 결과는 항상 체크 해제(선택 대기) — 사용자가 체크한 기사(최대 5건)만 AI 맥락·관련기사에 반영.
    var aiRelatedBtn = document.getElementById('aiRelatedBtn');
    var aiRelatedList = document.getElementById('aiRelatedList');
    var aiRelatedStatus = document.getElementById('aiRelatedStatus');
    var aiRelatedCount = document.getElementById('aiRelatedCount');
    var aiRelatedDays = document.getElementById('aiRelatedDays');
    var aiRelatedRefs = document.getElementById('aiRelatedRefs');
    var aiRelatedEndpoint = aiPanel.getAttribute('data-recent-endpoint') || '/admin/api/related-recent';
    var AI_RELATED_MAX = 5;
    var AI_RELATED_AUTO_MIN = 10;
    var AI_RELATED_DEBOUNCE_MS = 800;
    var aiRelatedAll = [];
    var aiRelatedChecked = {};
    var aiRelatedCheckedOrder = [];
    var aiRelatedLastKey = '';
    var aiRelatedTimer = null;
    var aiRelatedAbort = null;
    var aiRelatedSeq = 0;
    var aiSuppressAuto = false; // AI 초안 자동 채움 중에는 자동 조회를 다시 띄우지 않는다
    var aiRelEsc = function (x) { return String(x == null ? '' : x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
    var aiRelDays = function () { return aiRelatedDays ? String(aiRelatedDays.value || '90') : '90'; };
    var aiRelCurrentId = function () {
      var el = document.querySelector('#editorForm [name="id"]');
      var card = document.getElementById('relatedCard');
      var v = el && el.value ? el.value : (card ? card.getAttribute('data-current-id') : '');
      return String(v || '').trim();
    };
    var aiRelMeta = function (it) {
      var d = String(it.published_at || '').slice(0, 10);
      return '#' + Number(it.id) + (d ? ' · ' + d : '') + (it.category_name ? ' · ' + it.category_name : '');
    };
    var aiRelSetStatus = function (msg, kind) {
      if (!aiRelatedStatus) return;
      aiRelatedStatus.textContent = msg || '';
      aiRelatedStatus.className = 'ai-related-status' + (kind ? ' is-' + kind : '');
    };
    var aiRelUpdateCount = function () {
      if (!aiRelatedCount) return;
      aiRelatedCount.textContent = aiRelatedAll.length ? (aiRelatedAll.length + '건 · 선택 ' + aiRelatedCheckedOrder.length + '/' + AI_RELATED_MAX) : '';
    };
    var aiRelRender = function () {
      if (!aiRelatedList) { aiRelUpdateCount(); return; }
      if (!aiRelatedAll.length) { aiRelatedList.innerHTML = ''; aiRelUpdateCount(); return; }
      aiRelatedList.innerHTML = aiRelatedAll.map(function (it) {
        var id = Number(it.id);
        var checked = aiRelatedChecked[id] ? ' checked' : '';
        var meta = it.meta || aiRelMeta(it);
        return '<li class="ai-related-item' + (checked ? ' is-checked' : '') + '" data-id="' + id + '">'
          + '<label class="ai-related-check"><input type="checkbox" data-ai-related-check value="' + id + '" aria-label="' + aiRelEsc(it.title) + ' 선택"' + checked + '></label>'
          + '<div class="ai-related-main"><div class="ai-related-title" title="' + aiRelEsc(it.title) + '">' + aiRelEsc(it.title) + '</div>'
          + '<div class="ai-related-meta">' + aiRelEsc(meta) + '</div>'
          + (it.excerpt ? '<div class="ai-related-excerpt">' + aiRelEsc(it.excerpt) + '</div>' : '')
          + '</div></li>';
      }).join('');
      aiRelUpdateCount();
    };
    var aiRelAutoText = function () {
      var titleEl = document.querySelector('#editorForm [name="title"]');
      var t = titleEl ? String(titleEl.value || '').trim() : '';
      var s = aiSource ? String(aiSource.value || '').trim() : '';
      return (t + ' ' + s).replace(/\s+/g, ' ').trim();
    };
    var aiRelFetch = function (rawText, opts) {
      opts = opts || {};
      var text = String(rawText || '').replace(/\s+/g, ' ').trim();
      if (text.length < 2) {
        if (opts.manual) aiRelSetStatus('원문·제목 칸에 관련 기사를 찾을 낱말을 2자 이상 입력해 주세요.', 'err');
        return;
      }
      if (!opts.manual && text.length < AI_RELATED_AUTO_MIN) return;
      var days = aiRelDays();
      var key = days + '|' + text.slice(0, 400);
      if (!opts.manual && key === aiRelatedLastKey) return; // 같은 내용·기간이면 중복 호출하지 않는다
      aiRelatedLastKey = key;
      if (aiRelatedAbort) { try { aiRelatedAbort.abort(); } catch (e) { /* ignore */ } }
      var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      aiRelatedAbort = ctrl;
      var seq = ++aiRelatedSeq;
      if (aiRelatedBtn) { aiRelatedBtn.disabled = true; aiRelatedBtn.setAttribute('aria-busy', 'true'); }
      aiRelSetStatus(opts.manual ? '🔍 자사 최근 연관 기사를 찾는 중…' : '🔎 입력한 내용으로 자사 최근 연관 기사를 찾는 중…', 'info');
      var url = aiRelatedEndpoint + '?q=' + encodeURIComponent(text.slice(0, 2000)) + '&days=' + encodeURIComponent(days) + (aiRelCurrentId() ? '&exclude_id=' + encodeURIComponent(aiRelCurrentId()) : '');
      fetch(url, { credentials: 'same-origin', cache: 'no-store', headers: { 'X-Requested-With': 'fetch' }, signal: ctrl ? ctrl.signal : undefined })
        .then(function (r) { return r.json().catch(function () { return { ok: false, message: '서버 응답을 읽을 수 없습니다.' }; }).then(function (d) { return { status: r.status, ok: r.ok, data: d }; }); })
        .then(function (res) {
          if (seq !== aiRelatedSeq) return; // 취소된 이전 요청의 응답은 버린다
          if (aiRelatedBtn) { aiRelatedBtn.disabled = false; aiRelatedBtn.removeAttribute('aria-busy'); }
          var d = res.data || {};
          if (!res.ok || !d.ok) {
            aiRelatedAll = []; aiRelatedChecked = {}; aiRelatedCheckedOrder = [];
            aiRelRender(); aiRelSetStatus(d.message || '자사 연관 기사를 찾지 못했습니다.', 'err');
            return;
          }
          aiRelatedAll = (d.items || []).map(function (it) { return Object.assign({}, it, { meta: aiRelMeta(it) }); });
          // 자동 조회 결과는 기본 체크 해제(선택 대기) — 오보·엉뚱한 기사가 자동으로 섞이지 않게.
          aiRelatedChecked = {}; aiRelatedCheckedOrder = [];
          aiRelRender();
          var kws = Array.isArray(d.keywords) && d.keywords.length ? ' [' + d.keywords.join(', ') + ']' : '';
          var range = d.days === 'all' ? '전체' : '최근 ' + String(d.days || days) + '일';
          if (!aiRelatedAll.length) aiRelSetStatus(range + ' 자사 기사에서' + kws + ' 연관 기사를 찾지 못했습니다.', 'err');
          else aiRelSetStatus(range + ' 자사 기사 ' + aiRelatedAll.length + '건을 찾았습니다' + kws + ' — 쓸 기사만 체크하세요(최대 ' + AI_RELATED_MAX + '건). 체크한 기사는 AI 작성 맥락과 하단 관련기사에 반영됩니다.' + (d.truncated ? ' (시간 제한으로 일부만 확인)' : ''), 'ok');
        })
        .catch(function (err) {
          if (seq !== aiRelatedSeq) return;
          if (err && err.name === 'AbortError') return;
          if (aiRelatedBtn) { aiRelatedBtn.disabled = false; aiRelatedBtn.removeAttribute('aria-busy'); }
          aiRelSetStatus('네트워크 오류로 자사 연관 기사를 찾지 못했습니다.', 'err');
        });
    };
    var aiRelSchedule = function () {
      if (aiSuppressAuto) return;
      if (aiRelatedTimer) clearTimeout(aiRelatedTimer);
      var txt = aiRelAutoText();
      if (txt.length < AI_RELATED_AUTO_MIN) return; // 10자 이상 입력했을 때만 자동 조회
      aiRelatedTimer = setTimeout(function () {
        aiRelatedTimer = null;
        var cur = aiRelAutoText();
        if (cur.length >= AI_RELATED_AUTO_MIN) aiRelFetch(cur, { manual: false });
      }, AI_RELATED_DEBOUNCE_MS);
    };
    var aiRelShowRefs = function (refs) {
      if (!aiRelatedRefs) return;
      if (!refs || !refs.length) { aiRelatedRefs.hidden = true; aiRelatedRefs.innerHTML = ''; return; }
      aiRelatedRefs.hidden = false;
      aiRelatedRefs.innerHTML = '<div class="ai-related-refs-head">📎 참고한 자사 기사 <small>관리자 화면에만 표시 · 독자 기사 본문에는 나오지 않습니다</small></div><ul>'
        + refs.map(function (r) {
          var u = r.url || ('/article/' + Number(r.id));
          return '<li><a href="' + aiRelEsc(u) + '" target="_blank" rel="noopener">' + aiRelEsc(r.title || ('#' + Number(r.id))) + '</a>'
            + (r.published_at ? ' <small>' + aiRelEsc(String(r.published_at).slice(0, 10)) + '</small>' : '') + '</li>';
        }).join('') + '</ul>';
    };
    if (aiRelatedList) aiRelatedList.addEventListener('change', function (ev) {
      var cb = ev.target;
      if (!cb || !cb.hasAttribute || !cb.hasAttribute('data-ai-related-check')) return;
      var id = Number(cb.value);
      var pos = aiRelatedCheckedOrder.indexOf(id);
      if (cb.checked) {
        if (pos < 0) {
          if (aiRelatedCheckedOrder.length >= AI_RELATED_MAX) {
            cb.checked = false;
            aiRelSetStatus('자사 연관 기사는 최대 ' + AI_RELATED_MAX + '건까지 선택할 수 있습니다. 하나를 해제한 뒤 다시 선택해 주세요.', 'err');
            return;
          }
          aiRelatedCheckedOrder.push(id); aiRelatedChecked[id] = true;
        }
      } else {
        if (pos >= 0) aiRelatedCheckedOrder.splice(pos, 1);
        delete aiRelatedChecked[id];
      }
      var li = cb.closest ? cb.closest('li.ai-related-item') : null;
      if (li) li.classList.toggle('is-checked', !!cb.checked);
      aiRelUpdateCount();
    });
    if (aiRelatedBtn) aiRelatedBtn.addEventListener('click', function () {
      if (aiRelatedTimer) { clearTimeout(aiRelatedTimer); aiRelatedTimer = null; }
      aiRelFetch(aiRelAutoText(), { manual: true });
    });
    if (aiRelatedDays) aiRelatedDays.addEventListener('change', function () {
      if (aiRelatedTimer) { clearTimeout(aiRelatedTimer); aiRelatedTimer = null; }
      var txt = aiRelAutoText();
      if (txt.length >= 2) aiRelFetch(txt, { manual: true });
    });
    if (aiSource) aiSource.addEventListener('input', aiRelSchedule);
    var aiRelTitleInput = document.querySelector('#editorForm [name="title"]');
    if (aiRelTitleInput) aiRelTitleInput.addEventListener('input', aiRelSchedule);

    var aiSetStatus = function (msg, kind) {
      if (!aiStatus) return;
      aiStatus.textContent = msg || '';
      aiStatus.className = 'ai-draft-status' + (kind ? ' is-' + kind : '');
    };
    var aiSetBusy = function (on) {
      if (!aiBtn) return;
      aiBtn.disabled = !!on;
      if (on) aiBtn.setAttribute('aria-busy', 'true'); else aiBtn.removeAttribute('aria-busy');
    };
    var aiUpdateQuota = function (u) {
      if (!u || !aiQuotaEl) return;
      // v14.42: 본사 무제한 — 이번 달 N건 사용 · 본사 무제한
      if (u.unlimited) {
        aiQuotaEl.innerHTML = '이번 달 <strong>' + (Number(u.used) || 0).toLocaleString('ko-KR') + '</strong>건 사용 · 본사 무제한';
        aiQuotaEl.className = 'ai-draft-quota is-unlimited';
        aiQuotaEl.setAttribute('data-unlimited', '1');
        return;
      }
      var remaining = Math.max(0, Number(u.remaining) || 0);
      var limit = Math.max(1, Number(u.limit) || 0);
      aiQuotaEl.innerHTML = '이번 달 잔여 <strong>' + remaining.toLocaleString('ko-KR') + '</strong>건 <small>/ 한도 ' + limit.toLocaleString('ko-KR') + '건</small>';
      aiQuotaEl.className = 'ai-draft-quota' + (remaining === 0 ? ' is-empty' : '');
      aiQuotaEl.setAttribute('data-remaining', String(remaining));
    };
    var aiFillField = function (name, value) {
      var el = document.querySelector('#editorForm [name="' + name + '"]');
      if (!el || value === undefined || value === null) return;
      el.value = String(value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    var aiFillForm = function (d) {
      if (!d) return;
      aiSuppressAuto = true;
      try {
        aiFillField('title', d.title);
        aiFillField('subtitle', d.subtitle);
        aiFillField('ai_summary', d.ai_summary !== undefined ? d.ai_summary : d.summary);
        aiFillField('body', d.body);
        aiFillField('tags', Array.isArray(d.tags) ? d.tags.join(', ') : d.tags);
        aiFillField('image_caption', d.image_caption);
        aiFillField('image_credit', d.image_credit);
      } finally { aiSuppressAuto = false; }
    };

    var aiRun = function () {
      var source = aiSource ? String(aiSource.value || '').trim() : '';
      if (!source) {
        aiSetStatus('보도자료나 메모 원문을 입력해 주세요.', 'err');
        if (aiSource) aiSource.focus();
        return;
      }
      var typeEl = aiPanel.querySelector('input[name="ai_type"]:checked');
      var type = typeEl ? typeEl.value : 'straight';
      var csrf = aiPanel.getAttribute('data-csrf') || '';
      var endpoint = aiPanel.getAttribute('data-endpoint') || '/api/admin/ai-draft';
      var relIds = aiRelatedCheckedOrder.slice(0, AI_RELATED_MAX);
      if (aiRelatedRefs) { aiRelatedRefs.hidden = true; aiRelatedRefs.innerHTML = ''; }
      aiSetBusy(true);
      aiSetStatus('✨ AI가 기사를 작성하고 있습니다… 잠시만 기다려 주세요.', 'info');
      fetch(endpoint, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf, 'X-Requested-With': 'fetch' },
        body: JSON.stringify(Object.assign({ source: source, type: type, _csrf: csrf }, relIds.length ? { related_article_ids: relIds } : {}))
      }).then(function (r) {
        return r.json().catch(function () { return { ok: false, message: '서버 응답을 읽을 수 없습니다.' }; }).then(function (d) { return { status: r.status, ok: r.ok, data: d }; });
      }).then(function (res) {
        aiSetBusy(false);
        var d = res.data || {};
        if (d.usage) aiUpdateQuota(d.usage);
        if (!res.ok || !d.ok) {
          aiSetStatus(d.message || 'AI 기사 작성에 실패했습니다. 잠시 후 다시 시도해 주세요.', 'err');
          return;
        }
        aiFillForm(d.draft || d);
        var refs = Array.isArray(d.related_context) ? d.related_context : [];
        aiRelShowRefs(refs);
        var addedRel = 0;
        if (relIds.length) {
          var picked = [];
          relIds.forEach(function (id) {
            for (var i = 0; i < aiRelatedAll.length; i += 1) if (Number(aiRelatedAll[i].id) === Number(id)) { picked.push(aiRelatedAll[i]); break; }
          });
          if (picked.length && typeof relatedAddHook === 'function') addedRel = relatedAddHook(picked);
        }
        aiSetStatus('✨ AI 기사가 작성되었습니다. 제목·부제·요약·본문·태그·사진 캡션/출처를 확인한 뒤 저장해 주세요. (이번 달 1건 차감)'
          + (refs.length ? ' · 참고한 자사 기사 ' + refs.length + '건' : '')
          + (addedRel ? ' · 하단 관련기사에 ' + addedRel + '건 연결(저장 시 반영)' : ''), 'ok');
      }).catch(function () {
        aiSetBusy(false);
        aiSetStatus('네트워크 오류로 AI 기사 작성에 실패했습니다. 잠시 후 다시 시도해 주세요.', 'err');
      });
    };

    // v14.52: 파일·폴더에서 원문 불러오기 — POST /admin/api/ai-extract-text (문서 텍스트 추출 · 녹음파일은 서버 전사 키가 있을 때만)
    var aiFileBtn = document.getElementById('aiFileBtn');
    var aiFolderBtn = document.getElementById('aiFolderBtn');
    var aiFileInput = document.getElementById('aiFileInput');
    var aiFolderInput = document.getElementById('aiFolderInput');
    var aiFileList = document.getElementById('aiFileList');
    var aiExtractEndpoint = aiPanel.getAttribute('data-extract-endpoint') || '/admin/api/ai-extract-text';
    var aiFmtSize = function (n) { n = Number(n) || 0; if (n >= 1048576) return (n / 1048576).toFixed(1) + 'MB'; if (n >= 1024) return Math.round(n / 1024).toLocaleString('ko-KR') + 'KB'; return n + 'B'; };
    var aiEsc = function (x) { return String(x == null ? '' : x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
    var aiShowItems = function (items) {
      if (!aiFileList) return;
      aiFileList.innerHTML = (items || []).map(function (it) {
        var cls = it.ok ? 'is-ok' : (it.audio ? 'is-err' : 'is-err');
        var badge = it.ok ? '추출됨' : '안내';
        var info = it.ok ? ((Number(it.chars) || 0).toLocaleString('ko-KR') + '자' + (it.provider ? ' · 전사 ' + it.provider : '')) : '';
        return '<li class="ai-file-item ' + cls + '" data-kind="' + aiEsc(it.kind || '') + '"><span class="ai-file-badge">' + badge + '</span><span class="ai-file-name">' + aiEsc(it.name || it.base || '') + ' <small>' + aiFmtSize(it.size) + '</small></span><span class="ai-file-info">' + aiEsc(it.message || info) + '</span></li>';
      }).join('');
    };
    var aiApplyText = function (blocks) {
      if (!aiSource || !blocks.length) return;
      var combined = blocks.map(function (b) { return blocks.length > 1 ? '[' + b.name + ']\n' + b.text : b.text; }).join('\n\n');
      var max = Number(aiSource.getAttribute('maxlength')) || 20000;
      var cut = false;
      if (combined.length > max) { combined = combined.slice(0, max); cut = true; }
      var cur = String(aiSource.value || '');
      var truncatedNote = cut ? ' (원문 칸 최대 ' + max.toLocaleString('ko-KR') + '자를 넘어 뒤쪽은 잘렸습니다)' : '';
      if (cur.trim()) {
        var append = window.confirm('원문 칸에 이미 내용이 있습니다.\n\n확인 = 뒤에 이어 붙이기\n취소 = 새 내용으로 교체');
        aiSource.value = append ? (cur.replace(/\s+$/, '') + '\n\n' + combined) : combined;
        if (aiSource.value.length > max) { aiSource.value = aiSource.value.slice(0, max); cut = true; }
      } else {
        aiSource.value = combined;
      }
      aiSource.dispatchEvent(new Event('input', { bubbles: true }));
      aiSetStatus('📄 원문을 불러왔습니다 (' + blocks.length + '개 파일 · ' + blocks.reduce(function (a, b) { return a + b.text.length; }, 0).toLocaleString('ko-KR') + '자)' + truncatedNote + '. 내용을 확인한 뒤 [✨ AI 기사 작성]을 누르세요.', 'ok');
    };
    var aiUpload = function (fileList) {
      if (!fileList || !fileList.length) return;
      var fd = new FormData();
      var n = 0;
      Array.prototype.forEach.call(fileList, function (f) { fd.append('files', f, f.webkitRelativePath || f.name); n += 1; });
      if (aiFileList) aiFileList.innerHTML = '';
      aiSetStatus('📄 선택한 ' + n + '개 파일에서 원문을 불러오는 중입니다… 잠시만 기다려 주세요.', 'info');
      var csrf = aiPanel.getAttribute('data-csrf') || '';
      fetch(aiExtractEndpoint, { method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-Token': csrf, 'X-Requested-With': 'fetch' }, body: fd })
        .then(function (r) { return r.json().catch(function () { return { ok: false, message: '서버 응답을 읽을 수 없습니다.' }; }).then(function (d) { return { status: r.status, data: d }; }); })
        .then(function (res) {
          var d = res.data || {};
          if (!res.ok && !d.items) { aiSetStatus(d.message || '파일을 불러오지 못했습니다.', 'err'); return; }
          aiShowItems(d.items || []);
          var oks = (d.items || []).filter(function (x) { return x.ok && x.text; });
          var fails = (d.items || []).filter(function (x) { return !x.ok && !x.skipped; });
          if (oks.length) {
            aiApplyText(oks.map(function (x) { return { name: x.base || x.name, text: x.text }; }));
            if (fails.length) {
              var msg = aiStatus ? aiStatus.textContent : '';
              aiSetStatus(msg + ' · 일부 ' + fails.length + '건은 안내를 확인하세요 (이미지 ' + (Number(d.skippedImages) || 0) + '건은 건너뜀).', 'ok');
            }
          } else {
            var firstFail = fails[0] || (d.items || [])[0] || null;
            aiSetStatus((d.message || '원문 텍스트를 얻지 못했습니다.') + (firstFail && firstFail.message ? ' — ' + firstFail.message : ''), 'err');
          }
        })
        .catch(function () { aiSetStatus('네트워크 오류로 파일을 불러오지 못했습니다.', 'err'); });
    };
    if (aiFileBtn && aiFileInput) {
      aiFileBtn.addEventListener('click', function () { aiFileInput.click(); });
      aiFileInput.addEventListener('change', function () { aiUpload(aiFileInput.files); aiFileInput.value = ''; });
    }
    if (aiFolderBtn && aiFolderInput) {
      aiFolderBtn.addEventListener('click', function () { aiFolderInput.click(); });
      aiFolderInput.addEventListener('change', function () { aiUpload(aiFolderInput.files); aiFolderInput.value = ''; });
    }
    if (aiBtn) aiBtn.addEventListener('click', aiRun);
  }

  /* ---------------------------------- v14.33: 비밀번호 입력칸 ‘눈’ 보기/숨기기 ---------------------------------- */
  // 서버가 이미 감싸지 않은 type=password 입력칸도 자동으로 .pw-wrap 으로 감싸 눈 버튼을 붙인다.
  var pwEyeSvg = '<svg class="pw-eye-ico" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path class="pw-eye-open" d="M1.8 12s3.7-6.5 10.2-6.5S22.2 12 22.2 12s-3.7 6.5-10.2 6.5S1.8 12 1.8 12z"/><circle class="pw-eye-open" cx="12" cy="12" r="2.8"/><path class="pw-slash" d="M3.5 3.5l17 17"/></svg>';
  Array.prototype.forEach.call(document.querySelectorAll('input[type="password"]'), function (input) {
    if (input.closest && input.closest('.pw-wrap')) return;
    var parent = input.parentNode;
    if (!parent) return;
    var wrap = document.createElement('span');
    wrap.className = 'pw-wrap';
    parent.insertBefore(wrap, input);
    wrap.appendChild(input);
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pw-eye';
    btn.setAttribute('data-pw-toggle', '');
    btn.setAttribute('aria-label', '비밀번호 표시');
    btn.setAttribute('aria-pressed', 'false');
    btn.setAttribute('title', '비밀번호 보기');
    btn.innerHTML = pwEyeSvg;
    wrap.appendChild(btn);
  });
  document.addEventListener('click', function (ev) {
    var btn = ev.target && ev.target.closest ? ev.target.closest('[data-pw-toggle]') : null;
    if (!btn) return;
    ev.preventDefault();
    ev.stopPropagation();
    var wrap = btn.closest('.pw-wrap');
    var input = wrap ? wrap.querySelector('input') : null;
    if (!input) return;
    var show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.setAttribute('aria-pressed', show ? 'true' : 'false');
    btn.setAttribute('aria-label', show ? '비밀번호 숨기기' : '비밀번호 표시');
    btn.setAttribute('title', show ? '비밀번호 숨기기' : '비밀번호 보기');
    try { input.focus(); } catch (e) { /* ignore */ }
  });


  // v14.34: 기사 관리 — 행 체크박스 선택 · 헤더 전체선택 · 선택 시 일괄 작업 바 표시
  // v14.84: 상·하단 쌍(雙) 일괄 작업 바 · 전체선택 체크박스 여러 곳 · 1차/2차 섹션 연동
  // v14.88: 상·하단 바는 체크 전에도 항상 보인다. 선택 0건이면 is-idle 로 흐려지고, 누르면 ‘기사를 먼저 선택해 주세요’ 안내를 띄운다.
  var bulkForm = document.getElementById('bulkForm');
  if (bulkForm) {
    var bulkForms = Array.prototype.slice.call(document.querySelectorAll('.bulk-form'));
    var bulkIds = document.getElementById('bulkIds');
    var bulkCount = document.getElementById('bulkCount');
    var checkAll = document.getElementById('checkAll');
    var barChecks = Array.prototype.slice.call(document.querySelectorAll('[data-checkall]'));
    var artChecks = Array.prototype.slice.call(document.querySelectorAll('.art-check'));
    var bulkNeedTimers = [];
    var showBulkNeed = function (f) {
      var need = f.querySelector('.bulk-need');
      if (!need) return;
      need.hidden = false;
      var idx = bulkForms.indexOf(f);
      if (bulkNeedTimers[idx]) clearTimeout(bulkNeedTimers[idx]);
      bulkNeedTimers[idx] = setTimeout(function () { need.hidden = true; }, 4000);
      var count = f.querySelector('.bulk-count');
      if (count && count.animate) { try { count.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(3px)' }, { transform: 'translateX(0)' }], { duration: 220 }); } catch (e) {} }
    };
    var hideBulkNeed = function (f) {
      var need = f.querySelector('.bulk-need');
      if (need) need.hidden = true;
      var idx = bulkForms.indexOf(f);
      if (bulkNeedTimers[idx]) { clearTimeout(bulkNeedTimers[idx]); bulkNeedTimers[idx] = null; }
    };
    var syncBulk = function () {
      var sel = artChecks.filter(function (b) { return b.checked; });
      var ids = sel.map(function (b) { return b.value; }).join(',');
      bulkForms.forEach(function (f) {
        Array.prototype.forEach.call(f.querySelectorAll('.bulk-ids'), function (inp) { inp.value = ids; });
        Array.prototype.forEach.call(f.querySelectorAll('.bulk-count-num'), function (el) { el.textContent = String(sel.length); });
        f.classList.toggle('is-idle', sel.length === 0);
        if (sel.length > 0) hideBulkNeed(f);
      });
      var syncOne = function (c) {
        c.checked = sel.length > 0 && sel.length === artChecks.length;
        c.indeterminate = sel.length > 0 && sel.length < artChecks.length;
      };
      if (checkAll) syncOne(checkAll);
      barChecks.forEach(syncOne);
      artChecks.forEach(function (b) {
        var row = b.closest ? b.closest('tr') : null;
        if (row) row.classList.toggle('is-checked', b.checked);
      });
    };
    var onCheckAll = function (ev) {
      var on = !!(ev.target && ev.target.checked);
      artChecks.forEach(function (b) { b.checked = on; });
      syncBulk();
    };
    if (checkAll) checkAll.addEventListener('change', onCheckAll);
    barChecks.forEach(function (c) { c.addEventListener('change', onCheckAll); });
    artChecks.forEach(function (b) { b.addEventListener('change', syncBulk); });
    bulkForms.forEach(function (f) {
      // 1차 섹션을 고르면 2차 섹션 선택지를 그 하위 섹션만 남긴다(2차를 비우면 ‘1차 섹션 그대로’로 이동).
      var pSel = f.querySelector('.bulk-cat-parent');
      var cSel = f.querySelector('.bulk-cat-child');
      var syncCats = function (resetChild) {
        if (!pSel || !cSel) return;
        var pv = pSel.value;
        Array.prototype.forEach.call(cSel.options, function (o) {
          if (!o.value) { o.hidden = false; o.disabled = false; return; }
          var ok = !pv || String(o.getAttribute('data-parent') || '') === String(pv);
          o.hidden = !ok; o.disabled = !ok;
        });
        if (resetChild && cSel.value) {
          var cur = cSel.options[cSel.selectedIndex];
          if (cur && pv && String(cur.getAttribute('data-parent') || '') !== String(pv)) cSel.value = '';
        }
      };
      if (pSel) pSel.addEventListener('change', function () { syncCats(true); });
      if (cSel) cSel.addEventListener('change', function () {
        var o = cSel.options[cSel.selectedIndex];
        var par = o ? o.getAttribute('data-parent') : '';
        if (pSel && par && !pSel.value) { pSel.value = par; syncCats(false); }
      });
      f.addEventListener('submit', function (ev) {
        var idsEl = f.querySelector('.bulk-ids');
        if (!idsEl || !idsEl.value) { ev.preventDefault(); showBulkNeed(f); return; }
        var btn = ev.submitter || document.activeElement;
        var msg = btn && btn.getAttribute ? btn.getAttribute('data-confirm') : '';
        if (msg) {
          var n = idsEl.value.split(',').filter(Boolean).length;
          if (!window.confirm(msg.replace('{n}', String(n)))) { ev.preventDefault(); ev.stopImmediatePropagation(); return; }
        }
      });
      syncCats(false);
      // v14.91: 일괄 지역 변경 — 지역(시·도)을 고르면 하위분류(시·군·구) 선택지를 그 시·도 것만 남긴다.
      var rSel = f.querySelector('.bulk-region-primary');
      var rChild = f.querySelector('.bulk-region-secondary');
      var syncRegion = function (resetChild) {
        if (!rSel || !rChild) return;
        var rv = rSel.value;
        Array.prototype.forEach.call(rChild.options, function (o) {
          if (!o.value) { o.hidden = false; o.disabled = false; return; }
          var ok = !!rv && String(o.getAttribute('data-parent') || '') === String(rv);
          o.hidden = !ok; o.disabled = !ok;
        });
        if (resetChild && rChild.value) {
          var cur = rChild.options[rChild.selectedIndex];
          if (cur && String(cur.getAttribute('data-parent') || '') !== String(rv)) rChild.value = '';
        }
        rChild.disabled = !rv;
        if (!rv) rChild.value = '';
      };
      if (rSel) rSel.addEventListener('change', function () { syncRegion(true); });
      if (rChild) rChild.addEventListener('change', function () {
        var o = rChild.options[rChild.selectedIndex];
        var par = o ? o.getAttribute('data-parent') : '';
        if (rSel && par && !rSel.value) { rSel.value = par; syncRegion(false); }
      });
      syncRegion(false);
    });
    syncBulk();
  }

  /* ---------------------------------- v14.43: 📷 온조 사진방 — URL 복사 · 기사 작성 ‘사진방에서 고르기’ 모달 ---------------------------------- */
  document.addEventListener('click', function (ev) {
    var cb = ev.target && ev.target.closest ? ev.target.closest('[data-copy-text]') : null;
    if (!cb) return;
    ev.preventDefault();
    copy(cb.getAttribute('data-copy-text') || '', '사진 URL이 복사되었습니다');
  });

  (function initMediaPicker() {
    var dlg = document.getElementById('mediaPickerModal');
    if (!dlg || typeof dlg.showModal !== 'function') return;
    var form = document.getElementById('editorForm');
    var results = dlg.querySelector('[data-ml-results]');
    var qInput = dlg.querySelector('[data-ml-q]');
    var catSel = dlg.querySelector('[data-ml-category]');
    var mode = 'featured';
    var current = [];
    var seq = 0;
    var timer = null;
    var esc = function (v) {
      return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
    };
    var setStatus = function (msg) { if (results) results.innerHTML = '<p class="ml-empty">' + esc(msg) + '</p>'; };
    var render = function () {
      if (!current.length) { setStatus(qInput && qInput.value.trim() ? '검색 결과가 없습니다. 다른 기관명·키워드로 찾아보세요.' : '사진방이 비어 있습니다. 사진방 관리에서 먼저 사진을 올려 주세요.'); return; }
      results.innerHTML = current.map(function (m, i) {
        var featPrimary = mode === 'featured';
        var dim = (m.width && m.height) ? (m.width + '×' + m.height) : '';
        return '<article class="ml-modal-card" data-ml-card="' + i + '">'
          + '<div class="ml-thumb"><img src="' + esc(m.url) + '" alt="' + esc(m.title) + '" loading="lazy"></div>'
          + '<div class="ml-meta"><strong class="ml-title">' + esc(m.title) + '</strong>'
          + '<span class="ml-cat">' + esc(m.category) + '</span>'
          + (m.keywords ? '<span class="ml-kw">' + esc(m.keywords) + '</span>' : '')
          + (dim ? '<span class="ml-dim">' + esc(dim) + '</span>' : '')
          + '</div>'
          + '<div class="ml-actions">'
          + '<button type="button" class="btn-adm btn-adm-xs ' + (featPrimary ? 'btn-adm-primary' : 'btn-adm-ghost') + '" data-ml-action="featured" data-ml-index="' + i + '">대표 이미지로 넣기</button>'
          + '<button type="button" class="btn-adm btn-adm-xs ' + (featPrimary ? 'btn-adm-ghost' : 'btn-adm-primary') + '" data-ml-action="body" data-ml-index="' + i + '">본문에 사진+캡션 삽입</button>'
          + '</div></article>';
      }).join('');
    };
    var load = function () {
      seq += 1;
      var my = seq;
      setStatus('사진을 불러오는 중…');
      var url = '/api/media-library?order=recent&limit=60&q=' + encodeURIComponent(qInput ? qInput.value.trim() : '');
      if (catSel && catSel.value) url += '&category=' + encodeURIComponent(catSel.value);
      fetch(url, { credentials: 'same-origin', cache: 'no-store' }).then(function (r) {
        return r.json().then(function (j) { return { ok: r.ok, j: j }; });
      }).then(function (res) {
        if (my !== seq) return;
        if (!res.ok || !res.j || !res.j.ok) { setStatus((res.j && res.j.message) || '사진방을 불러오지 못했습니다. 로그인 상태를 확인해 주세요.'); return; }
        current = res.j.items || [];
        render();
      }).catch(function () { if (my === seq) setStatus('사진방을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.'); });
    };
    var open = function (m) {
      mode = m === 'body' ? 'body' : 'featured';
      try { dlg.showModal(); } catch (e) { dlg.setAttribute('open', ''); }
      load();
      setTimeout(function () { try { qInput.focus(); } catch (e) { /* ignore */ } }, 30);
    };
    var close = function () { try { dlg.close(); } catch (e) { dlg.removeAttribute('open'); } };

    var applyFeatured = function (item) {
      if (!form) return;
      var urlField = form.querySelector('[name="image_url"]');
      if (urlField) { urlField.value = item.url; urlField.dispatchEvent(new Event('input', { bubbles: true })); urlField.dispatchEvent(new Event('change', { bubbles: true })); }
      var fileInput = form.querySelector('input[type="file"][name="image"]');
      if (fileInput) { try { fileInput.value = ''; } catch (e) { /* ignore */ } }
      var rm = form.querySelector('input[name="remove_image"]');
      if (rm) rm.checked = false;
      var prev = document.getElementById('imgPreview');
      if (prev) prev.innerHTML = '<img src="' + esc(item.url) + '" alt="대표 이미지">';
      var cap = form.querySelector('[name="image_caption"]');
      if (cap && !String(cap.value || '').trim()) { cap.value = item.title || ''; cap.dispatchEvent(new Event('input', { bubbles: true })); }
      var cred = form.querySelector('[name="image_credit"]');
      if (cred && !String(cred.value || '').trim() && item.credit) { cred.value = item.credit; cred.dispatchEvent(new Event('input', { bubbles: true })); }
      flash('대표 이미지로 넣었습니다: ' + (item.title || ''));
    };
    var applyBody = function (item) {
      if (!form) return;
      var ta = form.querySelector('textarea[name="body"]');
      if (!ta) return;
      var snippet = String(item.snippet || ('<img src="' + item.url + '" alt="' + (item.title || '') + '">\n' + (item.caption || item.title || '')));
      var val = String(ta.value || '');
      var start = typeof ta.selectionStart === 'number' ? ta.selectionStart : val.length;
      var end = typeof ta.selectionEnd === 'number' ? ta.selectionEnd : start;
      var before = val.slice(0, start);
      var after = val.slice(end);
      var lead = '';
      if (before) lead = /\n\s*\n$/.test(before) ? '' : (/\n$/.test(before) ? '\n' : '\n\n');
      var tail = '';
      if (after) tail = /^\s*\n\s*\n/.test(after) ? '' : (/^\s*\n/.test(after) ? '\n' : '\n\n');
      var inserted = lead + snippet + (tail || '\n\n');
      ta.value = before + inserted + after;
      var pos = (before + inserted).length;
      try { ta.focus(); ta.setSelectionRange(pos, pos); } catch (e) { /* ignore */ }
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      ta.dispatchEvent(new Event('change', { bubbles: true }));
      flash('본문에 사진과 캡션을 넣었습니다: ' + (item.title || ''));
    };

    document.addEventListener('click', function (ev) {
      var t = ev.target;
      if (!t || !t.closest) return;
      var openBtn = t.closest('[data-media-open]');
      if (openBtn) { ev.preventDefault(); open(openBtn.getAttribute('data-media-open')); return; }
      if (t.closest('[data-ml-close]')) { ev.preventDefault(); close(); return; }
      if (t === dlg) { close(); return; }
      if (t.closest('[data-ml-search-btn]')) { ev.preventDefault(); load(); return; }
      var act = t.closest('[data-ml-action]');
      if (act) {
        ev.preventDefault();
        var idx = parseInt(act.getAttribute('data-ml-index'), 10);
        var item = current[idx];
        if (!item) return;
        if (act.getAttribute('data-ml-action') === 'body') applyBody(item); else applyFeatured(item);
        Array.prototype.forEach.call(dlg.querySelectorAll('[data-ml-card]'), function (c) {
          c.classList.toggle('is-picked', Number(c.getAttribute('data-ml-card')) === idx);
        });
        close();
      }
    });
    if (qInput) {
      qInput.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(load, 250); });
      qInput.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); clearTimeout(timer); load(); } });
    }
    if (catSel) catSel.addEventListener('change', load);
  })();

  /* ---------------------------------- v14.98: 📸 본문 커서 위치에 사진 넣기(여러 장·자동 WebP·사진별 캡션) ---------------------------------- */
  (function initBodyInlinePhoto() {
    var form = document.getElementById('editorForm');
    if (!form) return;
    var ta = form.querySelector('textarea[name="body"]');
    var btn = document.getElementById('bodyPhotoBtn');
    var input = document.getElementById('bodyPhotoInput');
    var statusEl = document.getElementById('bodyPhotoStatus');
    var panel = document.getElementById('bodyPhotoPanel');
    var listEl = document.getElementById('bodyPhotoList');
    var countEl = document.getElementById('bodyPhotoCount');
    if (!ta || !btn || !input) return;
    var FIG_SRC = '<figure\\b[^>]*class="art-inline-photo"[^>]*>[\\s\\S]*?<\\/figure>';
    var pendingSel = null;
    var busy = false;
    var escHtml = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    var unescAttr = function (v) { return String(v == null ? '' : v).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'); };
    var setStatus = function (msg, isErr) { if (!statusEl) return; statusEl.textContent = msg || ''; statusEl.className = 'body-photo-status' + (isErr ? ' is-err' : ''); };
    var currentTitle = function () { var t = form.querySelector('input[name="title"]'); return t ? String(t.value || '').trim() : ''; };
    var attrOf = function (inner, name) {
      var re = new RegExp('(?:^|\\s)' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s"\'=<>`]+))', 'i');
      var m = re.exec(inner);
      return m ? (m[1] != null ? m[1] : (m[2] != null ? m[2] : (m[3] || ''))) : '';
    };
    var parseFigures = function () {
      var val = String(ta.value || '');
      var out = [];
      var re = new RegExp(FIG_SRC, 'gi');
      var m;
      while ((m = re.exec(val))) {
        var html = m[0];
        var imgTag = /<img\b[^>]*>/i.exec(html);
        var inner = imgTag ? imgTag[0].replace(/^<img\b/i, '').replace(/>$/, '') : '';
        var src = unescAttr(attrOf(inner, 'src'));
        var alt = unescAttr(attrOf(inner, 'alt'));
        var capM = /<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i.exec(html);
        var cap = capM ? unescAttr(capM[1].replace(/<[^>]*>/g, '')).trim() : '';
        if (!src) continue;
        out.push({ start: m.index, end: m.index + html.length, url: src, alt: alt, caption: cap });
      }
      return out;
    };
    // 캡션은 선택 — 비우면 <figcaption> 자체를 넣지 않는다. alt 는 캡션이 있으면 캡션, 없으면 기사 제목.
    var figureHtml = function (url, caption) {
      var c = String(caption == null ? '' : caption).replace(/[\r\n]+/g, ' ').trim();
      var a = c || currentTitle();
      return '<figure class="art-inline-photo"><img src="' + escHtml(url) + '" alt="' + escHtml(a) + '">' + (c ? '<figcaption>' + escHtml(c) + '</figcaption>' : '') + '</figure>';
    };
    var renderList = function () {
      if (!panel || !listEl) return;
      var figs = parseFigures();
      if (countEl) countEl.textContent = figs.length ? ' ' + figs.length + '장' : '';
      if (!figs.length) { panel.hidden = true; listEl.innerHTML = ''; return; }
      panel.hidden = false;
      listEl.innerHTML = figs.map(function (f, i) {
        return '<li class="body-photo-item" data-bp-item="' + i + '">'
          + '<span class="bp-thumb"><img src="' + escHtml(f.url) + '" alt=""></span>'
          + '<span class="bp-meta"><input type="text" class="bp-caption" data-bp-caption="' + i + '" value="' + escHtml(f.caption) + '" maxlength="200" placeholder="캡션 입력 (선택 · 비우면 사진만)" aria-label="본문 사진 ' + (i + 1) + ' 캡션"><span class="bp-order">' + (i + 1) + '번째 사진</span></span>'
          + '<button type="button" class="btn-adm btn-adm-xs btn-adm-ghost bp-remove" data-bp-remove="' + i + '" title="이 사진을 본문에서 삭제" aria-label="본문 사진 ' + (i + 1) + ' 삭제">✕ 삭제</button>'
          + '</li>';
      }).join('');
    };
    var updateCaptionAt = function (idx, caption) {
      var figs = parseFigures();
      var f = figs[idx];
      if (!f) return;
      var val = String(ta.value || '');
      ta.value = val.slice(0, f.start) + figureHtml(f.url, caption) + val.slice(f.end);
      ta.dispatchEvent(new Event('change', { bubbles: true }));
    };
    var removeAt = function (idx) {
      var figs = parseFigures();
      var f = figs[idx];
      if (!f) return;
      var val = String(ta.value || '');
      var before = val.slice(0, f.start).replace(/\n+$/, '');
      var after = val.slice(f.end).replace(/^\n+/, '');
      ta.value = before && after ? before + '\n\n' + after : (before || after);
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      renderList();
      setStatus('본문에서 사진을 삭제했습니다.');
    };
    var saveSel = function () {
      var v = String(ta.value || '');
      var s = typeof ta.selectionStart === 'number' ? ta.selectionStart : v.length;
      var e = typeof ta.selectionEnd === 'number' ? ta.selectionEnd : s;
      pendingSel = { start: Math.max(0, Math.min(v.length, s)), end: Math.max(0, Math.min(v.length, e)) };
    };
    var insertFiguresAtCursor = function (items) {
      if (!items || !items.length) return;
      var val = String(ta.value || '');
      var sel = pendingSel || { start: val.length, end: val.length };
      var start = Math.max(0, Math.min(val.length, sel.start));
      var end = Math.max(start, Math.min(val.length, sel.end));
      var before = val.slice(0, start);
      var after = val.slice(end);
      var lead = '';
      if (before) lead = /\n\s*\n$/.test(before) ? '' : (/\n$/.test(before) ? '\n' : '\n\n');
      var tail = '';
      if (after) tail = /^\s*\n\s*\n/.test(after) ? '' : (/^\s*\n/.test(after) ? '\n' : '\n\n');
      var block = items.map(function (it) { return figureHtml(it.url, ''); }).join('\n\n');
      var inserted = lead + block + (tail || '\n\n');
      ta.value = before + inserted + after;
      var pos = (before + inserted).length;
      pendingSel = { start: pos, end: pos };
      try { ta.focus(); ta.setSelectionRange(pos, pos); } catch (e) { /* ignore */ }
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      renderList();
      // 새로 넣은 첫 사진의 캡션 입력칸으로 바로 이동 — 바로 캡션을 적을 수 있다(선택 사항)
      if (listEl) {
        var caps = listEl.querySelectorAll('[data-bp-caption]');
        if (caps.length) { try { caps[Math.max(0, caps.length - items.length)].focus(); } catch (e) { /* ignore */ } }
      }
    };
    var uploadFiles = function (fileList) {
      var files = Array.prototype.slice.call(fileList || []).filter(function (f) { return f && f.size > 0; });
      if (!files.length) return;
      if (busy) { setStatus('사진을 올리는 중입니다. 잠시만 기다려 주세요…', true); return; }
      if (files.length > 20) files = files.slice(0, 20);
      var csrfEl = form.querySelector('input[name="_csrf"]');
      var csrf = csrfEl ? csrfEl.value : '';
      var fd = new FormData();
      fd.append('_csrf', csrf);
      // v15.12: 이 기사에 워터마크 적용 체크 상태를 본문 사진 업로드에도 함께 보낸다.
      var wmChk = form.querySelector('#applyWatermark');
      fd.append('apply_watermark', wmChk && wmChk.checked ? '1' : '0');
      files.forEach(function (f) { fd.append('files', f, f.name || ('photo-' + Date.now() + '.jpg')); });
      busy = true;
      btn.disabled = true;
      setStatus('사진 ' + files.length + '장을 올리는 중… (자동 WebP)');
      fetch('/admin/api/body-image', { method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-Token': csrf, 'X-Requested-With': 'fetch' }, body: fd })
        .then(function (r) { return r.json().catch(function () { return { ok: false, message: '서버 응답을 읽을 수 없습니다.' }; }).then(function (d) { return { ok: r.ok, d: d }; }); })
        .then(function (res) {
          busy = false;
          btn.disabled = false;
          var d = res.d || {};
          if (!res.ok || !d.ok || !Array.isArray(d.items) || !d.items.length) { setStatus(d.message || '사진을 올리지 못했습니다. 잠시 후 다시 시도해 주세요.', true); return; }
          insertFiguresAtCursor(d.items);
          var failN = Array.isArray(d.failed) ? d.failed.length : 0;
          setStatus('사진 ' + d.items.length + '장을 커서 자리에 넣었습니다.' + (failN ? ' (' + failN + '장 실패)' : ''));
        })
        .catch(function () {
          busy = false;
          btn.disabled = false;
          setStatus('네트워크 오류로 사진을 올리지 못했습니다. 잠시 후 다시 시도해 주세요.', true);
        });
    };
    btn.addEventListener('click', function (ev) {
      ev.preventDefault();
      saveSel();
      try { input.value = ''; } catch (e) { /* ignore */ }
      input.click();
    });
    input.addEventListener('change', function () {
      var files = input.files;
      if (!files || !files.length) return;
      if (!pendingSel) saveSel();
      uploadFiles(files);
    });
    // 본문에 사진 파일을 끌어다 놓기 — 현재 커서(selectionStart) 자리에 넣는다
    ta.addEventListener('dragover', function (ev) {
      if (ev.dataTransfer && Array.prototype.indexOf.call(ev.dataTransfer.types || [], 'Files') >= 0) {
        ev.preventDefault();
        try { ev.dataTransfer.dropEffect = 'copy'; } catch (e) { /* ignore */ }
        ta.classList.add('is-photo-dragover');
      }
    });
    ta.addEventListener('dragleave', function () { ta.classList.remove('is-photo-dragover'); });
    ta.addEventListener('drop', function (ev) {
      ta.classList.remove('is-photo-dragover');
      var dt = ev.dataTransfer;
      if (!dt || !dt.files || !dt.files.length) return;
      var imgs = Array.prototype.slice.call(dt.files).filter(function (f) { return !f.type || /^image\//i.test(f.type); });
      if (!imgs.length) return;
      ev.preventDefault();
      saveSel();
      uploadFiles(imgs);
    });
    // 본문을 직접 고치면 사진 목록도 맞춘다(캡션 입력칸을 치는 동안에는 건드리지 않는다).
    var listTimer = null;
    ta.addEventListener('input', function () { clearTimeout(listTimer); listTimer = setTimeout(renderList, 120); });
    if (listEl) {
      listEl.addEventListener('input', function (ev) {
        var cap = ev.target && ev.target.closest ? ev.target.closest('[data-bp-caption]') : null;
        if (!cap) return;
        var idx = parseInt(cap.getAttribute('data-bp-caption'), 10);
        if (isFinite(idx)) updateCaptionAt(idx, cap.value);
      });
      listEl.addEventListener('click', function (ev) {
        var rm = ev.target && ev.target.closest ? ev.target.closest('[data-bp-remove]') : null;
        if (!rm) return;
        ev.preventDefault();
        var idx = parseInt(rm.getAttribute('data-bp-remove'), 10);
        if (isFinite(idx)) removeAt(idx);
      });
    }
    renderList();
  })();

  /* ---------------------------------- v14.47: ✂ 대표 이미지 자르기(위·아래·왼쪽·오른쪽 %) ---------------------------------- */
  (function initImageCrop() {
    var dlg = document.getElementById('cropModal');
    var form = document.getElementById('editorForm');
    if (!dlg || !form || typeof dlg.showModal !== 'function') return;
    var canvas = dlg.querySelector('[data-crop-canvas]');
    var dimsEl = dlg.querySelector('[data-crop-dims]');
    var msgEl = dlg.querySelector('[data-crop-msg]');
    var applyBtn = dlg.querySelector('[data-crop-apply]');
    var urlField = form.querySelector('[name="image_url"]');
    var fileInput = form.querySelector('input[type="file"][name="image"]');
    var prev = document.getElementById('imgPreview');
    var keys = ['top', 'bottom', 'left', 'right'];
    var pct = { top: 0, bottom: 0, left: 0, right: 0 };
    var img = null;
    var srcUrl = '';
    var busy = false;
    var CORS_MSG = '외부 주소의 이미지는 브라우저 보안(CORS) 때문에 바로 자를 수 없습니다. 이미지를 내려받아 아래 ‘파일 업로드’로 올린 뒤 자르거나, 사진방에 등록해 고르세요.';
    // v15.12: 이미지 URL 을 직접 바꾸면 자르기 합성 기록은 더 이상 그 사진의 것이 아니다.
    if (urlField) urlField.addEventListener('input', function () { var h = document.getElementById('imageWatermarkApplied'); if (h) h.value = ''; });

    var showMsg = function (m) { if (!msgEl) return; msgEl.textContent = m || ''; msgEl.hidden = !m; };
    var clampPct = function (v) { var n = parseInt(String(v == null ? '0' : v).replace(/[^0-9-]/g, ''), 10); if (!isFinite(n)) n = 0; return Math.min(45, Math.max(0, n)); };

    var syncInputs = function () {
      keys.forEach(function (k) {
        var r = dlg.querySelector('[data-crop-range="' + k + '"]');
        var n = dlg.querySelector('[data-crop-num="' + k + '"]');
        if (r) r.value = String(pct[k]);
        if (n) n.value = String(pct[k]);
      });
    };

    var cropRect = function () {
      var w = img ? img.naturalWidth : 0, h = img ? img.naturalHeight : 0;
      var sx = Math.round(w * pct.left / 100), sy = Math.round(h * pct.top / 100);
      var sw = Math.max(1, Math.round(w * (100 - pct.left - pct.right) / 100));
      var sh = Math.max(1, Math.round(h * (100 - pct.top - pct.bottom) / 100));
      if (sx + sw > w) sw = Math.max(1, w - sx);
      if (sy + sh > h) sh = Math.max(1, h - sy);
      return { sx: sx, sy: sy, sw: sw, sh: sh, w: w, h: h };
    };

    var draw = function () {
      if (!canvas) return;
      if (!img) { var cx = canvas.getContext('2d'); cx.clearRect(0, 0, canvas.width, canvas.height); if (dimsEl) dimsEl.textContent = ''; return; }
      var c = cropRect();
      var scale = Math.min(420 / c.sw, 300 / c.sh, 1);
      var cw = Math.max(1, Math.round(c.sw * scale)), ch = Math.max(1, Math.round(c.sh * scale));
      if (canvas.width !== cw) canvas.width = cw;
      if (canvas.height !== ch) canvas.height = ch;
      var ctx = canvas.getContext('2d');
      ctx.imageSmoothingEnabled = true;
      if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
      try { ctx.drawImage(img, c.sx, c.sy, c.sw, c.sh, 0, 0, cw, ch); } catch (e) { showMsg(CORS_MSG); }
      if (dimsEl) dimsEl.textContent = c.sw + '×' + c.sh + 'px (원본 ' + c.w + '×' + c.h + ')';
    };

    var loadSource = function () {
      img = null;
      showMsg('');
      var src = '';
      var pimg = prev ? prev.querySelector('img') : null;
      if (pimg && pimg.getAttribute('src')) src = pimg.getAttribute('src');
      else if (urlField && String(urlField.value || '').trim()) src = String(urlField.value).trim();
      srcUrl = src;
      if (!src) { syncInputs(); draw(); showMsg('먼저 대표 이미지를 업로드하거나 사진방에서 고르세요.'); return; }
      var probe = new Image();
      var cross = /^https?:\/\//i.test(src) && src.indexOf(location.origin) !== 0;
      probe.onload = function () { img = probe; showMsg(''); draw(); };
      probe.onerror = function () {
        if (cross) { showMsg(CORS_MSG); }
        else { showMsg('이미지를 불러오지 못했습니다. 주소가 올바른지 확인해 주세요.'); }
        draw();
      };
      if (cross) probe.crossOrigin = 'anonymous';
      // 외부(R2 media.onjo.kr 등) 이미지는 CORS를 피하도록 서버 대리(/admin/image-proxy)로 받아 온다
      probe.src = cross ? ('/admin/image-proxy?url=' + encodeURIComponent(src)) : src;
    };

    var open = function () {
      pct = { top: 0, bottom: 0, left: 0, right: 0 };
      syncInputs();
      try { dlg.showModal(); } catch (e) { dlg.setAttribute('open', ''); }
      loadSource();
    };
    var close = function () { try { dlg.close(); } catch (e) { dlg.removeAttribute('open'); } };

    keys.forEach(function (k) {
      var r = dlg.querySelector('[data-crop-range="' + k + '"]');
      var n = dlg.querySelector('[data-crop-num="' + k + '"]');
      var onVal = function (v) { pct[k] = clampPct(v); syncInputs(); draw(); };
      if (r) r.addEventListener('input', function () { onVal(r.value); });
      if (n) n.addEventListener('input', function () { onVal(n.value); });
    });

    dlg.addEventListener('click', function (ev) {
      var t = ev.target;
      if (!t || !t.closest) return;
      if (t.closest('[data-crop-close]') || t === dlg) { ev.preventDefault(); close(); return; }
      var pre = t.closest('[data-crop-preset]');
      if (pre) {
        ev.preventDefault();
        var kind = pre.getAttribute('data-crop-preset');
        pct = { top: 0, bottom: 0, left: 0, right: 0 };
        if (kind === 'tb15') { pct.top = 15; pct.bottom = 15; }
        else if (kind === 'lr15') { pct.left = 15; pct.right = 15; }
        else if (kind === 'square' && img && img.naturalWidth && img.naturalHeight) {
          var w = img.naturalWidth, h = img.naturalHeight;
          if (w > h) { var lr = Math.floor((1 - h / w) * 50); pct.left = lr; pct.right = lr; }
          else if (h > w) { var tb = Math.floor((1 - w / h) * 50); pct.top = tb; pct.bottom = tb; }
        }
        syncInputs(); draw(); return;
      }
      if (t.closest('[data-crop-apply]')) { ev.preventDefault(); apply(); return; }
    });

    function apply() {
      if (busy) return;
      if (!img) { showMsg('자를 수 있는 대표 이미지가 없습니다. 먼저 이미지를 올리거나 선택해 주세요.'); return; }
      var c = cropRect();
      var out = document.createElement('canvas');
      out.width = c.sw; out.height = c.sh;
      var ctx = out.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.sw, c.sh);
      try { ctx.drawImage(img, c.sx, c.sy, c.sw, c.sh, 0, 0, c.sw, c.sh); } catch (e) { showMsg(CORS_MSG); return; }
      var done = function (blob) {
        if (!blob) { showMsg(CORS_MSG); return; }
        busy = true;
        if (applyBtn) { applyBtn.disabled = true; applyBtn.textContent = '적용 중…'; }
        var csrfEl = form.querySelector('input[name="_csrf"]');
        var csrf = csrfEl ? csrfEl.value : '';
        var fd = new FormData();
        fd.append('_csrf', csrf);
        fd.append('image', blob, 'crop-' + Date.now() + '.jpg');
        // v15.12: 자른 사진에도 이 기사의 워터마크 체크 상태를 그대로 보낸다(이미 워터마크가 있는 원본을 다시 자른 경우는 제외).
        var wmChk = form.querySelector('#applyWatermark');
        var wmOn = !!(wmChk && wmChk.checked);
        fd.append('apply_watermark', wmOn ? '1' : '0');
        var idEl = form.querySelector('input[name="id"]');
        if (idEl && idEl.value) fd.append('article_id', idEl.value);
        if (srcUrl) fd.append('source_url', srcUrl);
        if (wmOn) {
          var origWm = form.getAttribute('data-image-watermarked') === '1';
          var origUrl = form.getAttribute('data-image-url') || '';
          if (origWm && srcUrl && origUrl && srcUrl === origUrl) fd.append('skip_watermark', '1');
        }
        // v14.56: 편집 중인 기사의 상태를 함께 보낸다 — 등록대기·엠바고면 잘라 낸 사진을 비공개로 보관한다(저장 시 출력이면 공개로 승격).
        var statusEl = form.querySelector('input[name="status"]:checked');
        fd.append('status', statusEl ? statusEl.value : 'draft');
        fetch('/admin/image-crop', { method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-Token': csrf, 'X-Requested-With': 'fetch' }, body: fd })
          .then(function (r) { return r.json().catch(function () { return { ok: false, message: '서버 응답을 읽을 수 없습니다.' }; }).then(function (d) { return { ok: r.ok, d: d }; }); })
          .then(function (res) {
            busy = false;
            if (applyBtn) { applyBtn.disabled = false; applyBtn.textContent = '자르기 적용'; }
            var d = res.d || {};
            if (!res.ok || !d.ok || !d.url) { showMsg(d.message || '잘라 낸 이미지를 올리지 못했습니다.'); return; }
            if (urlField) { urlField.value = d.url; urlField.dispatchEvent(new Event('input', { bubbles: true })); urlField.dispatchEvent(new Event('change', { bubbles: true })); }
            // v15.12: 자른 결과에 워터마크가 합성됐는지 — 기사 저장 때 기사별 합성 기록으로 남긴다.
            var wmAppliedEl = document.getElementById('imageWatermarkApplied');
            if (wmAppliedEl) wmAppliedEl.value = d.watermark ? '1' : '0';
            if (fileInput) { try { fileInput.value = ''; } catch (e) { /* ignore */ } }
            var rm = form.querySelector('input[name="remove_image"]'); if (rm) rm.checked = false;
            if (prev) { prev.innerHTML = ''; var ni = document.createElement('img'); ni.src = d.url; ni.alt = '대표 이미지'; prev.appendChild(ni); }
            flash('잘라 낸 이미지를 대표 이미지로 적용했습니다. 저장하면 반영됩니다.');
            close();
          })
          .catch(function () {
            busy = false;
            if (applyBtn) { applyBtn.disabled = false; applyBtn.textContent = '자르기 적용'; }
            showMsg('네트워크 오류로 잘라 낸 이미지를 올리지 못했습니다. 잠시 후 다시 시도해 주세요.');
          });
      };
      try {
        if (out.toBlob) out.toBlob(done, 'image/jpeg', 0.9);
        else { var du = out.toDataURL('image/jpeg', 0.9); var bin = atob(du.split(',')[1]); var arr = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i += 1) arr[i] = bin.charCodeAt(i); done(new Blob([arr], { type: 'image/jpeg' })); }
      } catch (e) { showMsg(CORS_MSG); }
    }

    document.addEventListener('click', function (ev) {
      var t = ev.target;
      if (!t || !t.closest) return;
      if (t.closest('[data-crop-open]')) { ev.preventDefault(); open(); }
    });
  })();

  // v14.66: 부제 실시간 카운터 — 새 기사 권장 기준(최대 2줄 · 줄당 40자) 안내만 한다.
  //   기준을 넘으면 경고색(주황)만 바뀌고 저장은 절대 막지 않는다(긴 이관 부제 편집 방해 금지).
  (function initSubtitleCounter() {
    var form = document.getElementById('editorForm');
    if (!form) return;
    var ta = form.querySelector('textarea[name="subtitle"]');
    var out = document.getElementById('subtitleCounter');
    if (!ta || !out) return;
    var maxLines = Number(out.getAttribute('data-max-lines')) || 2;
    var maxChars = Number(out.getAttribute('data-max-chars')) || 40;
    function update() {
      var raw = String(ta.value || '').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
      var lines = raw ? raw.split('\n') : [];
      var longest = 0;
      for (var i = 0; i < lines.length; i += 1) {
        var len = lines[i].trim().length;
        if (len > longest) longest = len;
      }
      var over = lines.length > maxLines || longest > maxChars;
      out.textContent = lines.length + '줄/' + maxLines + ' · 최장 ' + longest + '자/' + maxChars;
      out.classList.toggle('is-over', over);
      out.title = over ? '신규 기사 권장 기준(최대 ' + maxLines + '줄 · 줄당 ' + maxChars + '자)을 넘었습니다. 저장은 그대로 됩니다.' : '';
    }
    ta.addEventListener('input', update);
    update();
  })();

  // v15.12: 사진 워터마크 설정 카드 — 실시간 미리보기(텍스트/로고 · 투명도 · 크기 · 9칸 위치 · 기본 켬/끔)
  // v15.13: 기본 로고 · 로고 색상 톤(흰색/옅은 회색/원본) · 여백 상향(위·아래 6.5% · 좌·우 4.5%)
  (function initWatermarkPreview() {
    var preview = document.getElementById('wmPreview');
    if (!preview) return;
    var enabled = document.getElementById('wmEnabled');
    var typeSel = document.getElementById('wmType');
    var toneSel = document.getElementById('wmLogoTone');
    var textRow = document.getElementById('wmTextRow');
    var textInput = document.getElementById('wmText');
    var opacity = document.getElementById('wmOpacity');
    var opacityOut = document.getElementById('wmOpacityOut');
    var sizeSel = document.getElementById('wmSize');
    var mark = document.getElementById('wmPreviewMark');
    var textEl = document.getElementById('wmPreviewText');
    var logoEl = document.getElementById('wmPreviewLogo');
    var logoRow = document.getElementById('wmLogoRow');
    var logoSite = document.getElementById('wmLogoSite');
    var logoFile = document.getElementById('wmLogoFile');
    var logoUrl = document.getElementById('wmLogoUrl');
    var badge = document.getElementById('wmStateBadge');
    var RATIO = { sm: 0.12, md: 0.18, lg: 0.26 };
    var TONE_FILTER = { white: 'brightness(0) invert(1)', gray: 'grayscale(1) brightness(0) invert(0.82)', original: 'none' };
    var siteLogo = preview.getAttribute('data-site-logo') || '';
    var fallbackText = preview.getAttribute('data-fallback-text') || '©';
    var fileLogoUrl = '';
    var posRadios = document.querySelectorAll('#watermark input[name="watermark_position"]');
    function currentPos() {
      for (var i = 0; i < posRadios.length; i += 1) if (posRadios[i].checked) return posRadios[i].value;
      return 'br';
    }
    function update() {
      var type = typeSel ? typeSel.value : 'logo';
      var tone = toneSel ? toneSel.value : 'white';
      var pos = currentPos();
      var ratio = RATIO[sizeSel ? sizeSel.value : 'md'] || 0.18;
      var op = opacity ? Number(opacity.value) : 35;
      if (!isFinite(op)) op = 35;
      if (opacityOut) opacityOut.textContent = String(op);
      preview.setAttribute('data-type', type);
      preview.setAttribute('data-tone', tone);
      preview.setAttribute('data-pos', pos);
      preview.setAttribute('data-size', sizeSel ? sizeSel.value : 'md');
      preview.setAttribute('data-opacity', String(op));
      preview.classList.toggle('is-off', !!(enabled && !enabled.checked));
      if (badge) badge.textContent = enabled && enabled.checked ? '기본 ON' : '기본 OFF';
      if (logoRow) logoRow.hidden = type !== 'logo';
      if (textRow) textRow.hidden = type !== 'text';
      var tonePrev = document.querySelector('.wm-logo-preview-tone');
      if (tonePrev) tonePrev.className = 'wm-logo-preview-tone wm-tone-' + tone;
      mark.className = 'wm-preview-mark is-' + pos;
      mark.style.opacity = String(Math.max(0.1, Math.min(0.8, op / 100)));
      var pw = preview.clientWidth || 360;
      var src = '';
      if (type === 'logo') {
        if (logoSite && logoSite.checked) src = siteLogo;
        else if (fileLogoUrl) src = fileLogoUrl;
        else if (logoUrl && logoUrl.value.trim()) src = logoUrl.value.trim();
        else src = preview.getAttribute('data-logo') || '';
      }
      if (type === 'logo' && src) {
        logoEl.hidden = false;
        logoEl.src = src;
        logoEl.style.width = Math.round(pw * ratio) + 'px';
        logoEl.style.filter = TONE_FILTER[tone] || TONE_FILTER.white;
        textEl.hidden = true;
      } else {
        // 텍스트 워터마크이거나, 로고 이미지가 아예 없어 텍스트로 대체된 경우
        logoEl.hidden = true;
        textEl.hidden = false;
        var txt = type === 'text' ? ((textInput && textInput.value.trim()) || fallbackText) : fallbackText;
        textEl.textContent = txt;
        // 실제 합성과 같은 기준: 글자 전체 폭 = 사진 가로 폭의 ratio(12/18/26%)
        textEl.style.fontSize = '100px';
        var w100 = textEl.getBoundingClientRect().width || 1;
        var fs = Math.max(8, 100 * (pw * ratio) / w100);
        textEl.style.fontSize = fs.toFixed(2) + 'px';
      }
    }
    if (enabled) enabled.addEventListener('change', update);
    if (typeSel) typeSel.addEventListener('change', update);
    if (toneSel) toneSel.addEventListener('change', update);
    if (textInput) textInput.addEventListener('input', update);
    if (opacity) opacity.addEventListener('input', update);
    if (sizeSel) sizeSel.addEventListener('change', update);
    if (logoSite) logoSite.addEventListener('change', update);
    if (logoUrl) logoUrl.addEventListener('input', update);
    if (logoFile) logoFile.addEventListener('change', function () {
      var f = logoFile.files && logoFile.files[0];
      if (f) { fileLogoUrl = URL.createObjectURL(f); update(); }
    });
    for (var i = 0; i < posRadios.length; i += 1) posRadios[i].addEventListener('change', update);
    window.addEventListener('resize', update);
    update();
  })();

})();
