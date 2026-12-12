import { App as CapApp } from '@capacitor/app';
import {
  DAYS, DAYFULL, SLOTS, TYPES, todayISO, mondayOf, addDays, dow, fmtDM, fmtDMY, fmtLong,
  weekNo, weekMonday, weekSchedule, classesOn, classLabel, classFor, mkKey, parseKey,
  markText, markHours, isEx, aggregate, sumWeeks, absencesOf, totalsTSV, newVersion, clone, hashPin, demoData
} from './logic.js';
import { LocalStore, CloudStore, uid, parseConfig, makeInvite, parseInvite, newCode } from './store.js';

let store;
const ui = { twL: null, twT: 0, tab: 'journal', mon: mondayOf(todayISO()), date: todayISO(), stack: [], sch: { v: 0, w: 0, d: 0 }, dirty: false };

const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const S = () => store.state;
const canEdit = () => { const p = S().meta.pin; return !p || localStorage.getItem('att.unlock') === p; };
const who = () => localStorage.getItem('att.who') || 'Староста';

const I = {
  book: '<svg viewBox="0 0 24 24"><path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2V5z"/><path d="M8 7h7M8 11h5"/></svg>',
  chart: '<svg viewBox="0 0 24 24"><path d="M5 20V11M12 20V4M19 20v-6"/></svg>',
  more: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
  chev: '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  lock: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>'
};

function toast(m) {
  const t = $('#toast');
  t.textContent = m; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2400);
}
function copy(text) {
  const fallback = () => {
    const a = document.createElement('textarea'); a.value = text; document.body.appendChild(a); a.select();
    try { document.execCommand('copy'); } catch (e) {} a.remove();
  };
  if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).catch(fallback);
  fallback(); return Promise.resolve();
}
const maxWeek = per => { let m = 24; Object.values(per).forEach(o => Object.keys(o).forEach(w => { m = Math.max(m, +w); })); return m; };
const exun = (e, u) => (e || u ? `<b class="ex">${e}</b>/<b class="un">${u}</b>` : '');

// ========================= Экраны =========================
function journalHTML() {
  const { meta, days } = S(), mon = ui.mon, wn = weekNo(mon, meta.semStart), today = todayISO();
  const ws = weekSchedule(meta, mon), ids = new Set(meta.students.map(s => s.id));
  const isCur = mon === mondayOf(today);
  let h = `<div class="hero"><div class="hrow">
    <button class="ib" data-act="wk" data-d="-1">${I.back}</button>
    <div class="ttl"><div class="big">Неделя ${wn > 0 ? wn : '—'}</div>
    <div class="sub">${fmtDM(mon)} – ${fmtDM(addDays(mon, 5))}${ws ? ` · расписание: нед. ${ws.parity + 1}` : ''}</div></div>
    <button class="ib r" data-act="wk" data-d="1">${I.back}</button></div>`;
  h += '<div class="days">' + DAYS.map((n, i) => {
    const d = addDays(mon, i), rec = days[d];
    const has = rec && Object.keys(rec.marks || {}).length;
    return `<button class="day ${d === ui.date ? 'sel' : ''} ${d === today ? 'tod' : ''}" data-act="day" data-date="${d}"><span>${n}</span><b>${+d.slice(8)}</b>${has ? '<i></i>' : ''}</button>`;
  }).join('') + '</div>';
  if (!isCur) h += '<button class="pill" data-act="today">К текущей неделе</button>';
  h += '</div><div class="content">';

  if (!meta.students.length || !meta.schedules.length) {
    h += `<div class="card setup"><b>Быстрый старт</b>
      <button data-act="page" data-p="students"><span>1 · Добавить студентов</span><em>${meta.students.length || ''}</em>${I.chev}</button>
      <button data-act="page" data-p="schedule"><span>2 · Заполнить расписание</span><em>${meta.schedules.length ? '✓' : ''}</em>${I.chev}</button>
      <button data-act="page" data-p="cloud"><span>3 · Общий доступ (по желанию)</span>${I.chev}</button></div>`;
  }
  h += `<div class="dayttl">${DAYFULL[dow(ui.date)]}, ${fmtLong(ui.date)}</div>`;
  const cls = classesOn(meta, ui.date);
  if (!cls.length) h += `<div class="empty">${meta.schedules.length ? 'В этот день пар нет' : 'Расписание не задано'}</div>`;
  cls.forEach(c => {
    const L = classLabel(c), rec = days[ui.date] || {};
    const cnt = Object.keys(rec.marks || {}).filter(k => { const p = parseKey(k); return p && p.slot === c.slot && ids.has(p.sid); }).length;
    const done = (rec.done || {})['s' + c.slot], note = (rec.notes || {})['s' + c.slot];
    h += `<button class="cls t-${esc(L.type.split('/')[0])}" data-act="open" data-date="${ui.date}" data-slot="${c.slot}">
      <div class="no">${c.slot + 1}</div>
      <div class="mid"><div class="nm">${esc(L.subj)}</div>
      <div class="meta"><span class="tp">${esc(L.type)}</span><span>${esc(L.hours)} ч</span>${L.only ? `<span class="g">только подгр. ${L.only}</span>` : ''}${L.split ? '<span class="g">по подгруппам</span>' : ''}${note ? '<span class="nt">заметка</span>' : ''}</div></div>
      <div class="st">${done ? '<span class="ok">✓</span>' : ''}${cnt ? `<span class="abs">${cnt}</span>` : ''}</div></button>`;
  });
  if (meta.students.length) h += `<button class="link" data-act="page" data-p="weeksum">Итоги недели ${wn > 0 ? wn : ''}${I.chev}</button>`;
  return h + '</div>';
}

