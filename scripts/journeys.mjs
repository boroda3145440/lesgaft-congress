import sax from './vendor/sax.cjs';
import fflate from './vendor/fflate.cjs';
function participantTrips(workbook, ordered) {
  const {rows,epoch1904}=workbook;
  const idx=rows.findIndex(r=>r.some(v=>clean(v)==='ФИО'));
  if(idx<1)throw Error('Не найдены заголовки листа участников');
  const columns=rows[idx].map(normalized);
  const groups=rows[idx-1].map(normalized);
  const name=columns.indexOf('фио'),note=columns.indexOf('комментарий'),hotel=columns.indexOf('гостиница');
  const orderedGuests=new Set(ordered.flatMap(t=>t.guests.split(/\r?\n/).map(g=>t.way+'|'+normalized(g))));
  const grouped=new Map();
  for(const way of ['in','out']){
    const incoming=way==='in';
    const start=groups.indexOf(incoming?'прибытие':'отъезд');
    const end=groups.findIndex((v,i)=>i>start&&v);
    if(start<0||end<0||name<0)throw Error('Изменились колонки поездок участников');
    const at=label=>{const offset=columns.slice(start,end).indexOf(label);if(offset<0)throw Error('Нет колонки '+label);return start+offset;};
    const flag=at('трансфер'), date=at(incoming?'дата прибытия':'дата отъезда');
    const tm=at(incoming?'время прибытия':'время отъезда');
    const place=at(incoming?'место прибытия (вокзал / аэропорт)':'место отъезда (вокзал / аэропорт)');
    const flightCol=at('рейс / поезд, вагон, место'),pickupCol=at('время подачи авто');
    const pickupDay=incoming?date:at('дата подачи авто');
    const vehicleCol=at('авто (номер, водитель, телефон)');
    for(const row of rows.slice(idx+1)){
      const guest=clean(row[name]), mark=normalized(row[flag]);
      const personalCar=clean(row[vehicleCol]).match(/^личное авто(?:\s*·\s*(.+))?$/iu);
      const taxi=!personalCar && /^такси(?:$|[ ,(])/.test(mark);
      if(!guest||(!taxi&&!personalCar)||orderedGuests.has(way+'|'+normalized(guest)))continue;
      const ticketDay=asDate(row[date],epoch1904), time=asTime(row[tm]);
      const pick=asTime(row[pickupCol]), pickup=/^\d{1,2}:\d{2}/.test(pick)?pick:'';
      const day=asDate(row[pickupDay],epoch1904)||ticketDay;
      const call=/звон/.test(normalized(row[pickupCol])+' '+normalized(row[pickupDay]));
      const notes=clean(row[note]), optional=/по возможности|если получится/i.test(notes);
      const station=clean(row[place]), lodging=clean(row[hotel]), flight=clean(row[flightCol]);
      const request={taxi,personal:Boolean(personalCar),way,id:'',guests:guest,day,pickup,ticketDay,time,flight,
        from:incoming?station:lodging,to:incoming?lodging:station,vehicle:'',vehicleType:taxi?'Такси':'Личное авто',count:1,optional,call};
      if(personalCar?.[1])request.volunteers=volunteerNames(personalCar[1]);
      // A shared instruction and matching journey details are both required to combine passengers.
      const instruction=notes.split(/[.!?]/).find(sentence=>/вместе/i.test(sentence));
      const key=JSON.stringify([request.vehicleType,request.volunteers,way,day,time,pickup,flight,station,lodging,optional,call,instruction?normalized(instruction):guest]);
      const existing=grouped.get(key);
      if(existing){existing.guests+='\n'+guest;existing.count+=1;}else grouped.set(key,request);
    }
  }
  return Array.from(grouped.values());
}
const decode = b => new TextDecoder().decode(b);
function xml(input, handlers) {
  if (!input) throw Error('Не найден лист книги');
  const p = sax.parser(true, {trim:false});
  p.onopentag = node => handlers.open?.(node.name.split(':').pop(), node.attributes);
  p.onclosetag = name => handlers.close?.(name.split(':').pop());
  p.ontext = p.oncdata = s => handlers.text?.(s);
  p.write(decode(input)).close();
}
function readSheetRows(bytes, sheetName) {
  const files = fflate.unzipSync(bytes,{filter:f =>
    (f.name === 'xl/workbook.xml' || f.name === 'xl/_rels/workbook.xml.rels' ||
     f.name === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(f.name)) && f.originalSize < 12000000});
  let id, target, epoch1904=false;
  xml(files['xl/workbook.xml'], {open(n,a){
    if(n==='sheet' && a.name===sheetName) id=a['r:id'];
    if(n==='workbookPr') epoch1904=['1','true'].includes(a.date1904);
  }});
  xml(files['xl/_rels/workbook.xml.rels'], {open(n,a){if(n==='Relationship' && a.Id===id) target=a.Target;}});
  if(!target) throw Error('Лист «Трансферы» не найден');
  const strings=[];
  let value='', collecting=false;
  if(files['xl/sharedStrings.xml']) xml(files['xl/sharedStrings.xml'],{
    open(n){if(n==='si')value='';if(n==='t')collecting=true;},
    text(s){if(collecting)value+=s;},
    close(n){if(n==='t')collecting=false;if(n==='si')strings.push(value);}
  });
  const rows=[];let row, col, type;
  xml(files[target.startsWith('/')?target.slice(1):'xl/'+target],{
    open(n,a){
      if(n==='row')row=[];
      if(n==='c'){col=0;for(const ch of (a.r||'').match(/^[A-Z]+/)?.[0]||'')col=col*26+ch.charCodeAt(0)-64;type=a.t;value='';}
      if(n==='v'||n==='t')collecting=true;
    },
    text(s){if(collecting)value+=s;},
    close(n){
      if(n==='v'||n==='t')collecting=false;
      if(n==='c'&&col>0)row[col-1]=type==='s'?strings[Number(value)]:value;
      if(n==='row')rows.push(row);
    }
  });
  return {rows,epoch1904};
}
const clean = s => String(s??'').trim().replace(/\u2014/g,'–');
const normalized = s => clean(s).toLowerCase().replace(/ё/g,'е');
function volunteerNames(value) {
  return clean(value).split(/[;,\n/]+/).map(name=>name.trim()).filter(name=>
    name && /^[\p{L}.\s-]+$/u.test(name) && !/^(?:не будет|нет|не назначен[аы]?|не указан[аы]?|уточняется|не требуется|[-–])$/i.test(name));
}
function asDate(value, epoch1904) {
  const s=clean(value);
  if(!s)return '';
  if(/^\d{4}-\d\d-\d\d/.test(s))return s.slice(0,10);
  const m=s.match(/^(\d\d?)\.(\d\d?)\.(\d{2}|\d{4})$/);
  if(m)return (m[3].length===2?'20':'')+m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0');
  if(Number.isFinite(+s) && +s>0 && +s<110000)return new Date(Date.UTC(epoch1904?1904:1899,epoch1904?0:11,epoch1904?1:30)+Math.floor(+s)*86400000).toISOString().slice(0,10);
  return '';
}
function asTime(value){
  const s=clean(value);
  if(!s)return '';
  if(/^\d+(\.\d+)?$/.test(s)){
    const min=Math.round((Number(s)%1)*1440)%1440;
    return String(Math.floor(min/60)).padStart(2,'0')+':'+String(min%60).padStart(2,'0');
  }
  return s.replace(/^(\d\d?:\d\d):00$/,'$1');
}
const columns={
  guests:'Пассажиры (ФИО)',id:'№ машины',way:'Направление',day:'Дата подачи',
  pickup:'Время подачи',from:'Место подачи',to:'Место назначения',count:'Кол-во чел.',
  flight:'Рейс / поезд',time:'Время прилёта / отправления',vehicle:'Авто (марка, госномер)',
  driver:'Водитель (ФИО, телефон)',vehicleType:'Тип ТС по числу пассажиров',
  volunteer:'Волонтёр',state:'Статус трансфера',ticketDay:'Дата по билету / письму',note:'Комментарий'
};
export function readRegistry(bytes){
  const {rows,epoch1904}=readSheetRows(bytes,'Трансферы');
  const header=rows.findIndex(row=>row.some(c=>normalized(c)===normalized(columns.guests)));
  if(header<0) throw Error('Изменились заголовки книги');
  const index=Object.fromEntries(Object.entries(columns).map(([k,v])=>[k,rows[header].findIndex(c=>normalized(c)===normalized(v))]));
  if(Object.values(index).some(v=>v<0)) throw Error('Изменились столбцы книги');
  const participants=readSheetRows(bytes,'Участники');
  const headings=participants.rows.findIndex(row=>row.some(cell=>normalized(cell)==='закрепленный волонтер'));
  if(headings<0)throw Error('Не найдена колонка волонтёра');
  const cols=participants.rows[headings].map(normalized);
  const guestCol=cols.indexOf('фио'),volCol=cols.indexOf('закрепленный волонтер');
  const isShel=(value)=>normalized(value).split(/[\s,;/]+/).includes(normalized(process.env.VIP_VOLUNTEER));
  const byGuest=new Map();
  for(const row of participants.rows.slice(headings+1)){
    const guest=normalized(row[guestCol]);
    if(guest)byGuest.set(guest,[...(byGuest.get(guest)||[]),...volunteerNames(row[volCol])]);
  }
  const forGuests=names=>[...new Set(names.split(/\r?\n/).flatMap(name=>byGuest.get(normalized(name))||[]))];
  const trips=[];
  const buses=[];
  for(const row of rows.slice(header+1)){
    const get=k=>clean(row[index[k]]);
    const state=normalized(get('state')), car=normalized(get('vehicle')), direction=normalized(get('way'));
    if(direction === 'автобус'){
      const day=asDate(get('day'),epoch1904);
      if(day && get('driver') && !/отмен|снят/.test(state)){
        buses.push({day, pickup:asTime(get('pickup')), vehicleType:get('vehicleType'),
          vehicle:get('vehicle'), driver:get('driver'), from:get('from')});
      }
      continue;
    }
    if(!['прибытие','отъезд'].includes(direction)||!get('guests')||/не нуж|сняти|снят|отмен|такси|самостоят/.test(state+' '+car))continue;
    const assigned=/[а-яa-z]\s*\d{3}\s*[а-яa-z]{2}\s*\d{2,3}/i.test(car) || Boolean(car && get('driver') && !/заказ|уточ|ожида/.test(car));
    const ordered=/^заказан[аоы]?(?:\s|$)/.test(state)||/^заказан[аоы]?(?:\s|$)/.test(car);
    const requested=car==='в заявке интерсервису'||state==='в заявке интерсервису';
    if(!ordered&&!assigned&&!requested)continue;
    const volunteers=get('volunteer')?volunteerNames(get('volunteer')):forGuests(get('guests'));
    trips.push({volunteers,vip:volunteers.some(isShel),id:get('id'),way:direction==='прибытие'?'in':'out',guests:get('guests'),
      day:asDate(get('day'),epoch1904),pickup:asTime(get('pickup')),from:get('from'),to:get('to'),
      ticketDay:asDate(get('ticketDay'),epoch1904),time:asTime(get('time')),flight:get('flight'),count:get('count'),
      vehicle:assigned?get('vehicle'):'',driver:get('driver'),vehicleType:get('vehicleType'),preliminary:requested||/предварител/i.test(get('note'))||/\d[:.]\d\d\s*[–-]/.test(get('pickup'))});
  }
  for(const trip of participantTrips(participants,trips)){
    const volunteers=trip.volunteers||forGuests(trip.guests);
    trips.push({...trip,volunteers,vip:volunteers.some(isShel)});
  }
  const clock=trip=>trip.pickup||((trip.taxi||trip.personal)&&trip.time)||'99';
  trips.sort((a,b)=>(a.day||'9999').localeCompare(b.day||'9999')||clock(a).localeCompare(clock(b))||Number(a.id)-Number(b.id));
  return {trips,buses};
}

export function journeys(bytes){
  return readRegistry(bytes).trips;
}
