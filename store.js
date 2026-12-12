// Хранилище: локальное (на телефоне) или облачное (Firebase Firestore, бесплатный тариф Spark).
// У обоих одинаковый интерфейс, интерфейс приложения не знает, какое сейчас используется.

import { mkKey, defaultSem } from './logic.js';
import { initializeApp, getApps, deleteApp } from 'firebase/app';
import {
  initializeFirestore, persistentLocalCache, memoryLocalCache,
  doc, collection, onSnapshot, setDoc, deleteField, addDoc, query, orderBy, limit
} from 'firebase/firestore';

export const uid = () => Math.random().toString(36).slice(2, 7);
const defMeta = () => ({ semStart: defaultSem(), students: [], schedules: [], pin: null });
const normDay = d => ({ marks: (d && d.marks) || {}, notes: (d && d.notes) || {}, done: (d && d.done) || {} });
const mkLog = o => ({ id: Date.now().toString(36) + uid(), t: Date.now(), ...o });

// ---- коды приглашения: конфиг Firebase + код журнала одной строкой ----
export function parseConfig(text) {
  const cfg = {};
  for (const m of String(text).matchAll(/["']?(\w+)["']?\s*:\s*["']([^"']*)["']/g)) cfg[m[1]] = m[2];
  return cfg.apiKey && cfg.projectId ? cfg : null;
}
export const makeInvite = (cfg, code) => btoa(JSON.stringify({ c: cfg, j: code }));
export function parseInvite(s) {
  try {
    const o = JSON.parse(atob(String(s).trim()));
    return o.c && o.c.apiKey && o.j ? { cfg: o.c, code: o.j } : null;
  } catch (e) { return null; }
}
export const newCode = () => Array.from({ length: 12 }, () => 'abcdefghjkmnpqrstuvwxyz23456789'[Math.floor(Math.random() * 31)]).join('');

class Base {
  constructor() { this.fn = () => {}; this.state = { meta: defMeta(), days: {}, log: [], ready: false, offline: false }; }
  on(f) { this.fn = f; }
  emit() { this.fn(); }
  close() {}
  revert(entry, who) {
    return this.setMark(entry.date, entry.slot, entry.sid, entry.from, who, { ...entry.desc, rev: true });
  }
}

// ======================= Локально =======================
export class LocalStore extends Base {
  constructor() {
    super();
    this.kind = 'local';
    let s = null;
    try { s = JSON.parse(localStorage.getItem('att.local')); } catch (e) { s = null; }
    this.state = {
      meta: { ...defMeta(), ...((s && s.meta) || {}) },
      days: Object.fromEntries(Object.entries((s && s.days) || {}).map(([k, v]) => [k, normDay(v)])),
      log: (s && s.log) || [], ready: true, offline: false
    };
  }
  _save() {
    try { localStorage.setItem('att.local', JSON.stringify({ meta: this.state.meta, days: this.state.days, log: this.state.log })); } catch (e) {}
    this.emit();
  }
  _day(date) { return this.state.days[date] || (this.state.days[date] = normDay()); }
  async setMark(date, slot, sid, code, who, desc) {
    const d = this._day(date), key = mkKey(slot, sid), from = d.marks[key] || null;
    if (from === (code || null)) return;
    if (code) d.marks[key] = code; else delete d.marks[key];
    this.state.log.unshift(mkLog({ who, date, slot, sid, from, to: code || null, desc }));
    this.state.log.length = Math.min(this.state.log.length, 300);
    this._save();
  }
  async setNote(date, slot, text) {
    const d = this._day(date);
    if (text) d.notes['s' + slot] = text; else delete d.notes['s' + slot];
    this._save();
  }
  async setDone(date, slot, v) {
    const d = this._day(date);
    if (v) d.done['s' + slot] = true; else delete d.done['s' + slot];
    this._save();
  }
  async saveMeta(patch) { this.state.meta = { ...this.state.meta, ...patch }; this._save(); }
  async importAll(data) {
    if (data.meta) this.state.meta = { ...defMeta(), ...data.meta };
    if (data.days) this.state.days = Object.fromEntries(Object.entries(data.days).map(([k, v]) => [k, normDay(v)]));
    this._save();
  }
  exportAll() { return { meta: this.state.meta, days: this.state.days }; }
}

// ======================= Облако =======================
export class CloudStore extends Base {
  constructor(cfg, code) {
    super();
    this.kind = 'cloud';
    this.cfg = cfg; this.code = code; this.unsubs = [];
  }
  async start() {
    const name = 'journal';
    const old = getApps().find(a => a.name === name);
    if (old) await deleteApp(old);
    const app = initializeApp(this.cfg, name);
    let db;
    try {
      db = initializeFirestore(app, { localCache: persistentLocalCache(), experimentalAutoDetectLongPolling: true });
    } catch (e) {
      db = initializeFirestore(app, { localCache: memoryLocalCache(), experimentalAutoDetectLongPolling: true });
    }
    this.app = app; this.db = db;
    this.jref = doc(db, 'journals', this.code);
    this.dayCol = collection(db, 'journals', this.code, 'days');
    this.logCol = collection(db, 'journals', this.code, 'log');
    const err = e => { console.warn('firestore', e); this.state.offline = true; this.emit(); };
    this.unsubs.push(onSnapshot(this.jref, snap => {
      if (!snap.exists()) { if (!snap.metadata.fromCache) setDoc(this.jref, defMeta()).catch(err); return; }
      this.state.meta = { ...defMeta(), ...snap.data() };
      this.state.ready = true; this.state.offline = snap.metadata.fromCache; this.emit();
    }, err));
    this.unsubs.push(onSnapshot(this.dayCol, snap => {
      const days = {};
      snap.forEach(d => { days[d.id] = normDay(d.data()); });
      this.state.days = days; this.emit();
    }, err));
    this.unsubs.push(onSnapshot(query(this.logCol, orderBy('t', 'desc'), limit(200)), snap => {
      this.state.log = snap.docs.map(d => ({ id: d.id, ...d.data() })); this.emit();
    }, err));
  }
  close() { this.unsubs.forEach(u => u()); this.unsubs = []; if (this.app) deleteApp(this.app).catch(() => {}); }
  _dref(date) { return doc(this.db, 'journals', this.code, 'days', date); }
  async setMark(date, slot, sid, code, who, desc) {
    const key = mkKey(slot, sid);
    const from = ((this.state.days[date] || {}).marks || {})[key] || null;
    if (from === (code || null)) return;
    setDoc(this._dref(date), { marks: { [key]: code || deleteField() } }, { merge: true }).catch(() => {});
    addDoc(this.logCol, mkLog({ who, date, slot, sid, from, to: code || null, desc })).catch(() => {});
  }
  async setNote(date, slot, text) {
    setDoc(this._dref(date), { notes: { ['s' + slot]: text || deleteField() } }, { merge: true }).catch(() => {});
  }
  async setDone(date, slot, v) {
    setDoc(this._dref(date), { done: { ['s' + slot]: v ? true : deleteField() } }, { merge: true }).catch(() => {});
  }
  async saveMeta(patch) { setDoc(this.jref, patch, { merge: true }).catch(() => {}); }
  async importAll(data) {
    if (data.meta) await setDoc(this.jref, data.meta, { merge: true });
    for (const [date, rec] of Object.entries(data.days || {})) await setDoc(this._dref(date), normDay(rec));
  }
  exportAll() { return { meta: this.state.meta, days: this.state.days }; }
}