function totalsHTML() {
  const { meta, days } = S(), per = aggregate(meta, days), cur = weekNo(mondayOf(todayISO()), meta.semStart), mw = maxWeek(per);
  let h = `<div class="hero slim"><div class="big">Итоги</div><div class="sub">пропущено часов: <b class="ex">уважительные</b> / <b class="un">неуважительные</b></div></div><div class="content">`;
  if (!meta.students.length) return h + '<div class="empty">Сначала добавьте студентов</div></div>';
  h += '<div class="tw"><table class="tot"><thead><tr><th class="s">Студент</th>';
  for (let w = 1; w <= mw; w++) h += `<th class="${w === cur ? 'cur' : ''}">${w}<small>${fmtDM(weekMonday(w, meta.semStart))}</small></th>`;
  h += '<th class="tt">Всего</th></tr></thead><tbody>';
  meta.students.forEach((s, i) => {
    h += `<tr data-act="stu" data-sid="${s.id}"><td class="s"><span class="n">${i + 1}</span>${esc(s.name)}</td>`;
    for (let w = 1; w <= mw; w++) { const x = (per[s.id] || {})[w]; h += `<td class="${w === cur ? 'cur' : ''}">${x ? exun(x.e, x.u) : ''}</td>`; }
    const t = sumWeeks(per[s.id]);
    h += `<td class="tt">${exun(t.e, t.u) || '—'}</td></tr>`;
  });
  return h + '</tbody></table></div><div class="hint">Нажмите на студента — увидите, когда и что он пропустил.</div></div>';
}

function moreHTML() {
  const { meta } = S(), cloud = store.kind === 'cloud';
  const item = (p, t, sub) => `<button class="it" data-act="page" data-p="${p}"><div><b>${t}</b><small>${sub || ''}</small></div>${I.chev}</button>`;
  return `<div class="hero slim"><div class="big">Ещё</div><div class="sub">${cloud ? '☁ облачный журнал' : '📱 локальный журнал (только на этом телефоне)'}</div></div><div class="content">
    ${!canEdit() ? `<div class="lock">${I.lock}<span>Режим просмотра. Отмечать можно после разблокировки в «Защите».</span></div>` : ''}
    <div class="card">
      ${item('students', 'Студенты', `${meta.students.length} чел.`)}
      ${item('schedule', 'Расписание', meta.schedules.length ? `версий: ${meta.schedules.length}` : 'не задано')}
      ${item('history', 'История изменений', 'кто и что отметил, отмена')}
    </div>
    <div class="card">
      ${item('cloud', 'Общий доступ (облако)', cloud ? 'подключено' : 'не подключено')}
      ${item('pin', 'Защита от случайных правок', meta.pin ? (canEdit() ? 'включена, разблокировано' : 'включена, режим просмотра') : 'выключена')}
      ${item('data', 'Данные и копия', 'копировать таблицу, резервная копия')}
    </div>
    <div class="card form">
      <label>Начало семестра (понедельник 1-й недели)<input type="date" data-bind="sem" value="${meta.semStart}"></label>
      <label>Ваше имя (в истории изменений)<input type="text" data-bind="who" value="${esc(who())}" maxlength="30"></label>
    </div></div>`;
}

const screenHTML = () => (ui.tab === 'totals' ? totalsHTML() : ui.tab === 'more' ? moreHTML() : journalHTML());
const navHTML = () => [['journal', 'Журнал', I.book], ['totals', 'Итоги', I.chart], ['more', 'Ещё', I.more]]
  .map(([t, n, ic]) => `<button class="${ui.tab === t ? 'on' : ''}" data-act="tab" data-t="${t}">${ic}<span>${n}</span></button>`).join('');

// ========================= Страницы (поверх экрана) =========================
const bar = (title, sub = '', right = '') => `<header class="bar"><button class="ib" data-act="back">${I.back}</button><div class="bt"><h2>${esc(title)}</h2>${sub ? `<small>${esc(sub)}</small>` : ''}</div><div class="rt">${right}</div></header>`;

