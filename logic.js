// Чистая логика журнала: даты, расписание, отметки, итоги. Без DOM и без сети.

export const DAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
export const DAYFULL = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];
export const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
export const SLOTS = 4;
export const TYPES = ['ЛК', 'ПЗ', 'ЛР'];

const pad = n => String(n).padStart(2, '0');
const utc = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };

export const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayISO = () => iso(new Date());
export const addDays = (s, n) => {
  const t = new Date(utc(s) + n * 864e5);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
};
export const dow = s => (new Date(utc(s)).getUTCDay() + 6) % 7; // Пн = 0
export const mondayOf = s => addDays(s, -dow(s));
export const diffDays = (a, b) => Math.round((utc(b) - utc(a)) / 864e5);
export const fmtDM = s => `${s.slice(8, 10)}.${s.slice(5, 7)}`;
export const fmtDMY = s => `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}`;
export const fmtLong = s => `${+s.slice(8, 10)} ${MONTHS[+s.slice(5, 7) - 1]}`;

// Номер недели семестра; неделя 1 начинается в понедельник недели semStart
export const weekNo = (mon, sem) => Math.floor(diffDays(mondayOf(sem), mon) / 7) + 1;
export const weekMonday = (n, sem) => addDays(mondayOf(sem), 7 * (n - 1));

export function defaultSem() {
  const n = new Date(), y = n.getFullYear(), m = n.getMonth();
  const s = m >= 7 ? `${y}-09-01` : m >= 1 ? `${y}-02-09` : `${y - 1}-09-01`;
  return mondayOf(s);
}

export function hashPin(p) {
  let h = 5381;
  for (const c of String(p)) h = ((h << 5) + h + c.charCodeAt(0)) >>> 0;
  return String(h);
}

// ---------- Расписание ----------
// Пара: { a: {s,t,h} | null, b: 'same' | null | {s,t,h} }
//   a — подгруппа 1 (или вся группа), b — подгруппа 2 ('same' = так же как a, null = пары нет)
// Версия расписания: { from: 'YYYY-MM-DD' (понедельник её 1-й недели), weeks: {0:{0:[4 пары],...5}, 1:{...}} }
// Используются объекты вместо вложенных массивов — Firestore не хранит массивы в массивах.
export const emptyDay = () => Array.from({ length: SLOTS }, () => ({ a: null, b: 'same' }));
export const emptyWeek = () => Object.fromEntries([0, 1, 2, 3, 4, 5].map(d => [d, emptyDay()]));
export const newVersion = from => ({ from, weeks: { 0: emptyWeek(), 1: emptyWeek() } });
export const clone = o => JSON.parse(JSON.stringify(o));

export function versionFor(meta, mon) {
  let v = null;
  for (const s of meta.schedules || []) if (s.from <= mon && (!v || s.from >= v.from)) v = s;
  return v;
}

export function weekSchedule(meta, mon) {
  const v = versionFor(meta, mon);
  if (!v) return null;
  const k = Math.floor(diffDays(v.from, mon) / 7);
  const parity = ((k % 2) + 2) % 2;
  return { ver: v, parity, days: v.weeks[parity] };
}

// Пары дня: [{slot, a, b}] — b уже «развёрнуто» (same -> a)
export function classesOn(meta, date) {
  const d = dow(date);
  if (d > 5) return [];
  const ws = weekSchedule(meta, mondayOf(date));
  if (!ws) return [];
  const out = [];
  (ws.days[d] || []).forEach((sl, i) => {
    const a = sl.a || null;
    const b = sl.b === 'same' ? a : (sl.b || null);
    if (a || b) out.push({ slot: i, a, b });
  });
  return out;
}

// Подписи пары: разделение подгрупп через «/»
export function classLabel(c) {
  const { a, b } = c;
  if (a && b) {
    const same = a.s === b.s && a.t === b.t && a.h === b.h;
    return {
      subj: a.s === b.s ? a.s : `${a.s} / ${b.s}`,
      type: a.t === b.t ? a.t : `${a.t}/${b.t}`,
      hours: a.h === b.h ? `${a.h}` : `${a.h}/${b.h}`,
      split: !same, only: 0
    };
  }
  const x = a || b;
  return { subj: x.s, type: x.t, hours: `${x.h}`, split: false, only: a ? 1 : 2 };
}
export const classFor = (c, g) => (g === 2 ? c.b : c.a);

