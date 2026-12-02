'use strict';
(() => {
  const portal = new URL('../lesgaft-seating/', location.href);
  function isPortal() {
    try {
      return parent !== window && parent.location.origin === location.origin &&
        parent.location.pathname.replace(/index\.html$/, '') === portal.pathname &&
        new URLSearchParams(location.search).has('embedded');
    } catch { return false; }
  }
  if (!isPortal()) return;
  async function decryptFile(key, file) {
    const response = await fetch(new URL(file, location.href), {cache:'no-store'});
    if (!response.ok) throw Error('download');
    const bytes = new Uint8Array(await response.arrayBuffer());
    const data = await crypto.subtle.decrypt({name:'AES-GCM', iv:bytes.subarray(0,12)}, key, bytes.subarray(12));
    return new TextDecoder().decode(data);
  }
  window.addEventListener('message', async function receive(event) {
    if (event.origin !== location.origin || event.source !== parent || !isPortal() ||
        event.data?.type !== 'congress-transfer-key') return;
    window.removeEventListener('message', receive);
    try {
      const key = event.data.key;
      const html = await decryptFile(key, 'app.enc');
      window.readCongressJourneys = async () => JSON.parse(await decryptFile(key, 'journeys.enc'));
      const mount = window.mountTransferPortal;
      document.open();
      document.write(html);
      document.close();
      mount();
    } catch { parent.postMessage({type:'congress-transfer-error'}, location.origin); }
  });
  parent.postMessage({type:'congress-transfer-gate'}, location.origin);
})();
