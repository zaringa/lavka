'use strict';
const $ = selector => document.querySelector(selector);
const main = $('#main'), dialog = $('dialog');
const format = new Intl.NumberFormat('ru-RU');
const rub = n => format.format(n) + ' ₽';
const signed = n => (n > 0 ? '+' : '') + rub(n);
const escapeHTML = value => String(value).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const glyphs = {
  bag:'M4 8h16l1 13H3L4 8Zm4 1V6a4 4 0 0 1 8 0v3',
  book:'M5 3h15v18H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm2 0v18m4-13h5m-5 4h4',
  bars:'M4 20V10h3v10zm7 0V4h3v16zm7 0v-7h3v7z',
  gear:'M4 9 3 7l4-4 2 1 1-2h4l1 2 2-1 4 4-1 2 2 1v4l-2 1 1 2-4 4-2-1-1 2h-4l-1-2-2 1-4-4 1-2-2-1v-4z M15.5 12a3.5 3.5 0 1 0-7 0 3.5 3.5 0 1 0 7 0',
  search:'M17 10a7 7 0 1 0-14 0 7 7 0 1 0 14 0Zm-2 5 6 6',
  time:'M21 12a9 9 0 1 0-18 0 9 9 0 1 0 18 0Zm-9-5v6l4 2',
  play:'m4 5 8 7-8 7zm9 0 8 7-8 7z',
  wallet:'M20 8V6H5a2 2 0 0 1 0-4h12v4M3 4v14q0 2 2 2h15v-4m1-6h-5a3 3 0 1 0 0 6h5zM16 13h.2',
  up:'M5 19 19 5M7 5h12v12',down:'m19 5-14 14M5 7v12h12',
  growth:'M3 17l6-6 4 4 8-10m-7 0h7v7',close:'M5 5l14 14M5 19 19 5',
  plus:'M12 5v14m-7-7h14',check:'m4 12 5 5L20 6',
  auto:'M3 10a9 9 0 0 1 15-5l3 3m0-6v6h-6M21 14a9 9 0 0 1-15 5l-3-3m0 6v-6h6',
  box:'m3 7 9-5 9 5v10l-9 5-9-5zm0 0 9 5 9-5m-9 5v10M8 4.5l9 5',
  arrow:'M4 12h16m-7-7 7 7-7 7', back:'M20 12H4m7-7-7 7 7 7',
  sun:'M17 12a5 5 0 1 0-10 0 5 5 0 1 0 10 0ZM12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2',
};
const icon = k => `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="${glyphs[k]}"/></svg>`;
document.querySelectorAll('[data-icon]').forEach(e => e.insertAdjacentHTML('afterbegin',icon(e.dataset.icon)));

