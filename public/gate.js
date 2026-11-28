'use strict';
(() => {
  const form = document.querySelector('#gate');
  const field = document.querySelector('#password');
  const button = document.querySelector('#enter');
  const error = document.querySelector('#error');
  const decoder = new TextDecoder();
  async function read(file) {
    const response = await fetch(new URL(file, location.href), {cache: 'no-store'});
    if (!response.ok) throw new Error('download');
    return new Uint8Array(await response.arrayBuffer());
  }
  async function decrypt(key, bytes) {
    const plain = await crypto.subtle.decrypt({name: 'AES-GCM', iv: bytes.slice(0, 12)}, key, bytes.slice(12));
    return decoder.decode(plain);
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    button.textContent = 'Открываю…';
    error.textContent = '';
    try {
      const [salt, app] = await Promise.all([read('salt.bin'), read('app.enc')]);
      const password = await crypto.subtle.importKey('raw', new TextEncoder().encode(field.value), 'PBKDF2', false, ['deriveKey']);
      const key = await crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:1000000,hash:'SHA-256'},password,{name:'AES-GCM',length:256},false,['decrypt']);
      const html = await decrypt(key, app);
      field.value = '';
      window.readCongressJourneys = async () => JSON.parse(await decrypt(key, await read('journeys.enc')));
      document.open();
      document.write(html);
      document.close();
    } catch (reason) {
      error.textContent = reason.name === 'OperationError' ? 'Пароль не подошёл. Попробуйте ещё раз.' : 'Не удалось загрузить сайт. Проверьте соединение и повторите.';
      field.focus();
      field.select();
    } finally {
      button.disabled = false;
      button.textContent = 'Открыть';
    }
  });
})();
