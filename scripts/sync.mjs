import {pbkdf2Sync, randomBytes, createCipheriv, createHash} from 'node:crypto';
import {readFile, writeFile, appendFile} from 'node:fs/promises';
import {readRegistry} from './journeys.mjs';

const base = 'https://cloud-api.yandex.net/v1/disk/public/resources';
const params = new URLSearchParams({public_key: process.env.YANDEX_REGISTRY});
async function request(url) {
  for (let n = 0; n < 3; n++) {
    try {
      const res = await fetch(url, {signal: AbortSignal.timeout(35000)});
      if (res.ok) return res;
    } catch {}
    if (n < 2) await new Promise(resolve => setTimeout(resolve, 2000 * (n+1)));
  }
  throw Error('Источник данных временно недоступен');
}
if (!process.env.CONGRESS_PASSWORD || !process.env.YANDEX_REGISTRY) throw Error('Не настроен источник или ключ');
const meta = await (await request(base+'?'+params+'&fields=md5,size,modified')).json();
if (!meta.md5 || !(meta.size > 0 && meta.size < 8000000) || !meta.modified) throw Error('Некорректные сведения о таблице');
const revision = createHash('sha256').update(meta.md5 + (process.env.GITHUB_SHA || '')).digest('hex');
if (process.env.GITHUB_EVENT_NAME === 'schedule') {
  const [owner, repo] = process.env.GITHUB_REPOSITORY.split('/');
  const url = new URL(repo + '/revision.txt', 'https://' + owner + '.github.io/');
  try {
    const previous = await fetch(url, {cache:'no-store',signal:AbortSignal.timeout(8000)});
    if (previous.ok && (await previous.text()).trim() === revision) {
      await appendFile(process.env.GITHUB_OUTPUT,'unchanged=true\n');
      process.exit(0);
    }
  } catch {}
}
const link = await (await request(base+'/download?'+params)).json();
const bytes = new Uint8Array(await (await request(link.href)).arrayBuffer());
if (bytes.length !== meta.size || createHash('md5').update(bytes).digest('hex') !== meta.md5) throw Error('Таблица изменилась во время чтения');
const {trips,buses} = readRegistry(bytes);
if (!trips.length) throw Error('В сводке не обнаружены поездки');
const salt = await readFile('public/salt.bin');
const key = pbkdf2Sync(process.env.CONGRESS_PASSWORD,salt,1000000,32,'sha256');
// Verify the password against the encrypted application before replacing a working deployment.
const {createDecipheriv} = await import('node:crypto');
const app = await readFile('public/app.enc');
const check = createDecipheriv('aes-256-gcm',key,app.subarray(0,12));
check.setAuthTag(app.subarray(-16));
const template = Buffer.concat([check.update(app.subarray(12,-16)),check.final()]).toString('utf8');

function escaped(value) {
  return String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
}
const dateLabel = new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',timeZone:'UTC'});
const program = template.replace(/(<section class="program-day"[^>]*><h2>([^,<]+),[^<]*<\/h2><p class="subject">[^<]*<\/p>)(?:<!--bus-contacts-->[\s\S]*?<!--\/bus-contacts-->)?/g, (match,heading,date) => {
  const daily = buses.filter(bus => dateLabel.format(new Date(bus.day+'T12:00:00Z')) === date);
  if (!daily.length) return heading;
  daily.sort((a,b) => a.pickup.localeCompare(b.pickup));
  const rows = daily.map(bus => '<p><strong>'+escaped(bus.pickup)+' · '+escaped(bus.vehicleType)+'</strong><br>'+
    escaped(bus.from)+' · '+escaped(bus.vehicle)+'<br>'+escaped(bus.driver)+'</p>');
  return heading+'<!--bus-contacts--><details open><summary>Водители автобусов</summary>'+rows.join('')+'</details><!--/bus-contacts-->';
});
if (program !== template) {
  const programIv = randomBytes(12);
  const programCipher = createCipheriv('aes-256-gcm',key,programIv);
  await writeFile('public/app.enc', Buffer.concat([programIv,programCipher.update(program,'utf8'),programCipher.final(),programCipher.getAuthTag()]));
}
const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv);
const body = Buffer.from(JSON.stringify({modified:meta.modified,trips}));
await writeFile('public/journeys.enc', Buffer.concat([iv,cipher.update(body),cipher.final(),cipher.getAuthTag()]));
console.log('Сводка обновлена. Поездок: '+trips.length);

await writeFile('public/revision.txt',revision);