// Tiny product sprites share the pixel grid of the shop.
const sprites = {
  bread:['0011111100','0122222210','1225225221','1232522521','1333333331','0144444410','0011111100'],
  milk:['0001111000','0015555100','0111111100','0155556100','0155666100','0166666100','0165566100','0155556100','0111111100'],
  apple:['0000107710','0000147100','0011181100','0188888810','1858888881','1888888891','0188888910','0199899910','0011011100'],
  cheese:['0000011000','0001122100','0112222210','1223222221','1111111111','1322343331','1333333431','1111111111'],
  juice:['0011111100','0012222100','0111111110','0155555710','0122777210','0122332710','0122332710','0177777710','0111111110'],
  coffee:['0011111100','0017447100','0111111110','0144444410','0145555410','0145455410','0145555410','0144444410','0111111110'],
};
function product(sku) {
  const rows = sprites[sku];
  if (!rows) return '';
  const colors = ['', '#313a30','#ffcf64','#e69841','#9e582e','#fffdf0','#79bcde','#71b974','#fa6650','#c94733'];
  let pixels='';
  rows.forEach((row,y) => [...row].forEach((c,x) => {
    if(c!=='0') pixels+=`<path fill="${colors[c]}" d="M${x} ${y+Math.floor((10-rows.length)/2)}h1v1h-1z"/>`;
  }));
  return `<svg class="sprite" aria-hidden="true" viewBox="0 0 10 10" shape-rendering="crispEdges">${pixels}</svg>`;
}
let state, storeId=1, busy=false, noticeTimer, requestIndex=0;
const store = () => state.stores.find(s => s.id===storeId);
const screenName = () => ['#ledger','#demand'].includes(location.hash) ? location.hash : '#shop';
const stageNames = ['','Ларёк','Магазин','Торговая сеть'];
const types = {buy:'Закупка',sell:'Продажа',auto:'Автозаказ',withdraw:'Вывод',upgrade:'Расширение',miss:'Отказ',open:'Открытие'};
const item = sku => store().products.find(p=>p.sku===sku);
let stockFilter = {q:'',mode:''};
const newFilters = () => ({q:'',kind:'',start:'',end:'',page:1});
let filters = newFilters();
const option = (k,label,current) => `<option value="${k}" ${k===current?'selected':''}>${label}</option>`;
// A revision protects the server from stale tabs. Busy also prevents a second UI submission.
const spin = flag => {
  busy=flag;
  $('#status').textContent=flag?'Сохраняем…':'Сохранено';
  document.body.classList.toggle('busy',flag);
};
function toast(msg, bad=false) {
  const box=$('#toast');
  box.textContent=msg;
  box.hidden=false;
  box.className=bad?'bad':'';
  clearTimeout(noticeTimer);
  noticeTimer=setTimeout(()=>box.hidden=true,5500);
}
async function api(path,data) {
  const result=await fetch('/api/'+path,data?{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)
  }:{cache:'no-store'});
  const response=await result.json();
  if(!result.ok) throw Object.assign(new Error(response.error || 'Ошибка сервера'),{status:result.status});
  return response;
}
async function load() {
  try {
    state=await api('state');
    if(!store()) storeId=1;
    spin(false);
    render();
  } catch {
    $('#status').textContent='Нет связи';
    main.innerHTML='<p>Не удалось загрузить игру. Проверьте, запущен ли сервер.</p><button data-act="retry">Повторить</button>';
  }
}
async function act(action,extra={}) {
  if (busy) return;
  spin(true);
  try {
    const res=await api('action',{action,store:storeId,revision:state.revision,...extra});
    state=res.state;
    if(action==='reset') {
      filters=newFilters(); storeId=1; stockFilter={q:'',mode:''};
      history.replaceState(null,'','#shop');
    }
    dialog.close();
    render();
    toast(res.message);
  } catch(e) {
    if(e.status===409 || !e.status) {
      dialog.close();
      await load();
      toast(e.status ? e.message : 'Связь прервалась. Проверьте журнал перед повтором.',true);
    } else if (dialog.open) $('#form-error').textContent=e.message;
    else toast(e.message,true);
  } finally {
    spin(false);
    if (!$('#title')) $('#status').textContent='Нет связи';
  }
}
function render() {
  if(!state) return;
  requestIndex++;
  const page=screenName(), s=store();
  document.querySelectorAll('nav a').forEach(e=>{
    if(e.hash===page) e.setAttribute('aria-current','page');
    else e.removeAttribute('aria-current');
  });
  const title=page==='#shop'?stageNames[state.stage]:page==='#ledger'?'Журнал операций':'Спрос';
  const places=state.stores.length>1?`<select id="store" aria-label="Точка продаж">${state.stores.map(u=>option(u.id,u.name,storeId)).join('')}</select>`:'';
  main.innerHTML=`<div class="title-row">
    <div class="headline"><h1 id="title">${title}</h1>${places || (page==='#shop'?`<span class="level">Этап ${state.stage} / 3</span>`:'')}</div>
    <div class="time"><b>${icon('sun')} День ${state.day}</b><button class="dark" data-act="time">${icon('play')} Пропустить время</button></div>
  </div><section id="body"></section>`;
  if(page==='#shop') shop(s);
  if(page==='#demand') demand(s);
  if(page==='#ledger') ledger();
}
function shop(s) {
  const c=s.customer,p=item(c.sku),u=state.upgrade;
  const ok=p.stock>=c.qty;
  const level=u?Math.floor(100*Math.min(u.current/u.sales,1)):100;
  $('#body').innerHTML=`<div class="grid">
    <article class="card scene">
      <canvas id="world" width="480" height="200" role="img" aria-label="Точка продаж и очередь покупателей"></canvas>
      <div class="customer">
        <div class="bubble">${product(p.sku)}</div>
        <div class="order"><div class="muted">Покупатель · ${c.name}</div><strong>${p.name} × ${c.qty}</strong>${ok?'':'<div class="danger">Не хватает товара</div>'}</div>
        <div class="order-buttons">${ok?
          `<button class="gold" data-act="sell">Продать за ${rub(c.qty*p.price)} ${icon('arrow')}</button>`:
          `<button data-act="sell">Отказать</button><button class="gold" data-act="buy" data-sku="${p.sku}">Заказать</button>`}
        </div>
      </div>
    </article>
    <aside>
      <article class="card cash">
        <div class="row"><span class="eyebrow">В кассе</span><button class="small" data-act="withdraw">${icon('wallet')} Забрать</button></div>
        <div class="balance">${rub(s.cash)}</div>
        <div class="money-row"><span>${icon('up')}Выручка</span><b>${rub(s.revenue)}</b></div>
        <div class="money-row"><span>${icon('down')}Расходы</span><b>${rub(s.expenses)}</b></div>
        <div class="money-row pocket"><span>${icon('wallet')}Личный кошелёк</span><b>${rub(state.wallet)}</b></div>
      </article>
      <article class="card progress">
        <div class="row"><strong>${u?(state.stage===1?'Открыть магазин':'Открыть сеть'):'Сеть открыта'}</strong>${icon('growth')}</div>
        ${u?`<div class="meter"><i style="width:${level}%"></i></div>
          <div class="row muted"><span>${u.current} / ${u.sales} продаж</span><b>${rub(u.cost)}</b></div>
          <button class="wide ${u.ready?'green':''}" data-act="upgrade">${u.ready?'Расширить бизнес':'Условия расширения'} ${icon('arrow')}</button>`:
          `<p>Две точки, общий кошелёк. Переключайте точки рядом с заголовком.</p><b>Общая касса · ${rub(state.stores.reduce((n,v)=>n+v.cash,0))}</b>`}
      </article>
    </aside>
  </div>
  <section class="card stocks">
    <div class="stock-head"><h2>Товары <small>${s.products.length}</small></h2>
      <div class="stock-tools">
        <label class="search">${icon('search')}<input type="search" id="sq" aria-label="Поиск товаров" placeholder="Поиск" value="${escapeHTML(stockFilter.q)}"></label>
        <select id="stock-mode" aria-label="Наличие">${[['','Все'],['low','Мало'],['empty','Закончились'],['in','В наличии']].map(v=>option(...v,stockFilter.mode)).join('')}</select>
      </div>
      <button data-act="rule" class="${s.rule.enabled?'green':''}">${icon('auto')} Автозаказ <span class="dot ${s.rule.enabled?'on':''}"></span></button>
    </div>
    <div id="stock-list"></div>
  </section>`;
  window.drawShop?.($('#world'),state.stage,(state.revision+storeId-1)%6);
  stock();
}
function stock() {
  const s=store(), limit=s.rule.threshold;
  const rows=s.products.filter(p=>p.name.toLowerCase().includes(stockFilter.q.trim().toLowerCase())&&
    ({'':true,low:p.stock<=limit,empty:!p.stock,in:p.stock>0})[stockFilter.mode]);
  $('#stock-list').innerHTML=rows.length?`<table class="stock"><thead><tr><th>Товар</th><th>Остаток</th><th>Закупка</th><th>Продажа</th><th>Разница</th><th></th></tr></thead><tbody>
  ${rows.map(p=>`<tr>
    <td><strong>${product(p.sku)}${p.name}</strong></td>
    <td><span class="count ${p.stock<=limit?'low':''}">${p.stock} шт.</span></td>
    <td data-label="Закупка">${rub(p.cost)}</td><td data-label="Продажа">${rub(p.price)}</td>
    <td class="positive" data-label="Разница">${signed(p.price-p.cost)}</td>
    <td><button class="small" data-act="buy" data-sku="${p.sku}" aria-label="Заказать · ${p.name}">${icon('plus')} Заказать</button></td>
  </tr>`).join('')}</tbody></table>`:'<p class="empty">Под эту выборку ничего не подходит. Измените название или фильтр наличия.</p>';
}

