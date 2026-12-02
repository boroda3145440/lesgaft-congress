'use strict';
(() => {
  const gate = document.querySelector('#gate');
  const field = document.querySelector('#password');
  const prompt = document.querySelector('#prompt');
  const dots = document.querySelector('#dots');
  const decoder = new TextDecoder();
  let busy = false;
  const embedded=window.parent!==window&&new URLSearchParams(location.search).has('embedded');
  function isPortal(){
    try{return embedded&&parent.location.origin===location.origin&&parent.location.pathname.replace(/index\.html$/,'')===new URL('../lesgaft-seating/',location.href).pathname}
    catch{return false}
  }

  async function read(file) {
    const response = await fetch(new URL(file, location.href), {cache: 'no-store'});
    if (!response.ok) throw new Error('download');
    return new Uint8Array(await response.arrayBuffer());
  }

  async function decrypt(key, bytes) {
    const plain = await crypto.subtle.decrypt({name: 'AES-GCM', iv: bytes.slice(0, 12)}, key, bytes.slice(12));
    return decoder.decode(plain);
  }

  function paint() {
    dots.querySelectorAll('.pin-dot').forEach((dot, i) => dot.classList.toggle('on', i < field.value.length));
  }

  async function unlock(pin,silent=false) {
    busy = true;
    gate.classList.add('busy');
    field.readOnly = true;
    prompt.textContent = 'Проверяю код…';
    try {
      const [salt, app] = await Promise.all([read('salt.bin'), read('app.enc')]);
      const password = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey']);
      const key = await crypto.subtle.deriveKey(
        {name:'PBKDF2', salt, iterations:1000000, hash:'SHA-256'}, password,
        {name:'AES-GCM', length:256}, false, ['decrypt']
      );
      const html = await decrypt(key, app);
      if(isPortal())parent.postMessage({type:'congress-transfer-open',pin},location.origin);
      field.value = '';
      window.readCongressJourneys = async () => JSON.parse(await decrypt(key, await read('journeys.enc')));
      const mountPortal=window.mountTransferPortal;
      document.open();
      document.write(html);
      document.close();
      mountPortal?.();
    } catch (reason) {
      prompt.textContent = silent?'Введите код для трансферов':reason.name === 'OperationError' ? 'Код не подошёл' : 'Ошибка загрузки. Введите код ещё раз.';
      field.value = '';
      paint();
      dots.classList.add('shake');
    } finally {
      busy = false;
      field.readOnly = false;
      gate.classList.remove('busy');
    }
  }

  function enter(value) {
    if (busy) return;
    dots.classList.remove('shake');
    field.value = value.replace(/\D/g, '').slice(0, field.maxLength);
    paint();
    if (field.value.length === field.maxLength) unlock(field.value);
    else prompt.textContent = 'Введите код-пароль';
  }

  field.addEventListener('input', () => enter(field.value));
  if(isPortal()){
    window.addEventListener('message',e=>{
      if(e.origin===location.origin&&e.source===parent&&isPortal()&&e.data?.type==='congress-transfer-session'&&/^\d{4}$/.test(e.data.pin)&&!busy)void unlock(e.data.pin,true);
    });
    parent.postMessage({type:'congress-transfer-gate'},location.origin);
  }
  for (const key of gate.querySelectorAll('[data-digit]')) {
    key.addEventListener('click', () => enter(field.value + key.dataset.digit));
  }
  document.querySelector('#erase').addEventListener('click', () => enter(field.value.slice(0, -1)));
  document.addEventListener('keydown', event => {
    if (event.target === field || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
    if (/^\d$/.test(event.key) || event.key === 'Backspace') {
      event.preventDefault();
      enter(event.key === 'Backspace' ? field.value.slice(0, -1) : field.value + event.key);
    }
  });
  document.addEventListener('paste', event => {
    if (event.target === field) return;
    const code = event.clipboardData.getData('text').trim();
    if (/^\d{4}$/.test(code)) {
      event.preventDefault();
      enter(code);
    }
  });
  // Autofill can finish while the deferred script is still downloading.
  if(field.value)enter(field.value);
})();