// ---------- Отметки ----------
// Код отметки: '1' | '2' — неуважительная, 'e1' | 'e2' — уважительная («в кружочке»)
export const mkKey = (slot, sid) => `s${slot}_${sid}`;
export const parseKey = k => { const m = /^s(\d+)_(.+)$/.exec(k); return m ? { slot: +m[1], sid: m[2] } : null; };
export const markHours = c => +c.slice(-1);
export const isEx = c => c[0] === 'e';
export const markText = c => (c === 'e1' ? '①' : c === 'e2' ? '②' : c || '');

// Итоги: { studentId: { weekNo: {e, u} } }
export function aggregate(meta, days) {
  const ids = new Set(meta.students.map(s => s.id));
  const per = {};
  for (const [date, rec] of Object.entries(days)) {
    const wn = weekNo(mondayOf(date), meta.semStart);
    for (const [k, v] of Object.entries(rec.marks || {})) {
      const p = parseKey(k);
      if (!p || !ids.has(p.sid)) continue;
      const o = per[p.sid] || (per[p.sid] = {});
      const w = o[wn] || (o[wn] = { e: 0, u: 0 });
      if (isEx(v)) w.e += markHours(v); else w.u += markHours(v);
    }
  }
  return per;
}
export function sumWeeks(o) {
  let e = 0, u = 0;
  for (const w of Object.values(o || {})) { e += w.e; u += w.u; }
  return { e, u };
}

// Список пропусков студента (для карточки студента)
export function absencesOf(meta, days, sid) {
  const out = [];
  for (const date of Object.keys(days).sort()) {
    for (const [k, v] of Object.entries(days[date].marks || {})) {
      const p = parseKey(k);
      if (!p || p.sid !== sid) continue;
      const c = classesOn(meta, date).find(x => x.slot === p.slot);
      out.push({ date, slot: p.slot, code: v, label: c ? classLabel(c) : null });
    }
  }
  return out;
}

// Таблица итогов в виде TSV (вставляется в Excel / Google Таблицы)
export function totalsTSV(meta, days, maxW) {
  const per = aggregate(meta, days);
  const head = ['Фамилия'];
  for (let w = 1; w <= maxW; w++) head.push(String(w));
  head.push('Всего (уваж/неуваж)');
  const rows = [head.join('\t')];
  for (const s of meta.students) {
    const r = [s.name];
    for (let w = 1; w <= maxW; w++) {
      const x = (per[s.id] || {})[w];
      r.push(x && (x.e || x.u) ? `${x.e}/${x.u}` : '');
    }
    const t = sumWeeks(per[s.id]);
    r.push(t.e || t.u ? `${t.e}/${t.u}` : '');
    rows.push(r.join('\t'));
  }
  return rows.join('\n');
}

// ---------- Демо ----------
export function demoData(fromMonday) {
  const names = ['Алексеев', 'Борисова', 'Волков', 'Григорьева', 'Дмитриев', 'Ершова', 'Жуков', 'Зайцева', 'Иванов', 'Кузнецова', 'Лебедев', 'Морозова', 'Новиков', 'Орлова', 'Петров', 'Соколова'];
  const students = names.map((n, i) => ({ id: 'd' + i.toString(36) + 'x', name: n, g: i % 2 ? 2 : 1 }));
  const mk = (s, t, h) => ({ s, t, h });
  const v = newVersion(fromMonday);
  const w0 = v.weeks[0], w1 = v.weeks[1];
  w0[0][0] = { a: mk('Математика', 'ЛК', 2), b: 'same' };
  w0[0][1] = { a: mk('БЖЧ', 'ЛК', 2), b: mk('Английский язык', 'ПЗ', 2) };
  w0[1][0] = { a: mk('Физика', 'ЛР', 2), b: null };
  w0[2][0] = { a: mk('Химия', 'ЛК', 1), b: mk('Химия', 'ЛР', 2) };
  w0[4][0] = { a: mk('История', 'ПЗ', 2), b: 'same' };
  w1[0][0] = { a: mk('Математика', 'ПЗ', 2), b: 'same' };
  w1[1][1] = { a: mk('Информатика', 'ЛР', 2), b: mk('Английский язык', 'ПЗ', 2) };
  w1[3][0] = { a: mk('Физика', 'ЛК', 2), b: 'same' };
  return { students, schedules: [v] };
}