function ledger(){
  $('#body').innerHTML=`<section class="card history">
    <form id="filters">
      <label class="search">${icon('search')}<input id="q" name="q" type="search" aria-label="Поиск операций" maxlength="200" placeholder="Товар, операция или №" value="${escapeHTML(filters.q)}"></label>
      <select aria-label="Тип операции" name="kind">${Object.entries({'':'Все операции',...types}).map(v=>option(...v,filters.kind)).join('')}</select>
      ${['start','end'].map((k,i)=>`<label>${i?'По':'С'} <input type="number" min="1" max="${state.day}" name="${k}" aria-label="${i?'Последний':'Первый'} день" value="${filters[k]}" placeholder="${i?state.day:1}"></label>`).join('')}
      <button class="dark">Показать</button><button type="button" data-act="clear">Сбросить</button>
    </form>
    <div id="results" aria-live="polite">Загрузка журнала…</div>
  </section>`;
  fetchRows();
}
// Ignore older responses if the player switches the page or changes filters in flight.
async function fetchRows(){
  const id=++requestIndex, params=new URLSearchParams({store:storeId,...filters});
  for (const k of ['start','end']) if(!params.get(k)) params.delete(k);
  try {
    const {summary:f,rows,page,pages,total}=await api('ledger?'+params);
    if(id!==requestIndex)return;
    filters.page=page;
    $('#results').innerHTML=`<div class="report">
      <div class="row"><h2>Дни ${filters.start||1}–${filters.end||state.day} · ${store().name}</h2>
        <b class="${f.balanced?'positive':'danger'}">${f.balanced?icon('check')+' Касса и остатки сходятся':'Обнаружено расхождение'}</b>
      </div>
      <div class="stats">${[['На старте',f.opening],['Выручка',f.revenue],['Расходы',f.expenses],['Результат',f.net],['Забрали',f.withdrawn],['В конце',f.closing]].map(([k,v])=>`<div>${k}<b>${rub(v)}</b></div>`).join('')}</div>
      <details><summary>Как сверить итоги</summary>
        <p>На старте учтён капитал при открытии. Результат за период равен выручке за вычетом закупок, автозаказов и расширений. Для сверки прибавьте результат к начальной кассе и вычтите выводы в кошелёк. Система также пересчитывает текущие остатки и кассу с первого дня.</p></details>
      <div class="muted">Итоги за весь выбранный период. Поиск и тип операции меняют только строки ниже.</div>
    </div>
    <div class="row pages"><b>Записей · ${format.format(total)}</b><div>
      <button class="small" data-act="prev" aria-label="Предыдущая страница" ${page===1?'disabled':''}>${icon('back')}</button>
      ${page} / ${pages}
      <button class="small" data-act="next" aria-label="Следующая страница" ${page===pages?'disabled':''}>${icon('arrow')}</button>
    </div></div>
    ${rows.length?`<div class="scroll"><table class="journal"><thead><tr><th>№</th><th>День</th><th>Операция</th><th>Товар</th><th>Кол-во</th><th>Осталось</th><th>Сумма</th><th>Касса</th></tr></thead>
      <tbody>${rows.map(r=>`<tr><td class="muted">${r.id}</td><td>${r.day}</td>
        <td><span class="tag ${r.kind}">${types[r.kind]}</span></td><td>${r.name||'—'}</td>
        <td>${r.qty||'—'}</td><td>${r.stock??'—'}</td>
        <td class="${r.delta>0?'positive':r.delta<0?'danger':''}">${signed(r.delta)}</td><td><b>${rub(r.cash)}</b></td></tr>`).join('')}</tbody></table></div>`:
      '<p class="empty">Операций по заданным условиям нет.</p>'}`;
  } catch(e) {
    if(id===requestIndex) $('#results').textContent=e.message;
  }
}
function demand(s) {
  const sum=s.products.reduce((n,p)=>n+p.weight,0);
  const percent=n=>n.toLocaleString('ru-RU',{maximumFractionDigits:1})+'%';
  $('#body').innerHTML=`<section class="card insights">
    <div class="row"><h2>Что выберет следующий покупатель</h2><button data-act="reset_weights">${icon('auto')} Сбросить спрос</button></div>
    <p>Вероятность заказа равна весу товара, делённому на сумму весов. В начале у каждого вес 1. При равном спросе доля каждого товара составила бы ${percent(100/s.products.length)}.</p>
    <div class="legend"><span class="positive">+0,04 за продажу</span><span class="danger">−0,10 за отказ</span><span>Пределы веса · 0,50–2,00</span></div>
    ${s.products.map(p=>`<div class="forecast">
      <strong>${product(p.sku)} ${p.name}</strong>
      <div class="bar" style="--value:${p.weight/sum*100}%;--base:${100/s.products.length}%"><i></i></div>
      <b>${percent(p.weight/sum*100)}</b>
      <div class="muted">Продаж · ${p.served} &nbsp; Отказов · ${p.missed} &nbsp; Вес · ${p.weight.toFixed(2).replace('.',',')}</div>
    </div>`).join('')}
    <p class="muted">Штрих на полосе отмечает равный спрос. Счётчики учитывают покупателей с последнего сброса. Каждый заказ меняет вес один раз, независимо от числа единиц. На границах учитывается порядок событий.</p>
  </section>`;
}
function modal(title,content,action='',label='Подтвердить') {
  $('#panel').innerHTML=`<div class="row"><h2 id="dialog-title">${title}</h2><button class="plain" aria-label="Закрыть" data-act="close">${icon('close')}</button></div>
    <form id="action-form" data-type="${action}">${content}
      <div role="alert" class="danger" id="form-error"></div>
      ${action?`<button class="wide ${action==='reset'?'red':'gold'}">${label}</button>`:''}
    </form>`;
  if(!dialog.open) dialog.showModal();
}
function quantity(k,title,n,max,min=1) {
  return `<label class="field">${title}<input type="number" min="${min}" max="${max}" required name="${k}" value="${n}"></label>`;
}
function buy(sku){
  const p=item(sku),s=store();
  modal('Заказать товар',`<h3>${product(p.sku)} ${p.name} · ${rub(p.cost)} за шт.</h3>
    <input type="hidden" name="sku" value="${sku}">
    ${quantity('qty','Количество, шт.',Math.max(1,Math.min(5,Math.floor(s.cash/p.cost))),999)}
    <p id="estimate"></p>`,'buy','Принять поставку');
  const qty=dialog.querySelector('[name=qty]');
  qty.oninput=()=>{
    const n=qty.valueAsNumber,cost=n*p.cost,allowed=qty.validity.valid&&cost<=s.cash;
    $('#estimate').textContent=!qty.validity.valid?'Укажите от 1 до 999 шт.':allowed?
      `Стоимость ${rub(cost)}. В кассе останется ${rub(s.cash-cost)}, на складе будет ${p.stock+n} шт. до автозаказа.`:
      `Не хватает ${rub(cost-s.cash)}. Уменьшите заказ.`;
    dialog.querySelector('.wide').disabled=!allowed;
  };
  qty.oninput();
}
function openPanel(action,sku) {
  const s=store(),u=state.upgrade,r=s.rule;
  if(action==='buy') return buy(sku);
  if(action==='rule') return modal('Автозаказ',`
    <p>Если остаток не превышает порог, поставщик пополнит запас до цели. Проверка идёт при сохранении правила, поставке, расширении и после каждого покупателя.</p>
    <label class="switch"><input type="checkbox" name="enabled" ${r.enabled?'checked':''}>Включить для точки «${s.name}»</label>
    <div class="pair">${quantity('threshold','Порог, шт.',r.threshold,99,0)}${quantity('target','Пополнить до, шт.',r.target,100)}</div>
    <p>Если денег недостаточно, вся партия пропускается. Следующая проверка повторит попытку.</p>
    <p><b>Уже выполнено · ${s.autoCount} на ${rub(s.autoSpent)}</b></p>
    <a href="#ledger" data-act="auto-log">Посмотреть автозаказы</a>`,'rule','Сохранить правило');
  if(action==='time') return modal('Пропустить время',`
    <p>В каждой точке игра обслужит по ${[0,14,24,32][state.stage]} покупателей за день, начиная с текущего. Если товар закончится, покупатель уйдёт без покупки.</p>
    ${state.stores.some(v=>!v.rule.enabled)?'<p class="warn">Автозаказ выключен хотя бы в одной точке. Проверьте запасы перед длинной сменой.</p>':''}
    <div class="durations">${['1 день','7 дней','30 дней'].map(d=>`<button class="gold" type="button" data-act="simulate" data-days="${parseInt(d)}">${d}</button>`).join('')}</div>`);
  if(action==='withdraw')return modal('Личный кошелёк',`
    <p>С этой точки уже выведено ${rub(s.withdrawn)}. Можно забрать часть выручки сверх всех расходов и предыдущих выводов.</p>
    <h3>Доступно · ${rub(s.available)}</h3>
    ${s.available?quantity('amount','Сумма, ₽',Math.min(100,s.available),s.available):'<p>Сначала окупите затраты на товары и расширение.</p>'}`,s.available?'withdraw':'','Забрать из кассы');
  if(action==='upgrade'&&u) return modal(state.stage===1?'Открыть магазин':'Открыть сеть',`
    <p>${state.stage===1?'В магазине можно торговать соком. Поток вырастет с 14 до 24 покупателей за игровой день.':'Откроется вторая точка «У парка» со своей кассой и запасами. Из цены расширения 3 500 ₽ пойдут в стартовую кассу филиала. Обе точки смогут торговать кофе и принимать по 32 покупателя в день.'}</p>
    <p>Продаж · ${u.current} из ${u.sales}<br>В кассе · ${rub(s.cash)} из ${rub(u.cost)}</p>
    ${u.ready?'':'<p class="warn">Обслуживайте покупателей или включите автозаказ и пропустите несколько дней.</p>'}`,u.ready?'upgrade':'','Открыть за '+rub(u.cost));
  if(action==='reset_weights') return modal('Сбросить спрос?',`<p>У всех товаров точки «${s.name}» вес снова будет равен 1. Обнулятся счётчики спроса. Текущий покупатель, деньги, товары и журнал сохранятся.</p>`,'reset_weights','Сбросить спрос');
  if(action==='settings')return modal('Как играть',`
    <p>Обслуживайте покупателей, закупайте товары и откройте вторую точку. Ларёк начинает с 5 000 ₽, из них 1 643 ₽ уже ушли на первую поставку.</p>
    <p>Включите автозаказ в разделе товаров и пропустите неделю, чтобы быстро накопить продажи. В журнале можно сверить каждое изменение кассы и запасов. В разделе «Спрос» видно, как покупки меняют будущую очередь.</p>
    <p>После каждого действия игра сохраняется на этом компьютере в SQLite.</p>
    <button type="button" data-act="reset">Начать заново</button>`);
  if(action==='reset')return modal('Начать новую игру?','<p>Текущие магазины, кассы, кошелёк и все записи будут удалены. Восстановить эту партию не получится.</p>','reset','Удалить партию и начать заново');
}
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-act]');
  if(!b) return;
  e.preventDefault();
  if (busy) return;
  const a=b.dataset.act;
  if(a==='retry')return load();
  if(!state)return;
  if(a==='close')return dialog.close();
  if(a==='sell')return act(a);
  if(a==='simulate')return act(a,{days:+b.dataset.days});
  if(a==='auto-log') {
    dialog.close();
    filters={...newFilters(),kind:'auto'};
    location.hash='ledger';
    return;
  }
  if(a==='next'||a==='prev') {
    filters.page+=a==='next'?1:-1;
    return fetchRows();
  }
  if(a==='clear') {filters=newFilters();return ledger();}
  openPanel(a,b.dataset.sku);
});
document.addEventListener('submit',e=>{
  e.preventDefault();
  const form=e.target,data=Object.fromEntries(new FormData(form));
  if(form.id==='filters'){
    filters={...data,page:1};
    return fetchRows();
  }
  if(form.id!=='action-form'||!form.dataset.type)return;
  for(const k of ['amount','qty','target','threshold'])if(k in data)data[k]=Number(data[k]);
  if(form.dataset.type==='rule')data.enabled=Boolean(data.enabled);
  act(form.dataset.type,data);
});
main.addEventListener('input',e=>{
  if(e.target.id==='sq'){stockFilter.q=e.target.value;stock();}
});
main.addEventListener('change',e=>{
  if(e.target.id==='stock-mode'){stockFilter.mode=e.target.value;stock();}
  if(e.target.id==='store'){storeId=+e.target.value; filters.page=1; render();}
});
window.addEventListener('hashchange',()=>{dialog.close();render();window.scrollTo(0,0);});
load();