function classPage(o) {
  const { meta, days } = S(), c = classesOn(meta, o.date).find(x => x.slot === o.slot);
  if (!c) return bar('Пара') + '<div class="body"><div class="empty">Этой пары нет в расписании.</div></div>';
  const L = classLabel(c), rec = days[o.date] || {}, marks = rec.marks || {};
  const note = (rec.notes || {})['s' + o.slot] || '', done = (rec.done || {})['s' + o.slot], ed = canEdit();
  let ex = 0, un = 0;
  meta.students.forEach(s => { const m = marks[mkKey(o.slot, s.id)]; if (m) { if (isEx(m)) ex += markHours(m); else un += markHours(m); } });
  const split = L.split || L.only;
  const filt = split ? `<div class="seg wide">${['all', '1', '2'].map(v => `<button class="${o.fl === v ? 'on' : ''}" data-act="flt" data-v="${v}">${v === 'all' ? 'Все' : 'Подгр. ' + v}</button>`).join('')}</div>` : '';
  let rows = '';
  meta.students.forEach((s, i) => {
    const g = s.g || 1;
    if (o.fl !== 'all' && g !== +o.fl) return;
    const cf = classFor(c, g), code = marks[mkKey(o.slot, s.id)] || '';
    const btns = ['1', '2', 'e1', 'e2'].map(k => {
      const dis = !cf || (cf.h === 1 && k.slice(-1) === '2');
      return `<button class="mk ${code === k ? 'on' : ''} ${k[0] === 'e' ? 'ex' : 'un'}" ${dis ? 'disabled' : `data-act="mark" data-sid="${s.id}" data-code="${k}"`}>${markText(k)}</button>`;
    }).join('');
    rows += `<div class="row ${cf ? '' : 'off'}"><div class="nm"><span class="n">${i + 1}</span><span class="t">${esc(s.name)}</span>${split ? `<i class="g">${g}</i>` : ''}</div>
      ${cf ? `<div class="btns">${btns}</div>` : '<div class="nocl">нет пары</div>'}</div>`;
  });
  if (!meta.students.length) rows = '<div class="empty">Добавьте студентов в «Ещё → Студенты»</div>';
  return bar(L.subj, `${DAYFULL[dow(o.date)]}, ${fmtLong(o.date)} · ${o.slot + 1}-я пара · ${L.type} · ${L.hours} ч`) +
    `<div class="body">${!ed ? `<div class="lock">${I.lock}<span>Режим просмотра — отмечать нельзя</span></div>` : ''}
    <textarea class="note" rows="2" data-bind="note" data-date="${o.date}" data-slot="${o.slot}" placeholder="Заметка к паре — запишите что-то важное…" ${ed ? '' : 'readonly'}>${esc(note)}</textarea>
    ${filt}<div class="legend"><span><b class="un">1 2</b> неуважительная</span><span><b class="ex">① ②</b> уважительная</span><span>пусто — был</span></div>
    <div class="rows">${rows}</div><div class="pad"></div></div>
    <footer class="foot"><div class="sum">Пропущено: <b class="ex">${ex}</b> / <b class="un">${un}</b> ч</div>
    <button class="main ${done ? 'done' : ''}" data-act="done">${done ? '✓ Проверено' : 'Отметить «проверено»'}</button></footer>`;
}

function stuPage(o) {
  const { meta, days } = S(), s = meta.students.find(x => x.id === o.sid);
  if (!s) return bar('Студент') + '<div class="body"><div class="empty">Не найден</div></div>';
  const per = aggregate(meta, days), t = sumWeeks(per[s.id]), list = absencesOf(meta, days, s.id);
  let body = `<div class="card big3"><div><small>Уважительные</small><b class="ex">${t.e}</b></div><div><small>Неуважительные</small><b class="un">${t.u}</b></div><div><small>Всего часов</small><b>${t.e + t.u}</b></div></div>`;
  if (!list.length) body += '<div class="empty">Пропусков нет</div>';
  let lastW = null;
  list.forEach(a => {
    const w = weekNo(mondayOf(a.date), meta.semStart);
    if (w !== lastW) { body += `<div class="dayttl">Неделя ${w}</div>`; lastW = w; }
    body += `<div class="abrow"><div><b>${DAYS[dow(a.date)]} ${fmtDM(a.date)}</b> · ${a.slot + 1}-я пара<small>${a.label ? esc(a.label.subj) + ' · ' + esc(a.label.type) : 'пара удалена из расписания'}</small></div><span class="chip ${isEx(a.code) ? 'ex' : 'un'}">${markText(a.code)}</span></div>`;
  });
  return bar(s.name, (s.g || 1) + '-я подгруппа') + `<div class="body">${body}</div>`;
}

function weeksumPage() {
  const { meta, days } = S(), per = aggregate(meta, days), wn = weekNo(ui.mon, meta.semStart);
  let tot = { e: 0, u: 0 }, rows = '';
  meta.students.forEach((s, i) => {
    const x = (per[s.id] || {})[wn] || { e: 0, u: 0 };
    tot.e += x.e; tot.u += x.u;
    rows += `<div class="row"><div class="nm"><span class="n">${i + 1}</span><span class="t">${esc(s.name)}</span></div><div class="sm">${x.e || x.u ? exun(x.e, x.u) : '<span class="mut">—</span>'}</div></div>`;
  });
  return bar(`Итоги недели ${wn}`, `${fmtDM(ui.mon)} – ${fmtDM(addDays(ui.mon, 5))} · уваж / неуваж`) + `<div class="body"><div class="rows">${rows}</div>
    <div class="card big3 one"><div><small>Всего за неделю у группы</small><b>${exun(tot.e, tot.u) || '—'}</b></div></div></div>`;
}

