(() => {
  'use strict';
  const mobile = () => /Android|iPhone|iPad|iPod|IEMobile|Windows Phone|Opera Mini|Mobile/i.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const money = n => Number(n).toLocaleString('ko-KR');
  let qrScript;
  function loadQr() {
    if (typeof window.qrcode === 'function') return Promise.resolve(window.qrcode);
    if (!qrScript) qrScript = new Promise((resolve, reject) => {
      const script = document.createElement('script'); script.src = '/assets/qrcode-generator.js?v=1'; script.async = true;
      script.onload = () => typeof window.qrcode === 'function' ? resolve(window.qrcode) : reject(new Error('QR unavailable'));
      script.onerror = reject; document.head.appendChild(script);
    }).catch(err => { qrScript = null; throw err; });
    return qrScript;
  }
  function qrDraw(canvas, qrFactory, url) {
    const qr = qrFactory(0, 'M'); qr.addData(url); qr.make();
    const size = qr.getModuleCount(), pad = 4, cell = Math.floor(canvas.width/(size + pad*2));
    if (cell < 1) throw Error('QR canvas too small');
    const ctx = canvas.getContext('2d'); const left = Math.floor((canvas.width - cell*(size + pad*2))/2) + pad*cell;
    ctx.fillStyle = '#fff'; ctx.fillRect(0,0,canvas.width,canvas.height); ctx.fillStyle = '#111827';
    for (let row=0;row<size;row++) for(let col=0;col<size;col++) if(qr.isDark(row,col))ctx.fillRect(left+col*cell,left+row*cell,cell,cell);
  }
  document.querySelectorAll('.donate-card[data-toss-bank][data-toss-account]').forEach(card => {
    const bank = card.dataset.tossBank || '', account = card.dataset.tossAccount || '';
    if (!/^[가-힣]{2,12}$/.test(bank) || !/^\d{8,18}$/.test(account)) return;
    const q = selector => card.querySelector(selector);
    const toggle = q('[data-donation-custom]'), custom = q('.donate-custom'), input = q('[data-donation-input]'), send = q('[data-donation-send]'), error = q('[data-donation-error]'), status = q('[data-donation-status]'), dialog = q('[data-donation-qr]'), canvas = q('[data-donation-canvas]'), qrStatus = q('[data-donation-qr-status]'), qrAmount = q('[data-donation-qr-amount]');
    if (!toggle || !custom || !input || !send || !error || !status || !dialog || !canvas || !qrStatus || !qrAmount) return;
    let lastTrigger = null, generation = 0;
    const valid = n => Number.isSafeInteger(n) && n >= 1000 && n <= 99999999;
    const url = amount => 'supertoss://send?bank=' + encodeURIComponent(bank) + '&accountNo=' + encodeURIComponent(account) + '&amount=' + encodeURIComponent(String(amount));
    function openQr(amount, trigger) {
      const seq = ++generation; lastTrigger = trigger;
      qrAmount.textContent = money(amount) + '원';
      qrStatus.textContent = 'QR 코드를 만드는 중입니다.';
      canvas.hidden = true;
      if (!dialog.open) {
        if (typeof dialog.showModal === 'function') dialog.showModal();
        else dialog.setAttribute('open','');
      }
      loadQr().then(factory => {
        if (seq !== generation || !dialog.open) return;
        qrDraw(canvas, factory, url(amount)); canvas.hidden = false;
        qrStatus.textContent = '스마트폰 카메라로 QR을 찍어 토스 송금 화면을 열어 주세요.';
      }).catch(() => { if (seq===generation) qrStatus.textContent = 'QR을 표시하지 못했습니다. 아래 계좌번호를 복사해 은행 앱에서 후원해 주세요.'; });
    }
    function closeQr() { generation++; if (typeof dialog.close === 'function') dialog.close(); else dialog.removeAttribute('open'); if (lastTrigger) lastTrigger.focus(); }
    dialog.addEventListener('close',() => { generation++; if (lastTrigger) lastTrigger.focus(); });
    dialog.querySelectorAll('[data-donation-close]').forEach(b => b.addEventListener('click', closeQr));
    dialog.addEventListener('click', e => { if (e.target===dialog && e.clientX < dialog.getBoundingClientRect().left) closeQr(); });
    function initiate(amount, trigger) {
      if (!valid(amount)) return;
      error.textContent = '';
      if (mobile()) {
        try { window.location.href = url(amount); } catch (_) {}
        setTimeout(() => { if (!document.hidden) status.textContent = '토스 앱이 열리지 않으면 계좌번호를 복사해 은행 앱에서 보내 주세요.'; }, 1800);
      } else openQr(amount, trigger);
    }
    card.querySelectorAll('[data-donation-amount]').forEach(button => button.addEventListener('click', () => initiate(Number(button.dataset.donationAmount), button)));
    toggle.addEventListener('click', () => {
      const opening = custom.hidden; custom.hidden = !opening; toggle.setAttribute('aria-expanded', String(opening));
      if(opening){ input.focus(); error.textContent=''; }
    });
    send.textContent = mobile() ? '토스로 송금' : 'QR 코드 보기';
    input.addEventListener('input', () => { const digits=input.value.replace(/\D/g,'').slice(0,8); input.value=digits?money(Number(digits)):'';error.textContent=''; });
    function customSend(){ const amount=Number(input.value.replace(/\D/g,'')); if(!valid(amount)){error.textContent='1,000원 이상 99,999,999원 이하의 금액을 입력해 주세요.';input.focus();return;} initiate(amount,send); }
    send.addEventListener('click', customSend); input.addEventListener('keydown', e => {if(e.key==='Enter'){e.preventDefault();customSend();}});
  });
})();