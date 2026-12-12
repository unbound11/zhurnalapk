import assert from 'node:assert/strict';
import {
  mondayOf, addDays, weekNo, weekMonday, weekSchedule, classesOn, classLabel,
  aggregate, newVersion, demoData, mkKey, totalsTSV
} from '../src/logic.js';

const sem = '2026-08-31';
assert.equal(mondayOf('2026-12-12'), '2026-12-07');
assert.equal(weekNo('2026-12-07', sem), 15);
assert.equal(weekMonday(15, sem), '2026-12-07');
assert.equal(addDays('2026-12-31', 1), '2027-01-01');

// расписание чередуется 1,2,1,2 от даты версии
const dm = demoData('2026-12-07');
const meta = { semStart: sem, students: dm.students, schedules: dm.schedules, pin: null };
assert.equal(weekSchedule(meta, '2026-12-07').parity, 0);
assert.equal(weekSchedule(meta, '2026-12-14').parity, 1);
assert.equal(weekSchedule(meta, '2026-12-21').parity, 0);
assert.equal(weekSchedule(meta, '2026-11-30'), null); // раньше первой версии пар нет

// подгруппы: БЖЧ / Английский, ЛК/ПЗ
const mon = classesOn(meta, '2026-12-07');
assert.equal(mon.length, 2);
const L = classLabel(mon[1]);
assert.equal(L.subj, 'БЖЧ / Английский язык');
assert.equal(L.type, 'ЛК/ПЗ');
assert.equal(L.hours, '2');
assert.equal(L.split, true);
// у второй подгруппы во вторник пары нет
const tue = classesOn(meta, '2026-12-08')[0];
assert.equal(classLabel(tue).only, 1);
assert.equal(tue.b, null);
// воскресенье — пар нет
assert.equal(classesOn(meta, '2026-12-13').length, 0);

// смена расписания: старые недели остаются старыми
const v2 = newVersion('2026-12-21');
meta.schedules.push(v2);
assert.equal(classesOn(meta, '2026-12-21').length, 0);
assert.equal(classesOn(meta, '2026-12-14').length, 1); // понедельник 2-й недели по старой версии: Математика ПЗ
assert.equal(classesOn(meta, '2026-12-15')[0].a.s, 'Информатика'); // вторник 2-й недели, 2-я пара

// итоги уваж/неуваж
const [s0, s1] = meta.students;
const days = {
  '2026-12-07': { marks: { [mkKey(0, s0.id)]: '2', [mkKey(1, s0.id)]: 'e1', [mkKey(0, s1.id)]: '1' } },
  '2026-12-08': { marks: { [mkKey(0, s0.id)]: '1' } },
  '2026-12-14': { marks: { [mkKey(0, s0.id)]: 'e2' } },
  '2026-12-15': { marks: { [mkKey(0, 'нет-такого')]: '2' } }
};
const per = aggregate(meta, days);
assert.deepEqual(per[s0.id][15], { e: 1, u: 3 });
assert.deepEqual(per[s0.id][16], { e: 2, u: 0 });
assert.deepEqual(per[s1.id][15], { e: 0, u: 1 });
assert.equal(Object.keys(per).length, 2);

const tsv = totalsTSV(meta, days, 16).split('\n');
assert.equal(tsv[1].split('\t')[15], '1/3');
assert.equal(tsv[1].split('\t').at(-1), '3/3');

console.log('Все проверки логики пройдены');