function studentsPage() {
  const { meta } = S();
  const rows = meta.students.map((s, i) => `<div class="strow"><span class="n">${i + 1}</span>
    <input type="text" data-bind="stname" data-id="${s.id}" value="${esc(s.name)}">
    <button class="gbtn g${s.g || 1}" data-act="st-g" data-id="${s.id}" title="Подгруппа">${s.g || 1}</button>
    <button class="del" data-act="st-del" data-id="${s.id}">✕</button></div>`).join('');
  return bar('Студенты', `${meta.students.length} чел. · кружок = подгруппа`) + `<div class="body">
    <div class="card form"><label>Добавить студента<span class="inl"><input id="stnew" type="text" placeholder="Фамилия"><button class="main sm" data-act="st-add">${I.plus}</button></span></label></div>
    <div class="strows">${rows || '<div class="empty">Список пуст</div>'}</div>
    <div class="card form"><label>Вставить списком (по одной фамилии в строке)<textarea id="stbulk" rows="4" placeholder="Иванов&#10;Петрова&#10;Сидоров"></textarea></label>
    <div class="two"><button class="main sm" data-act="st-bulk">Добавить список</button><button class="ghost" data-act="st-sort">Сортировать А–Я</button></div></div><div class="pad"></div></div>`;
}

function slotText(sl) {
  const f = x => `${esc(x.s)} · ${x.t} · ${x.h} ч`;
  if (!sl.a && (sl.b === 'same' || !sl.b)) return '<span class="mut">пусто</span>';
  let t = sl.a ? f(sl.a) : '<span class="mut">подгр. 1: нет пары</span>';
  if (sl.b && sl.b !== 'same') t += `<br><small>подгр. 2: ${f(sl.b)}</small>`;
  else if (!sl.b && sl.a) t += '<br><small>подгр. 2: нет пары</small>';
  return t;
}
function schedulePage() {
  const { meta } = S(), vs = meta.schedules, sc = ui.sch;
  if (sc.v >= vs.length) sc.v = Math.max(0, vs.length - 1);
  let body = '';
  if (!vs.length) {
    body = `<div class="empty">Расписание ещё не создано.<br>Оно повторяется: неделя 1, неделя 2, неделя 1…</div>
      <button class="main wide" data-act="sch-new">Создать расписание</button>`;
  } else {
    const ver = vs[sc.v];
    body = `<div class="chips">${vs.map((v, i) => `<button class="${i === sc.v ? 'on' : ''}" data-act="sch-v" data-i="${i}">с ${fmtDM(v.from)}</button>`).join('')}<button data-act="sch-new">${I.plus}</button></div>
      <div class="card form"><label>Действует с (понедельник его 1-й недели)<input type="date" data-bind="verfrom" value="${ver.from}"></label>
      <small class="mut">Недели до этой даты остаются по предыдущей версии. Чтобы сменить расписание — нажмите «+» и укажите дату.</small></div>
      <div class="seg wide">${[0, 1].map(w => `<button class="${sc.w === w ? 'on' : ''}" data-act="sch-w" data-w="${w}">Неделя ${w + 1}</button>`).join('')}</div>
      <div class="days small">${DAYS.map((n, i) => `<button class="day ${sc.d === i ? 'sel' : ''}" data-act="sch-d" data-d="${i}"><span>${n}</span></button>`).join('')}</div>`;
    const slots = ver.weeks[sc.w][sc.d];
    for (let i = 0; i < SLOTS; i++) body += `<button class="slot" data-act="sch-slot" data-s="${i}"><div class="no">${i + 1}</div><div class="tx">${slotText(slots[i])}</div>${I.chev}</button>`;
    body += `<div class="two"><button class="ghost" data-act="sch-copy">Скопировать неделю ${sc.w + 1} → ${2 - sc.w}</button><button class="ghost red" data-act="ver-del">Удалить версию</button></div>`;
  }
  return bar('Расписание', 'недели 1 и 2 повторяются по кругу') + `<div class="body">${body}<div class="pad"></div></div>`;
}

function slotPage(o) {
  const dr = o.dr, tp = (key, v) => TYPES.map(t => `<button class="${dr[key].t === t ? 'on' : ''}" data-act="dr-set" data-k="${key}.t" data-v="${t}">${t}</button>`).join('');
  const hr = key => [1, 2].map(h => `<button class="${dr[key].h === h ? 'on' : ''}" data-act="dr-set" data-k="${key}.h" data-v="${h}">${h} ч</button>`).join('');
  const subjects = [...new Set(S().meta.schedules.flatMap(v => [0, 1].flatMap(w => Object.values(v.weeks[w]).flatMap(d => d.flatMap(sl => [sl.a && sl.a.s, sl.b && sl.b !== 'same' && sl.b.s]))))).values()].filter(Boolean);
  const grp = (key, title, hint) => `<div class="card form"><div class="lab">${title}</div>
    <input type="text" list="subj" data-bind="dr-${key}-s" value="${esc(dr[key].s)}" placeholder="Предмет${hint}">
    <div class="seg">${tp(key)}</div><div class="seg">${hr(key)}</div></div>`;
  return bar(`${DAYFULL[o.d]}, ${o.s + 1}-я пара`, `неделя ${o.w + 1}`) + `<div class="body">
    <datalist id="subj">${subjects.map(s => `<option value="${esc(s)}">`).join('')}</datalist>
    ${grp('a', 'Подгруппа 1 (или вся группа)', ' (пусто — пары нет)')}
    <div class="card form"><div class="lab">Подгруппа 2</div>
    <div class="seg">${[['same', 'Так же'], ['other', 'Другая пара'], ['none', 'Нет пары']].map(([k, n]) => `<button class="${dr.bmode === k ? 'on' : ''}" data-act="dr-set" data-k="bmode" data-v="${k}">${n}</button>`).join('')}</div></div>
    ${dr.bmode === 'other' ? grp('b', 'Пара подгруппы 2', '') : ''}
    <div class="two"><button class="main" data-act="slot-save">Сохранить</button><button class="ghost red" data-act="slot-clear">Очистить пару</button></div><div class="pad"></div></div>`;
}

function newverPage(o) {
  const has = S().meta.schedules.length > 0;
  return bar('Новое расписание') + `<div class="body"><div class="card form">
    <label>Начинается с понедельника<input type="date" data-bind="newfrom" value="${o.from}"></label>
    <small class="mut">Эта неделя будет «неделей 1» нового расписания, дальше оно чередуется. Даты автоматически сдвигаются на понедельник.</small>
    ${has ? `<label class="chk"><input type="checkbox" id="newcopy" checked> Взять за основу текущее расписание</label>` : ''}</div>
    <button class="main wide" data-act="ver-create">Создать</button></div>`;
}

function historyPage() {
  const { meta, log } = S(), ed = canEdit();
  const rows = log.map(e => {
    const nm = (e.desc && e.desc.name) || (meta.students.find(s => s.id === e.sid) || {}).name || '?';
    const t = new Date(e.t), tm = `${String(t.getDate()).padStart(2, '0')}.${String(t.getMonth() + 1).padStart(2, '0')} ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
    return `<div class="hrow2"><div><b>${esc(nm)}</b> · ${DAYS[dow(e.date)] || ''} ${fmtDM(e.date)}, ${e.slot + 1}-я пара${e.desc && e.desc.subj ? ' · ' + esc(e.desc.subj) : ''}
      <div class="chg">${markText(e.from) || 'пусто'} → <b>${markText(e.to) || 'пусто'}</b>${e.desc && e.desc.rev ? ' <i>(отмена)</i>' : ''}</div>
      <small>${tm} · ${esc(e.who || '')}</small></div>${ed ? `<button class="ghost sm" data-act="hist-rev" data-id="${e.id}">Вернуть</button>` : ''}</div>`;
  }).join('');
  return bar('История изменений', 'последние 200 действий') + `<div class="body">${rows || '<div class="empty">Пока пусто</div>'}</div>`;
}

function cloudPage() {
  const cloud = store.kind === 'cloud', st = S();
  let body;
  if (cloud) {
    const inv = makeInvite(store.cfg, store.code);
    body = `<div class="card ok"><b>☁ Облачный журнал подключён</b><small>${st.offline ? 'Сейчас нет связи — отметки сохранятся и отправятся позже.' : 'Синхронизация работает.'}</small></div>
      <div class="card form"><div class="lab">Код приглашения — отправьте тем, кто должен видеть журнал</div>
      <textarea id="invtxt" rows="4" readonly>${inv}</textarea>
      <button class="main wide" data-act="cloud-copy">Скопировать код</button>
      <small class="mut">У кого есть код — тот видит и может править журнал (если не включена «Защита»). Не публикуйте его открыто.</small></div>
      <button class="ghost red wide" data-act="cloud-off">Отключить облако (вернуться на локальный)</button>`;
  } else {
    body = `<div class="card"><b>Зачем это нужно</b><small>Без облака журнал живёт только в этом телефоне. С облаком все, у кого есть код, видят одни и те же отметки в реальном времени. Бесплатно (Firebase, тариф Spark).</small></div>
      <div class="card form"><div class="lab">Присоединиться по коду</div>
      <textarea id="invin" rows="3" placeholder="Вставьте код приглашения…"></textarea>
      <button class="main wide" data-act="cloud-join">Присоединиться</button></div>
      <div class="card form"><div class="lab">Создать облачный журнал (делает один человек)</div>
      <small class="mut">Нужен бесплатный проект Firebase — шаги в README. Вставьте сюда блок firebaseConfig из консоли Firebase. Данные с этого телефона перенесутся в облако.</small>
      <textarea id="cfgtxt" rows="6" placeholder="const firebaseConfig = {&#10;  apiKey: &quot;…&quot;,&#10;  projectId: &quot;…&quot;, …"></textarea>
      <button class="main wide" data-act="cloud-create">Создать и перенести данные</button></div>`;
  }
  return bar('Общий доступ') + `<div class="body">${body}<div class="pad"></div></div>`;
}

function pinPage() {
  const p = S().meta.pin, ed = canEdit();
  let body;
  if (!p) body = `<div class="card"><b>Защита выключена</b><small>Включите PIN, чтобы все телефоны открывались в режиме просмотра. Отмечать можно только после ввода PIN. Это защита от случайных нажатий, а не от взлома.</small></div>
    <div class="card form"><label>Придумайте PIN (4 цифры)<input id="pin1" type="password" inputmode="numeric" maxlength="4" placeholder="••••"></label>
    <button class="main wide" data-act="pin-on">Включить защиту</button></div>`;
  else if (!ed) body = `<div class="card"><b>🔒 Режим просмотра</b><small>Введите PIN, чтобы отмечать.</small></div>
    <div class="card form"><label>PIN<input id="pin1" type="password" inputmode="numeric" maxlength="4" placeholder="••••"></label>
    <button class="main wide" data-act="pin-unlock">Разблокировать</button></div>`;
  else body = `<div class="card ok"><b>🔓 Разблокировано на этом телефоне</b></div>
    <button class="ghost wide" data-act="pin-lock">Заблокировать сейчас</button>
    <button class="ghost red wide" data-act="pin-off">Отключить защиту для всех</button>`;
  return bar('Защита от случайных правок') + `<div class="body">${body}</div>`;
}

function dataPage() {
  return bar('Данные и копия') + `<div class="body">
    <div class="card form"><div class="lab">Итоговая таблица</div><small class="mut">Скопирует таблицу «студенты × недели». Вставьте в Excel или Google Таблицы.</small>
    <button class="main wide" data-act="data-tsv">Скопировать таблицу итогов</button></div>
    <div class="card form"><div class="lab">Резервная копия</div><small class="mut">Скопируйте текст и сохраните в заметках или отправьте себе. Им можно восстановить журнал.</small>
    <button class="main wide" data-act="data-backup">Скопировать резервную копию</button>
    <textarea id="restore" rows="4" placeholder="Вставьте сюда копию, чтобы восстановить…"></textarea>
    <button class="ghost red wide" data-act="data-restore">Восстановить из копии (заменит данные)</button></div>
    ${S().meta.students.length ? '' : '<div class="card form"><div class="lab">Попробовать</div><button class="ghost wide" data-act="data-demo">Заполнить примером</button></div>'}
    <div class="pad"></div></div>`;
}

function pageHTML(t) {
  if (t.t === 'class') return classPage(t);
  if (t.t === 'stu') return stuPage(t);
  if (t.t === 'slot') return slotPage(t);
  if (t.t === 'newver') return newverPage(t);
  return ({ students: studentsPage, schedule: schedulePage, history: historyPage, cloud: cloudPage, pin: pinPage, data: dataPage, weeksum: weeksumPage }[t.p] || (() => bar('') ))();
}

// ========================= Отрисовка =========================
const keyOf = t => (t ? JSON.stringify([t.t, t.p, t.date, t.slot, t.sid, t.s]) : '');
function render() {
  const a = document.activeElement;
  if (a && a !== document.body && a.matches && a.matches('input,textarea,select')) { ui.dirty = true; return; }
  ui.dirty = false;
  const sy = window.scrollY, tw0 = document.querySelector('.tw');
  if (tw0) { ui.twL = tw0.scrollLeft; ui.twT = tw0.scrollTop; }
  $('#screen').innerHTML = screenHTML();
  $('#nav').innerHTML = navHTML();
  window.scrollTo(0, sy);
  const tw = document.querySelector('.tw');
  if (tw) {
    if (ui.twL === null) { const c = tw.querySelector('th.cur'); if (c) tw.scrollLeft = Math.max(0, c.offsetLeft - 150); ui.twL = tw.scrollLeft; }
    else { tw.scrollLeft = ui.twL; tw.scrollTop = ui.twT; }
  }
  const top = ui.stack[ui.stack.length - 1], ov = $('#ov'), ob = ov.querySelector('.body');
  const keep = ob && ov.dataset.key === keyOf(top) ? ob.scrollTop : 0;
  if (top) {
    ov.innerHTML = pageHTML(top); ov.className = ''; ov.dataset.key = keyOf(top);
    const b = ov.querySelector('.body'); if (b) b.scrollTop = keep;
    document.body.classList.add('noscroll');
  } else { ov.innerHTML = ''; ov.className = 'hide'; ov.dataset.key = ''; document.body.classList.remove('noscroll'); }
}

const push = x => ui.stack.push(x);
const pop = () => ui.stack.pop();
const sortV = vs => vs.sort((a, b) => (a.from < b.from ? -1 : 1));

async function switchStore(ns) {
  if (store) store.close();
  store = ns; ns.on(render);
  if (ns.start) await ns.start();
}

// ========================= Действия =========================
async function onAct(act, d) {
  const top = ui.stack[ui.stack.length - 1], meta = S().meta;
  const students = () => clone(meta.students);
  switch (act) {
    case 'tab': ui.tab = d.t; window.scrollTo(0, 0); break;
    case 'wk': ui.mon = addDays(ui.mon, 7 * +d.d); ui.date = addDays(ui.date, 7 * +d.d); break;
    case 'today': { const t = todayISO(); ui.mon = mondayOf(t); ui.date = dow(t) > 5 ? ui.mon : t; break; }
    case 'day': ui.date = d.date; break;
    case 'open': push({ t: 'class', date: d.date, slot: +d.slot, fl: 'all' }); break;
    case 'back': pop(); break;
    case 'page': push({ t: 'page', p: d.p }); break;
    case 'stu': push({ t: 'stu', sid: d.sid }); break;
    case 'flt': top.fl = d.v; break;
    case 'mark': {
      if (!canEdit()) return toast('Режим просмотра. Разблокируйте в «Ещё → Защита».');
      const key = mkKey(top.slot, d.sid), cur = ((S().days[top.date] || {}).marks || {})[key] || null;
      const st = meta.students.find(x => x.id === d.sid), c = classesOn(meta, top.date).find(x => x.slot === top.slot), L = classLabel(c);
      store.setMark(top.date, top.slot, d.sid, cur === d.code ? null : d.code, who(), { name: st.name, subj: L.subj, type: L.type });
      break;
    }
    case 'done': {
      if (!canEdit()) return toast('Режим просмотра. Разблокируйте в «Ещё → Защита».');
      const cur = (((S().days[top.date] || {}).done) || {})['s' + top.slot];
      store.setDone(top.date, top.slot, !cur); break;
    }
    // --- студенты ---
    case 'st-add': {
      const inp = $('#stnew'), name = inp.value.trim(); if (!name) return;
      const l = students(); l.push({ id: uid(), name, g: 1 }); inp.value = ''; await store.saveMeta({ students: l });
      render(); setTimeout(() => { const n = $('#stnew'); if (n) n.focus(); }, 30); return;
    }
    case 'st-bulk': {
      const names = $('#stbulk').value.split('\n').map(x => x.trim()).filter(Boolean); if (!names.length) return;
      const l = students(); names.forEach(n => l.push({ id: uid(), name: n, g: 1 })); $('#stbulk').value = '';
      await store.saveMeta({ students: l }); toast(`Добавлено: ${names.length}`); break;
    }
    case 'st-del': {
      const s = meta.students.find(x => x.id === d.id);
      if (confirm(`Удалить «${s.name}»? Его отметки перестанут учитываться.`)) await store.saveMeta({ students: students().filter(x => x.id !== d.id) });
      break;
    }
    case 'st-g': { const l = students(), s = l.find(x => x.id === d.id); s.g = (s.g || 1) === 1 ? 2 : 1; await store.saveMeta({ students: l }); break; }
    case 'st-sort': await store.saveMeta({ students: students().sort((a, b) => a.name.localeCompare(b.name, 'ru')) }); break;
    // --- расписание ---
    case 'sch-v': ui.sch.v = +d.i; break;
    case 'sch-w': ui.sch.w = +d.w; break;
    case 'sch-d': ui.sch.d = +d.d; break;
    case 'sch-new': push({ t: 'newver', from: mondayOf(todayISO()) }); break;
    case 'ver-create': {
      const from = mondayOf(top.from), vs = clone(meta.schedules);
      if (vs.some(v => v.from === from)) return toast('На эту дату расписание уже есть');
      const copyOn = $('#newcopy') && $('#newcopy').checked && meta.schedules[ui.sch.v];
      const nv = copyOn ? { from, weeks: clone(meta.schedules[ui.sch.v].weeks) } : newVersion(from);
      vs.push(nv); sortV(vs); ui.sch.v = vs.findIndex(v => v.from === from);
      await store.saveMeta({ schedules: vs }); pop(); break;
    }
    case 'ver-del': {
      if (!confirm('Удалить эту версию расписания?')) return;
      const vs = clone(meta.schedules); vs.splice(ui.sch.v, 1); ui.sch.v = 0; await store.saveMeta({ schedules: vs }); break;
    }
    case 'sch-copy': {
      const vs = clone(meta.schedules), v = vs[ui.sch.v];
      if (!confirm(`Заменить неделю ${2 - ui.sch.w} копией недели ${ui.sch.w + 1}?`)) return;
      v.weeks[1 - ui.sch.w] = clone(v.weeks[ui.sch.w]); await store.saveMeta({ schedules: vs }); toast('Скопировано'); break;
    }
    case 'sch-slot': {
      const sl = meta.schedules[ui.sch.v].weeks[ui.sch.w][ui.sch.d][+d.s], blank = { s: '', t: 'ЛК', h: 2 };
      push({ t: 'slot', v: ui.sch.v, w: ui.sch.w, d: ui.sch.d, s: +d.s, dr: {
        a: sl.a ? { ...sl.a } : { ...blank },
        bmode: sl.b === 'same' ? 'same' : sl.b ? 'other' : 'none',
        b: sl.b && sl.b !== 'same' ? { ...sl.b } : { ...blank }
      } });
      break;
    }
    case 'dr-set': {
      const [k, f] = d.k.split('.'); const v = f === 'h' ? +d.v : d.v;
      if (f) top.dr[k][f] = v; else top.dr[k] = v;
      break;
    }
    case 'slot-save': case 'slot-clear': {
      const dr = top.dr, vs = clone(meta.schedules), clean = x => (x.s.trim() ? { s: x.s.trim(), t: x.t, h: x.h } : null);
      let val;
      if (act === 'slot-clear') val = { a: null, b: 'same' };
      else val = { a: clean(dr.a), b: dr.bmode === 'same' ? 'same' : dr.bmode === 'none' ? null : clean(dr.b) };
      vs[top.v].weeks[top.w][top.d][top.s] = val;
      await store.saveMeta({ schedules: vs }); pop(); break;
    }
    // --- облако ---
    case 'cloud-create': {
      const cfg = parseConfig($('#cfgtxt').value);
      if (!cfg) return toast('Не удалось прочитать конфиг Firebase');
      const code = newCode(), data = store.exportAll();
      try {
        await switchStore(new CloudStore(cfg, code));
        localStorage.setItem('att.mode', 'cloud'); localStorage.setItem('att.cloud', JSON.stringify({ cfg, code }));
        store.importAll(data).catch(() => {}); toast('Облачный журнал создан');
      } catch (e) { toast('Ошибка подключения'); }
      break;
    }
    case 'cloud-join': {
      const inv = parseInvite($('#invin').value);
      if (!inv) return toast('Код не распознан');
      try {
        await switchStore(new CloudStore(inv.cfg, inv.code));
        localStorage.setItem('att.mode', 'cloud'); localStorage.setItem('att.cloud', JSON.stringify(inv)); toast('Подключено');
      } catch (e) { toast('Ошибка подключения'); }
      break;
    }
    case 'cloud-copy': copy(makeInvite(store.cfg, store.code)).then(() => toast('Код скопирован')); return;
    case 'cloud-off':
      if (!confirm('Вернуться на локальный журнал? Облачные данные останутся в облаке.')) return;
      localStorage.setItem('att.mode', 'local'); await switchStore(new LocalStore()); break;
    // --- PIN ---
    case 'pin-on': {
      const p = $('#pin1').value; if (!/^\d{4}$/.test(p)) return toast('PIN — ровно 4 цифры');
      const h = hashPin(p); localStorage.setItem('att.unlock', h); await store.saveMeta({ pin: h }); toast('Защита включена'); break;
    }
    case 'pin-unlock': {
      if (hashPin($('#pin1').value) !== meta.pin) return toast('Неверный PIN');
      localStorage.setItem('att.unlock', meta.pin); toast('Разблокировано'); break;
    }
    case 'pin-lock': localStorage.removeItem('att.unlock'); break;
    case 'pin-off': if (confirm('Отключить защиту для всех?')) { localStorage.removeItem('att.unlock'); await store.saveMeta({ pin: null }); } break;
    // --- история ---
    case 'hist-rev': {
      const e = S().log.find(x => x.id === d.id); if (!e) return;
      store.revert(e, who()); toast('Возвращено'); break;
    }
    // --- данные ---
    case 'data-tsv': copy(totalsTSV(meta, S().days, maxWeek(aggregate(meta, S().days)))).then(() => toast('Таблица скопирована')); return;
    case 'data-backup': copy(JSON.stringify(store.exportAll())).then(() => toast('Копия скопирована')); return;
    case 'data-restore': {
      let o; try { o = JSON.parse($('#restore').value); } catch (e) { return toast('Не похоже на копию'); }
      if (!o.meta || !o.days) return toast('Не похоже на копию');
      if (confirm('Заменить все данные копией?')) { await store.importAll(o); toast('Восстановлено'); }
      break;
    }
    case 'data-demo': {
      const dm = demoData(mondayOf(todayISO()));
      await store.saveMeta({ students: dm.students, schedules: dm.schedules }); toast('Пример добавлен'); break;
    }
  }
  render();
}

function onBind(el, ev) {
  const b = el.dataset.bind, top = ui.stack[ui.stack.length - 1];
  if (!b) return;
  if (ev === 'input') {
    if (top && top.dr && b === 'dr-a-s') top.dr.a.s = el.value;
    if (top && top.dr && b === 'dr-b-s') top.dr.b.s = el.value;
    if (top && b === 'newfrom' && el.value) top.from = el.value;
    return;
  }
  const meta = S().meta;
  if (b === 'note') { if (canEdit()) store.setNote(el.dataset.date, +el.dataset.slot, el.value.trim()); }
  else if (b === 'sem' && el.value) store.saveMeta({ semStart: el.value });
  else if (b === 'who') localStorage.setItem('att.who', el.value.trim() || 'Староста');
  else if (b === 'stname') { const l = clone(meta.students), s = l.find(x => x.id === el.dataset.id); if (s && el.value.trim()) { s.name = el.value.trim(); store.saveMeta({ students: l }); } }
  else if (b === 'verfrom' && el.value) {
    const from = mondayOf(el.value), vs = clone(meta.schedules);
    if (vs.some((v, i) => v.from === from && i !== ui.sch.v)) return toast('На эту дату расписание уже есть');
    vs[ui.sch.v].from = from; sortV(vs); ui.sch.v = vs.findIndex(v => v.from === from); store.saveMeta({ schedules: vs });
  }
}

// ========================= Запуск =========================
export async function boot() {
  $('#app').innerHTML = '<main id="screen"></main><nav id="nav"></nav><div id="ov" class="hide"></div><div id="toast"></div>';
  let s = null;
  if (localStorage.getItem('att.mode') === 'cloud') {
    try { const c = JSON.parse(localStorage.getItem('att.cloud')); s = new CloudStore(c.cfg, c.code); } catch (e) { s = null; }
  }
  if (s) { try { await switchStore(s); } catch (e) { s = null; } }
  if (!s) await switchStore(new LocalStore());
  if (dow(todayISO()) > 5) ui.date = ui.mon;

  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (el) onAct(el.dataset.act, el.dataset);
  });
  document.addEventListener('input', e => onBind(e.target, 'input'));
  document.addEventListener('change', e => onBind(e.target, 'change'));
  document.addEventListener('focusout', () => setTimeout(() => { if (ui.dirty) render(); }, 80));
  document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'stnew') onAct('st-add', {}); });
  try {
    CapApp.addListener('backButton', () => {
      if (ui.stack.length) { pop(); render(); } else if (ui.tab !== 'journal') { ui.tab = 'journal'; render(); } else CapApp.exitApp();
    });
  } catch (e) {}
  render();
}
