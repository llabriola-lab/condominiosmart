'use strict';
(() => {
  const APP = 'CondominioSmart';
  const KEY = 'condominiosmart.v1';
  const CAP = window.capacitorExports?.Capacitor;
  const NATIVE = !!CAP?.isNativePlatform?.();
  const Fs = window.capacitorFilesystemPluginCapacitor || window.capacitorFilesystem, Shr = window.capacitorShare?.Share, AppP = window.capacitorApp?.App;
  const LN = window.capacitorLocalNotifications?.LocalNotifications;
  const VERSION = '1.0.0';
  const MESI = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];
  const MESI_B = ['Gen', 'Feb', 'Mar', 'Apr', 'Mag', 'Giu', 'Lug', 'Ago', 'Set', 'Ott', 'Nov', 'Dic'];
  const GIORNI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
  const GIORNI_P = ['domeniche', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabati'];

  let S;
  const now = new Date();
  const UI = { tab: 'home', aView: 'bollette', sView: 'pulizia', py: now.getFullYear(), ay: now.getFullYear(), gy: now.getFullYear(), gPer: 'anno', tips: {} };

  function defaultState() {
    return {
      app: 'condominiosmart',
      settings: {
        lastBackup: null, autoBackup: true, autoAt: null, autoErr: '', autoFile: '',
        raccoglitore: '', giorniConsegna: 3, fissoAcqua: 15, arrot: 5, metodoAcqua: 'perc',
        costoPulizia: 10, giornoPulizia: 5, modoPulizia: 'turno', modoLuce: 'turno', turni: [],
        avvisi: true, giorniAvviso: 3, avvisoPulizia: true, notifAsked: false, notifN: null, notifErr: '',
      },
      condomini: [], bollette: [], pulizie: [], letture: [], acconti: [],
    };
  }
  const num = v => v === null || v === undefined || v === '' || isNaN(+v) ? null : +v;
  function normalize(o) {
    const d = defaultState();
    const n = { ...d, settings: { ...d.settings, ...(o.settings || {}) } };
    for (const k of ['condomini', 'bollette', 'pulizie', 'letture', 'acconti']) n[k] = Array.isArray(o[k]) ? o[k].map(x => JSON.parse(JSON.stringify(x))) : [];
    n.condomini.forEach(c => { c.nome = c.nome || ''; c.nota = c.nota || ''; c.tel = c.tel || ''; c.acqua = c.acqua !== false; c.palazzo = !!c.palazzo; c.perc = Number(c.perc) || 0; c.acconto = !!c.acconto; c.attivo = c.attivo !== false; });
    const quote = qs => (Array.isArray(qs) ? qs : []).map(q => ({ c: q.c, fisso: num(q.fisso), consumi: num(q.consumi), imp: num(q.imp), pagato: !!q.pagato }));
    n.bollette.forEach(b => { b.tipo = b.tipo === 'luce' ? 'luce' : 'acqua'; b.periodo = b.periodo || ''; b.scadenza = b.scadenza || ''; b.entro = b.entro || ''; b.importo = num(b.importo); b.pagata = !!b.pagata; b.nota = b.nota || ''; b.file = b.file || null; b.quote = quote(b.quote); if (b.tipo === 'luce') b.modo = b.modo === 'parti' ? 'parti' : 'turno'; else b.modo = 'riparto'; });
    n.pulizie.forEach(p => { p.importo = num(p.importo); p.modo = p.modo === 'parti' ? 'parti' : 'turno'; p.nota = p.nota || ''; p.quote = quote(p.quote); });
    n.letture.forEach(l => { const v = {}; for (const [k, x] of Object.entries(l.v || {})) if (num(x) !== null) v[k] = +x; l.v = v; l.gen = num(l.gen); l.nota = l.nota || ''; });
    n.acconti.forEach(a => { a.importo = Number(a.importo) || 0; a.nota = a.nota || ''; });
    fixTurni(n);
    return n;
  }
  function fixTurni(st) {
    const pal = st.condomini.filter(c => c.palazzo).map(c => c.id);
    const t = (st.settings.turni || []).filter(id => pal.includes(id));
    for (const id of pal) if (!t.includes(id)) t.push(id);
    st.settings.turni = t;
  }
  function load() {
    try { const raw = localStorage.getItem(KEY); S = raw ? normalize(JSON.parse(raw)) : defaultState(); }
    catch (e) { S = defaultState(); }
  }
  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(S)); }
    catch (e) { toast('Errore nel salvataggio: ' + e.message); }
  }
  function save() { persist(); scheduleAuto(); scheduleNotif(); }
  const hasData = () => S.condomini.length > 0;

  // ---------- allegati (bollette in PDF o foto) ----------
  const IDB = (() => {
    let p;
    const open = () => p || (p = new Promise((res, rej) => { const r = indexedDB.open('condominiosmart', 1); r.onupgradeneeded = () => r.result.createObjectStore('files'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
    const tx = (mode, fn) => open().then(db => new Promise((res, rej) => { const t = db.transaction('files', mode); const r = fn(t.objectStore('files')); t.oncomplete = () => res(r?.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }));
    return { put: (k, v) => tx('readwrite', s => s.put(v, k)), get: k => tx('readonly', s => s.get(k)), del: k => tx('readwrite', s => s.delete(k)), keys: () => tx('readonly', s => s.getAllKeys()) };
  })();
  async function sweepFiles() {
    try { const used = new Set(S.bollette.map(b => b.file?.id).filter(Boolean)); for (const k of await IDB.keys() || []) if (!used.has(k)) await IDB.del(k); } catch (e) { /* non indispensabile */ }
  }

  // ---------- salvataggio automatico in Documents/CondominioSmart ----------
  const AUTO_DIR = APP, AUTO_KEEP = 30, AUTO_PRE = `${APP}-backup-`, AUTO_RE = /^CondominioSmart-backup-\d{4}-\d{2}-\d{2}.*\.json$/;
  const autoDay = n => n.slice(AUTO_PRE.length, AUTO_PRE.length + 10);
  const autoOn = () => NATIVE && !!Fs?.Filesystem && S.settings.autoBackup !== false;
  let autoTimer = null, autoBusy = false;
  function scheduleAuto() { if (!autoOn()) return; clearTimeout(autoTimer); autoTimer = setTimeout(autoBackup, 4000); }
  const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('il telefono non ha risposto in tempo')), ms))]);
  async function autoBackup(force) {
    clearTimeout(autoTimer); autoTimer = null;
    const why = !NATIVE ? 'funziona solo nell\'app installata' : !Fs?.Filesystem ? 'manca il modulo file dell\'app' : S.settings.autoBackup === false ? 'il salvataggio automatico è spento'
      : autoBusy ? 'sto già salvando, riprova tra qualche secondo' : !hasData() ? 'non ci sono ancora dati da salvare' : '';
    if (why) { if (force) toast('Copia non salvata: ' + why, null, null, 6000); return false; }
    autoBusy = true;
    if (force) toast('Salvataggio in corso…');
    const { Filesystem, Directory, Encoding } = Fs;
    const name = `${AUTO_PRE}${todayStr()}.json`;
    const data = JSON.stringify({ app: 'condominiosmart', kind: 'backup-automatico', exportedAt: new Date().toISOString(), ...S });
    const write = path => withTimeout(Filesystem.writeFile({ path, data, directory: Directory.Documents, encoding: Encoding.UTF8, recursive: true }), 20000).then(() => path);
    let ok = false;
    try {
      let path;
      try { path = await write(`${AUTO_DIR}/${name}`); } catch (e) { path = await write(`${AUTO_DIR}/${name.replace('.json', '-' + Date.now().toString(36) + '.json')}`); }
      S.settings.autoAt = Date.now(); S.settings.autoErr = ''; S.settings.autoFile = path; ok = true;
      try {
        const r = await Filesystem.readdir({ path: AUTO_DIR, directory: Directory.Documents });
        const files = (r.files || []).map(f => typeof f === 'string' ? f : f.name).filter(n => AUTO_RE.test(n)).sort();
        const days = [...new Set(files.map(autoDay))].sort();
        const old = new Set(days.slice(0, Math.max(0, days.length - AUTO_KEEP)));
        for (const n of files) if (old.has(autoDay(n))) await Filesystem.deleteFile({ path: `${AUTO_DIR}/${n}`, directory: Directory.Documents }).catch(() => {});
      } catch (e) { /* la pulizia dei vecchi file non è indispensabile */ }
    } catch (e) { S.settings.autoErr = String(e?.message || e); }
    finally { autoBusy = false; persist(); }
    if (force) toast(ok ? `Copia salvata: Documents/${S.settings.autoFile} (${Math.round(data.length / 1024)} KB)` : 'Salvataggio non riuscito: ' + S.settings.autoErr, null, null, 7000);
    return ok;
  }

  // ---------- utilities ----------
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const todayStr = () => ymd(new Date());
  const ymKey = (y, m) => `${y}-${pad(m)}`;
  const addMonth = (y, m, k) => { const t = y * 12 + (m - 1) + k; return [Math.floor(t / 12), (t % 12) + 1]; };
  const ymAdd = (ym, k) => ymKey(...addMonth(+ym.slice(0, 4), +ym.slice(5, 7), k));
  const monthsBetween = (a, b) => (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5, 7) - +a.slice(5, 7));
  const addDays = (s, k) => { const d = new Date(s + 'T12:00'); d.setDate(d.getDate() + k); return ymd(d); };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const round2 = n => Math.round(n * 100) / 100;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const eur = n => (n || 0).toLocaleString('it-IT', { style: 'currency', currency: 'EUR' });
  const num2 = n => (n || 0).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const numQ = n => (n || 0).toLocaleString('it-IT', { maximumFractionDigits: 2 });
  const compact = n => Math.abs(n) >= 1000 ? (n / 1000).toLocaleString('it-IT', { maximumFractionDigits: 1 }) + 'k' : Math.round(n).toLocaleString('it-IT');
  const fmtDate = s => s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '';
  const fmtDM = s => s ? `${s.slice(8, 10)}/${s.slice(5, 7)}` : '';
  const meseLabel = ym => `${MESI[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;
  const bimLabel = ym => { const m = +ym.slice(5, 7); return `${MESI_B[m - 1]}-${MESI_B[m % 12]} ${ym.slice(0, 4)}`; };
  const daysTo = s => Math.round((new Date(s + 'T12:00') - new Date(todayStr() + 'T12:00')) / 864e5);
  const kb = n => n > 1048576 ? (n / 1048576).toLocaleString('it-IT', { maximumFractionDigits: 1 }) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  function parseAmount(v) {
    let s = String(v ?? '').trim().replace(/[\s€]/g, '');
    if (!s) return NaN;
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    return round2(parseFloat(s));
  }
  const sumBy = (arr, f) => round2(arr.reduce((a, x) => a + (Number(f(x)) || 0), 0));
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
  const clone = o => JSON.parse(JSON.stringify(o));

  // ---------- condomini, quote e turni ----------
  const cond = id => S.condomini.find(c => c.id === id);
  const cname = id => cond(id)?.nome || 'Condomino eliminato';
  const acquaC = () => S.condomini.filter(c => c.attivo && c.acqua);
  const palazzo = () => S.settings.turni.map(cond).filter(c => c && c.attivo && c.palazzo);
  const accontoC = () => S.condomini.filter(c => c.acconto && c.attivo);
  const isAcc = id => !!cond(id)?.acconto;
  const isPaid = q => isAcc(q.c) || q.pagato;
  const qTot = x => sumBy(x.quote || [], q => q.imp);
  const billLabel = b => (b.tipo === 'acqua' ? 'Acqua ' : 'Luce scale ') + (b.tipo === 'luce' && b.bim ? bimLabel(b.bim) : b.periodo || '');
  const billIco = b => b.tipo === 'acqua' ? '💧' : '💡';
  const passaggi = (ym, dow = S.settings.giornoPulizia) => { const y = +ym.slice(0, 4), m = +ym.slice(5, 7); let k = 0; for (let d = 1; d <= new Date(y, m, 0).getDate(); d++) if (new Date(y, m - 1, d).getDay() === dow) k++; return k; };
  const costoMese = ym => round2(passaggi(ym) * (Number(S.settings.costoPulizia) || 0));
  function splitEqual(total, ids) {
    const cents = Math.round(total * 100), n = ids.length; if (!n) return [];
    const base = Math.floor(cents / n); let rest = cents - base * n;
    return ids.map(() => (base + (rest-- > 0 ? 1 : 0)) / 100);
  }
  // chi è di turno: il successivo di chi ha pagato l'ultima volta (mesi per la pulizia, bimestri per la luce)
  function nextTurn(list, key, step, target) {
    const P = palazzo(); if (!P.length) return null;
    const prev = list.filter(x => x[key] && x[key] < target && x.modo === 'turno' && x.quote[0]).sort((a, b) => a[key] < b[key] ? -1 : 1).pop();
    if (!prev) return P[0];
    const i = Math.max(0, P.findIndex(c => c.id === prev.quote[0].c));
    const k = Math.max(1, Math.round(monthsBetween(prev[key], target) / step));
    return P[(i + k) % P.length];
  }
  const turnoPulizia = ym => nextTurn(S.pulizie, 'mese', 1, ym);
  const turnoLuce = bim => nextTurn(S.bollette.filter(b => b.tipo === 'luce'), 'bim', 2, bim);
  function puliziaInfo(ym) {
    const p = S.pulizie.find(x => x.mese === ym);
    if (p) return { p, stored: true, imp: p.importo, chi: p.modo === 'turno' ? p.quote[0]?.c : null, modo: p.modo, pagato: p.quote.length ? p.quote.every(isPaid) : false };
    const modo = S.settings.modoPulizia, t = modo === 'turno' ? turnoPulizia(ym) : null;
    return { p: null, stored: false, imp: costoMese(ym), chi: t?.id || null, modo, pagato: false };
  }
  const curBim = (d = todayStr()) => { const m = +d.slice(5, 7); return ymKey(+d.slice(0, 4), m % 2 ? m : m - 1); };
  function nextBimLuce() {
    const ls = S.bollette.filter(b => b.tipo === 'luce' && b.bim).map(b => b.bim).sort();
    return ls.length ? ymAdd(ls[ls.length - 1], 2) : curBim();
  }

  // tutte le quote (addebiti) dei condomini
  function charges() {
    const out = [];
    for (const b of S.bollette) for (const q of b.quote) if (q.imp > 0) out.push({ c: q.c, imp: q.imp, date: b.entro || b.scadenza || (b.bim ? b.bim + '-01' : ''), label: billLabel(b), kind: b.tipo, ref: b, q });
    for (const p of S.pulizie) for (const q of p.quote) if (q.imp > 0) out.push({ c: q.c, imp: q.imp, date: p.mese + '-01', label: 'Pulizia scale ' + meseLabel(p.mese).toLowerCase(), kind: 'pulizia', ref: p, q });
    return out;
  }
  function movimenti(cid) {
    const m = [...S.acconti.filter(a => a.c === cid).map(a => ({ date: a.data, imp: a.importo, label: a.importo >= 0 ? 'Acconto' + (a.nota ? ' · ' + a.nota : '') : 'Rettifica' + (a.nota ? ' · ' + a.nota : ''), acc: a })),
      ...charges().filter(x => x.c === cid).map(x => ({ date: x.date, imp: -x.imp, label: x.label, ch: x }))];
    m.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : (b.imp > 0) - (a.imp > 0));
    let s = 0; m.forEach(x => { s = round2(s + x.imp); x.saldo = s; });
    return m;
  }
  const saldo = cid => { const m = movimenti(cid); return m.length ? m[m.length - 1].saldo : 0; };

  // ---------- letture dei contatori ----------
  const sessions = () => S.letture.slice().sort((a, b) => a.data < b.data ? -1 : 1);
  function readingsOf(cid) { return sessions().filter(l => l.v[cid] != null).map(l => ({ d: l.data, v: l.v[cid] })); }
  function consumo(cid, from, to) {
    const r = readingsOf(cid); if (r.length < 2) return null;
    const a = [...r].reverse().find(x => x.d <= from) || r.find(x => x.d >= from); const b = [...r].reverse().find(x => x.d <= to);
    if (!a || !b || b.d <= a.d) return null;
    return { m3: round2(b.v - a.v), from: a.d, to: b.d };
  }
  function lastDelta(cid, upto) {
    const r = readingsOf(cid).filter(x => !upto || x.d <= upto); if (r.length < 2) return null;
    const b = r[r.length - 1], a = r[r.length - 2]; return { m3: round2(b.v - a.v), from: a.d, to: b.d, v: b.v };
  }
  const lastReading = cid => { const r = readingsOf(cid); return r.length ? r[r.length - 1] : null; };

  // ---------- divisione della bolletta dell'acqua ----------
  function riparto({ importo, fisso, metodo, arrot, dal, al }) {
    const cs = acquaC(); const n = cs.length; const step = Number(arrot) || 0;
    const tot = step ? Math.ceil(round2(importo) / step - 1e-9) * step : round2(importo);
    fisso = metodo === 'fisso' ? 0 : Math.max(0, Number(fisso) || 0);
    if (metodo === 'fisso') {
      const units = step ? Math.round(tot / step) : Math.round(tot * 100), each = Math.floor(units / n); let rest = units - each * n; const u = step || 0.01;
      return { tot, rows: cs.map(c => { const f = round2((each + (rest-- > 0 ? 1 : 0)) * u); return { c: c.id, fisso: f, consumi: 0, imp: f, pagato: false }; }) };
    }
    const pool = round2(tot - fisso * n);
    const w = cs.map(c => metodo === 'letture' ? Math.max(0, consumo(c.id, dal, al)?.m3 || 0) : Math.max(0, c.perc || 0));
    const W = w.reduce((a, b) => a + b, 0);
    const u = step || 0.01;
    const raw = cs.map((c, i) => pool > 0 ? (W > 0 ? pool * w[i] / W : pool / n) : 0);
    const units = Math.max(0, Math.round(pool / u));
    const base = raw.map(r => Math.floor(r / u + 1e-9)); let rest = units - base.reduce((a, b) => a + b, 0);
    const order = raw.map((r, i) => [r / u - base[i], i]).sort((a, b) => b[0] - a[0]);
    for (const [, i] of order) { if (rest <= 0) break; if (W > 0 && !w[i]) continue; base[i]++; rest--; }
    const cons = base.map(b => round2(b * u));
    const left = round2(pool - cons.reduce((a, b) => a + b, 0));
    if (Math.abs(left) >= 0.01 && pool > 0) { const i = raw.indexOf(Math.max(...raw)); cons[i] = round2(cons[i] + left); }
    return { tot, rows: cs.map((c, i) => ({ c: c.id, fisso, consumi: cons[i], imp: round2(fisso + cons[i]), pagato: false, m3: metodo === 'letture' ? (consumo(c.id, dal, al)?.m3 ?? null) : null })) };
  }

  // ---------- render ----------
  const view = $('#view'), sheet = $('#sheet'), backdrop = $('#sheet-backdrop'), fileInput = $('#file-input'), attInput = $('#att-input');
  let sheetCtx = null;
  function render() {
    $$('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === UI.tab));
    UI.tips = {};
    view.innerHTML = { home: renderHome, acqua: renderAcqua, scale: renderScale, acconti: renderAcconti, grafici: renderGrafici }[UI.tab]();
    bindCharts();
  }
  const seg = (action, cur, opts) => `<div class="seg">${opts.map(([v, l]) => `<button class="${cur === v ? 'on' : ''}" data-action="${action}" data-v="${v}">${l}</button>`).join('')}</div>`;
  const switcher = (lbl, prev, next) => `<div class="switcher"><button data-action="${prev}" aria-label="Precedente">‹</button><div class="lbl">${lbl}</div><button data-action="${next}" aria-label="Successivo">›</button></div>`;
  function dueTag(b) {
    if (b.pagata) return '<span class="st ok">pagata</span>';
    if (!b.scadenza) return '<span class="st warn">senza scadenza</span>';
    const d = daysTo(b.scadenza);
    const t = d < 0 ? `scaduta da ${-d} g` : d === 0 ? 'scade oggi' : d === 1 ? 'scade domani' : `tra ${d} giorni`;
    return `<span class="st ${d <= 0 ? 'bad' : d <= S.settings.giorniAvviso ? 'warn' : 'info'}">${t}</span>`;
  }
  const collected = b => { const qs = b.quote.filter(q => q.imp > 0); return { tot: sumBy(qs, q => q.imp), got: sumBy(qs.filter(isPaid), q => q.imp), miss: qs.filter(q => !isPaid(q)) }; };
  function billItem(b) {
    const k = collected(b);
    const sub = [b.scadenza ? 'scad. ' + fmtDate(b.scadenza) : '', b.tipo === 'luce' && b.modo === 'turno' && b.quote[0] ? 'paga ' + cname(b.quote[0].c) : '', k.miss.length ? `mancano ${k.miss.length} quote` : k.tot ? 'quote raccolte' : '', b.file ? '📎' : ''].filter(Boolean).join(' · ');
    return `<li class="item" data-action="b-open" data-id="${b.id}"><div class="ico">${billIco(b)}</div>
      <div class="grow"><div class="t">${esc(b.tipo === 'luce' && b.bim ? bimLabel(b.bim) : b.periodo || 'Bolletta')}${dueTag(b)}</div><div class="s">${esc(sub)}</div></div>
      <div class="a right">${b.importo != null ? eur(b.importo) : '–'}</div></li>`;
  }

  // ---------- HOME ----------
  function renderHome() {
    let html = '';
    if (!hasData()) {
      return `<div class="banner"><b>Benvenuto in ${APP}</b>Importa il file dei dati iniziali (condomini, bollette dell'acqua 2026, letture, pulizia e luce scale, acconti) oppure aggiungi i condomini a mano.
        <div class="btn-row"><button class="btn primary" data-action="import">Importa dati iniziali</button><button class="btn" data-action="cond-list">Aggiungi i condomini</button></div></div>`;
    }
    const lb = S.settings.lastBackup; const days = lb ? Math.floor((Date.now() - lb) / 864e5) : null;
    const autoOk = autoOn() && !S.settings.autoErr && S.settings.autoAt && Date.now() - S.settings.autoAt < 7 * 864e5;
    if (autoOn() && S.settings.autoErr) html += `<div class="banner warn"><b>Salvataggio automatico non riuscito</b>${esc(S.settings.autoErr)}<div class="btn-row"><button class="btn" data-action="settings">Apri le impostazioni</button></div></div>`;
    else if (days === null ? !autoOk : days >= (autoOk ? 45 : 14)) html += `<div class="banner warn"><b>${days === null ? 'Nessun backup su Drive ancora' : `Ultimo backup su Drive ${days} giorni fa`}</b>${autoOk ? 'Le copie automatiche restano sul telefono: ogni tanto salvane una anche su Drive.' : 'I dati vivono solo su questo telefono: salva un backup su Drive ogni tanto.'}
      <div class="btn-row"><button class="btn" data-action="backup">Fai il backup ora</button></div></div>`;
    // scadenze
    const due = S.bollette.filter(b => !b.pagata).sort((a, b) => (a.scadenza || '9999') < (b.scadenza || '9999') ? -1 : 1);
    html += `<div class="card"><div class="row between"><h2 style="margin:0">Scadenze</h2><button class="btn" data-action="add-bill">+ Bolletta</button></div>
      ${due.length ? `<ul class="list" style="margin-top:6px">${due.map(b => `<li class="item"><div class="ico">${billIco(b)}</div>
        <div class="grow" data-action="b-open" data-id="${b.id}"><div class="t">${esc(billLabel(b))}</div><div class="s">${b.scadenza ? 'scadenza ' + fmtDate(b.scadenza) : 'inserisci importo e scadenza'}${b.importo != null ? ' · ' + eur(b.importo) : ''}</div></div>
        <div class="right">${dueTag(b)}<div><button class="btn" style="margin-top:4px;padding:5px 10px" data-action="b-paid" data-id="${b.id}">Pagata</button></div></div></li>`).join('')}</ul>`
        : '<div class="empty">Nessuna bolletta da pagare</div>'}</div>`;
    // da incassare
    const t = todayStr();
    const miss = charges().filter(x => !isPaid(x.q) && x.date <= addDays(t, 31)).sort((a, b) => a.date < b.date ? -1 : 1);
    if (miss.length) html += `<div class="card"><h2>Soldi da ricevere · ${eur(sumBy(miss, x => x.imp))}</h2><ul class="list">${miss.map(x => `<li class="item">
        <div class="grow" data-action="${x.kind === 'pulizia' ? 'p-open' : 'b-open'}" data-id="${x.kind === 'pulizia' ? x.ref.mese : x.ref.id}"><div class="t">${esc(cname(x.c))}</div><div class="s">${esc(x.label)}${x.ref.entro ? ' · entro ' + fmtDM(x.ref.entro) : ''}</div></div>
        <div class="a">${eur(x.imp)}</div><button class="tick" data-action="q-paid" data-k="${x.kind === 'pulizia' ? 'p' : 'b'}" data-id="${x.kind === 'pulizia' ? x.ref.id : x.ref.id}" data-c="${x.c}" aria-label="Segna ricevuto">✓</button></li>`).join('')}</ul>
      <div class="tiny muted" style="margin-top:6px">Tocca ✓ quando ti danno i soldi. Le quote di chi paga con l'acconto si scalano da sole.</div></div>`;
    // questo mese
    const ym = t.slice(0, 7), pi = puliziaInfo(ym), nb = nextBimLuce(), tl = turnoLuce(nb);
    const lucePend = S.bollette.filter(b => b.tipo === 'luce' && b.importo == null && !b.pagata);
    html += `<div class="card"><h2>Scale</h2><ul class="list">
      <li class="item" data-action="p-open" data-id="${ym}"><div class="ico">🧹</div><div class="grow"><div class="t">Pulizia di ${MESI[+ym.slice(5, 7) - 1].toLowerCase()}${pi.pagato ? '<span class="st ok">pagata</span>' : ''}</div>
        <div class="s">${pi.modo === 'turno' ? 'tocca a ' + esc(cname(pi.chi)) : 'in parti uguali'} · ${passaggi(ym)} ${GIORNI_P[S.settings.giornoPulizia]}</div></div><div class="a">${eur(pi.imp)}</div></li>
      ${lucePend.map(b => `<li class="item" data-action="b-open" data-id="${b.id}"><div class="ico">💡</div><div class="grow"><div class="t">Luce ${esc(bimLabel(b.bim || ''))}<span class="st warn">importo da inserire</span></div><div class="s">${b.modo === 'turno' && b.quote[0] ? 'tocca a ' + esc(cname(b.quote[0].c)) : 'in parti uguali'}</div></div></li>`).join('')}
      <li class="item" data-action="l-new"><div class="ico">💡</div><div class="grow"><div class="t">Prossima luce: ${esc(bimLabel(nb))}</div><div class="s">${S.settings.modoLuce === 'turno' ? 'di turno ' + esc(tl?.nome || '–') : 'in parti uguali'}</div></div><span class="muted">›</span></li></ul>
      <div class="btn-row"><button class="btn" data-action="p-share" data-id="${ym}">Manda il turno su WhatsApp</button></div></div>`;
    // acconti
    for (const c of accontoC()) {
      const s = saldo(c.id);
      html += `<div class="card" data-action="tab" data-tab="acconti"><div class="muted small">Acconto di ${esc(c.nome)}</div><div class="hero num ${s < 0 ? 'neg' : ''}">${eur(s)}</div>
        <div class="small muted" style="margin-top:4px">${s < 0 ? 'Ha finito l\'acconto: deve ancora ' + eur(-s) : s < 40 ? 'Il credito sta per finire' : 'Credito ancora disponibile'} · le sue quote si scalano da sole</div></div>`;
    }
    // letture
    const ss = sessions(), last = ss[ss.length - 1];
    html += `<div class="card"><div class="row between"><h2 style="margin:0">Letture contatori</h2><button class="btn" data-action="r-new">+ Lettura</button></div>
      <div class="small muted" style="margin-top:6px">${last ? `Ultima lettura il ${fmtDate(last.data)} (${-daysTo(last.data)} giorni fa)` : 'Nessuna lettura ancora'}${last && -daysTo(last.data) > 35 ? ' · è ora di rileggere i contatori' : ''}</div></div>`;
    return html;
  }

  // ---------- ACQUA ----------
  function renderAcqua() {
    let html = seg('a-view', UI.aView, [['bollette', 'Bollette'], ['letture', 'Letture contatori']]);
    if (UI.aView === 'letture') return html + renderLetture();
    const y = UI.ay;
    const bs = S.bollette.filter(b => b.tipo === 'acqua' && (b.scadenza || b.entro || '').startsWith(String(y))).sort((a, b) => a.scadenza < b.scadenza ? 1 : -1);
    const nos = S.bollette.filter(b => b.tipo === 'acqua' && !b.scadenza && !b.entro);
    html += switcher(String(y), 'ay-prev', 'ay-next');
    html += `<div class="card"><div class="muted small">Bollette dell'acqua ${y}</div><div class="hero num">${eur(sumBy(bs, b => b.importo))}</div>
      <div class="small muted" style="margin-top:4px">${bs.length} bollette · quota fissa ${eur(sumBy(bs, b => sumBy(b.quote, q => q.fisso)))} · consumi ${eur(sumBy(bs, b => sumBy(b.quote, q => q.consumi)))}</div></div>`;
    const list = [...nos, ...bs];
    html += list.length ? `<div class="card" style="padding:4px 12px 8px"><ul class="list">${list.map(billItem).join('')}</ul></div>` : '<div class="card"><div class="empty">Nessuna bolletta. Aggiungila con il tasto +.</div></div>';
    const cs = acquaC();
    if (bs.length) {
      const per = cs.map(c => ({ c, v: sumBy(bs, b => b.quote.find(q => q.c === c.id)?.imp) }));
      html += `<div class="card"><h2>Quanto ha pagato ciascuno nel ${y}</h2>${hbars(per.map(x => ({ n: x.c.nome, vals: [x.v], txt: eur(x.v) })), ['var(--s1)'])}</div>`;
    }
    return html;
  }
  function renderLetture() {
    const ss = sessions(); const cs = acquaC();
    let html = '';
    if (!ss.length) return html + `<div class="card"><div class="empty">Nessuna lettura. Leggi i contatori e inseriscili con il tasto +: da lì l'app calcola i consumi di ciascuno e può dividere la bolletta in base ai metri cubi.</div><button class="btn primary block" data-action="r-new">Nuova lettura</button></div>`;
    const last = ss[ss.length - 1];
    html += `<div class="card"><h2>Consumi all'ultima lettura (${fmtDate(last.data)})</h2><ul class="list">${cs.map(c => {
      const d = lastDelta(c.id); const lr = lastReading(c.id);
      const days = d ? Math.max(1, -daysTo(d.from) + daysTo(d.to)) : 0;
      return `<li class="item"><div class="grow"><div class="t">${esc(c.nome)}</div><div class="s">${lr ? `contatore ${numQ(lr.v)} al ${fmtDate(lr.d)}` : 'nessuna lettura'}${d ? ` · dal ${fmtDate(d.from)}` : ''}</div></div>
        <div class="a right">${d ? numQ(d.m3) + ' m³' : '–'}${d ? `<span class="sub">${numQ(round2(d.m3 / days * 30))} m³ al mese</span>` : ''}</div></li>`;
    }).join('')}</ul>${(() => { const g = ss.filter(l => l.gen != null); if (g.length < 2) return ''; const a = g[g.length - 2], b = g[g.length - 1]; const gen = round2(b.gen - a.gen); const sum = sumBy(cs, c => consumo(c.id, a.data, b.data)?.m3); return `<div class="sumline" style="margin-top:6px"><span>Contatore generale dal ${fmtDM(a.data)} al ${fmtDM(b.data)}</span><b>${numQ(gen)} m³</b></div><div class="sumline"><span>Somma dei contatori</span><b>${numQ(sum)} m³</b></div>${Math.abs(gen - sum) > 0.5 ? `<div class="small" style="color:var(--warn)">Differenza di ${numQ(round2(gen - sum))} m³: perdita, contatore non letto o errore di lettura.</div>` : ''}`; })()}
      <button class="btn primary block" style="margin-top:10px" data-action="r-new">Nuova lettura</button></div>`;
    html += `<div class="card" style="padding:4px 12px 8px"><ul class="list">${ss.slice().reverse().map(l => `<li class="item" data-action="r-edit" data-id="${l.id}"><div class="ico">📟</div>
      <div class="grow"><div class="t">${fmtDate(l.data)}</div><div class="s">${Object.keys(l.v).length} contatori${l.gen != null ? ' · generale ' + numQ(l.gen) : ''}${l.nota ? ' · ' + esc(l.nota) : ''}</div></div><span class="muted">›</span></li>`).join('')}</ul></div>`;
    const shown = ss.slice(-6);
    html += `<div class="table-wrap" style="margin-bottom:12px"><table class="grid"><thead><tr><th>Condomino</th>${shown.map(l => `<th>${fmtDM(l.data)}<br>${l.data.slice(2, 4)}</th>`).join('')}</tr></thead><tbody>
      ${cs.map(c => `<tr><td>${esc(c.nome)}</td>${shown.map(l => `<td>${l.v[c.id] != null ? numQ(l.v[c.id]) : '–'}</td>`).join('')}</tr>`).join('')}
      ${shown.some(l => l.gen != null) ? `<tr class="tot"><td>Generale</td>${shown.map(l => `<td>${l.gen != null ? numQ(l.gen) : '–'}</td>`).join('')}</tr>` : ''}</tbody></table></div>`;
    return html;
  }

  // ---------- SCALE ----------
  function renderScale() {
    let html = seg('s-view', UI.sView, [['pulizia', 'Pulizia'], ['luce', 'Luce']]);
    const y = UI.py; html += switcher(String(y), 'py-prev', 'py-next');
    const P = palazzo();
    if (UI.sView === 'pulizia') {
      const rows = MESI.map((_, i) => ({ ym: ymKey(y, i + 1), ...puliziaInfo(ymKey(y, i + 1)) }));
      const stored = rows.filter(r => r.stored);
      html += `<div class="card"><div class="muted small">Pulizia scale ${y}</div><div class="hero num">${eur(sumBy(stored, r => r.imp))}</div>
        <div class="small muted" style="margin-top:4px">${eur(S.settings.costoPulizia)} ogni ${GIORNI[S.settings.giornoPulizia]} · ${S.settings.modoPulizia === 'turno' ? 'un condomino al mese, a turno' : 'divisa in parti uguali'} tra ${P.length} condomini</div></div>`;
      html += `<div class="card" style="padding:4px 12px 8px"><ul class="list">${rows.map(r => {
        const cur = r.ym === todayStr().slice(0, 7);
        const who = r.modo === 'turno' ? esc(cname(r.chi)) : 'in parti uguali';
        const tag = r.stored ? (r.pagato ? '<span class="st ok">pagata</span>' : '<span class="st warn">da pagare</span>') : '<span class="st">prevista</span>';
        return `<li class="item${r.stored ? '' : ' dim'}" data-action="p-open" data-id="${r.ym}"><div class="ico">${cur ? '👉' : '🧹'}</div>
          <div class="grow"><div class="t">${MESI[+r.ym.slice(5, 7) - 1]}${tag}</div><div class="s">${who} · ${passaggi(r.ym)} ${GIORNI_P[S.settings.giornoPulizia]}${r.p?.nota ? ' · ' + esc(r.p.nota) : ''}</div></div>
          <div class="a">${eur(r.imp)}</div></li>`;
      }).join('')}</ul></div>`;
      html += turniCard(P, stored.map(r => r.p), y);
      return html;
    }
    const ls = S.bollette.filter(b => b.tipo === 'luce' && (b.bim || '').startsWith(String(y))).sort((a, b) => a.bim < b.bim ? 1 : -1);
    const nb = nextBimLuce(), tl = turnoLuce(nb);
    html += `<div class="card"><div class="muted small">Luce scale ${y}</div><div class="hero num">${eur(sumBy(ls, b => b.importo))}</div>
      <div class="small muted" style="margin-top:4px">Bolletta ogni 2 mesi · ${S.settings.modoLuce === 'turno' ? 'paga un condomino a turno' : 'divisa in parti uguali'} tra ${P.length} condomini</div>
      <div class="btn-row"><button class="btn primary" data-action="l-new">+ Bolletta ${esc(bimLabel(nb))}${S.settings.modoLuce === 'turno' && tl ? ' · tocca a ' + esc(tl.nome) : ''}</button></div></div>`;
    html += ls.length ? `<div class="card" style="padding:4px 12px 8px"><ul class="list">${ls.map(billItem).join('')}</ul></div>` : '<div class="card"><div class="empty">Nessuna bolletta della luce in questo anno</div></div>';
    html += turniCard(P, ls, y);
    return html;
  }
  function turniCard(P, items, y) {
    if (!P.length) return '<div class="banner">Nessun condomino del palazzo: segnalo nella scheda del condomino (Impostazioni › Condomini).</div>';
    const rows = P.map(c => { const qs = items.flatMap(x => x.quote.filter(q => q.c === c.id && q.imp != null)); const n = items.filter(x => x.modo === 'turno' && x.quote[0]?.c === c.id).length; return { c, n, v: sumBy(qs, q => q.imp) }; });
    return `<div class="card"><h2>Chi ha pagato nel ${y}</h2>${hbars(rows.map(r => ({ n: r.c.nome, vals: [r.v], txt: [r.v ? eur(r.v) : '', r.n ? `${r.n} turn${r.n === 1 ? 'o' : 'i'}` : ''].filter(Boolean).join(' · ') || '–' })), ['var(--s3)'])}
      <div class="tiny muted" style="margin-top:6px">Ordine dei turni: ${P.map(c => esc(c.nome)).join(' → ')}. Si cambia in Impostazioni › Condomini.</div></div>`;
  }

  // ---------- ACCONTI ----------
  function renderAcconti() {
    const cs = accontoC();
    if (!cs.length) return '<div class="card"><div class="empty">Nessun condomino paga con l\'acconto. Attivalo nella sua scheda in Impostazioni › Condomini.</div></div>';
    let html = '';
    for (const c of cs) {
      const m = movimenti(c.id); const s = m.length ? m[m.length - 1].saldo : 0;
      const vers = sumBy(m.filter(x => x.acc), x => x.imp), spese = -sumBy(m.filter(x => x.ch), x => x.imp);
      html += `<div class="card"><div class="muted small">Acconto di ${esc(c.nome)}${c.nota ? ' (' + esc(c.nota) + ')' : ''}</div><div class="hero num ${s < 0 ? 'neg' : ''}">${eur(s)}</div>
        <div class="small muted" style="margin-top:4px">${s < 0 ? 'Deve ancora ' + eur(-s) : 'Credito ancora disponibile'} · versati ${eur(vers)} · spese ${eur(spese)}</div>
        <div class="btn-row"><button class="btn primary" data-action="acc-new" data-id="${c.id}">+ Acconto</button><button class="btn" data-action="acc-share" data-id="${c.id}">Estratto conto</button></div></div>
        <div class="card" style="padding:4px 12px 8px"><ul class="list">${m.slice().reverse().map(x => `<li class="item"${x.acc ? ` data-action="acc-edit" data-id="${x.acc.id}"` : x.ch ? ` data-action="${x.ch.kind === 'pulizia' ? 'p-open' : 'b-open'}" data-id="${x.ch.kind === 'pulizia' ? x.ch.ref.mese : x.ch.ref.id}"` : ''}>
          <div class="ico">${x.acc ? '💶' : x.ch.kind === 'acqua' ? '💧' : x.ch.kind === 'luce' ? '💡' : '🧹'}</div>
          <div class="grow"><div class="t">${esc(x.label)}</div><div class="s">${fmtDate(x.date)} · saldo ${eur(x.saldo)}</div></div>
          <div class="a ${x.imp > 0 ? 'pos' : ''}">${x.imp > 0 ? '+' : '−'}${eur(Math.abs(x.imp))}</div></li>`).join('') || '<div class="empty">Nessun movimento</div>'}</ul></div>`;
    }
    return html + '<div class="tiny muted" style="margin:0 4px 12px">Le quote di acqua, luce e pulizia di chi paga con l\'acconto si scalano da sole. Per correggere il saldo aggiungi un acconto con importo negativo (rettifica).</div>';
  }

  // ---------- GRAFICI ----------
  function hbars(rows, colors) {
    const max = Math.max(0, ...rows.map(r => r.vals.reduce((a, b) => a + Math.max(0, b), 0)));
    return rows.map(r => `<div class="hb"><div class="n">${esc(r.n)}</div><div class="bar">${r.vals.map((v, j) => v > 0 && max > 0 ? `<i style="width:${(v / max * 100).toFixed(1)}%;background:${colors[j]}"></i>` : '').join('')}</div><div class="v">${r.txt}</div></div>`).join('');
  }
  function niceMax(v) { if (v <= 0) return 10; const p = Math.pow(10, Math.floor(Math.log10(v))); const n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; }
  function topRounded(x, y, w, h, r) { if (h <= 0) return ''; r = Math.min(r, h, w / 2); return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`; }
  function barsSvg(key, stacks, colors, labels, aria, tipFn) {
    UI.tips[key] = tipFn;
    const W = 340, H = 180, L = 34, R = 6, T = 10, B = 22, n = Math.max(1, stacks.length);
    const max = niceMax(Math.max(0, ...stacks.map(s => s.reduce((a, b) => a + Math.max(0, b), 0))));
    const pw = W - L - R, ph = H - T - B, gw = pw / n, bw = Math.min(22, gw - 6);
    let s = `<div class="chart-box" data-chart="${key}"><svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${esc(aria)}"><g class="axis">`;
    for (let k = 0; k <= 4; k++) { const yy = T + ph - ph * k / 4; s += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}"/><text x="${L - 4}" y="${yy + 3}" text-anchor="end">${compact(max * k / 4)}</text>`; }
    const every = Math.ceil(n / 8);
    labels.forEach((t, i) => { if (i % every === 0) s += `<text x="${L + gw * i + gw / 2}" y="${H - 6}" text-anchor="middle">${esc(t)}</text>`; });
    s += '</g>';
    stacks.forEach((st, i) => {
      const gx = L + gw * i; let base = T + ph;
      st.forEach((v, j) => {
        const h = Math.max(0, v) / max * ph; if (h <= 0) return;
        const top = !st.slice(j + 1).some(x => x > 0);
        s += top ? `<path d="${topRounded(gx + (gw - bw) / 2, base - h, bw, h, 3)}" fill="${colors[j]}"/>` : `<rect x="${gx + (gw - bw) / 2}" y="${base - h}" width="${bw}" height="${h}" fill="${colors[j]}"/>`;
        base -= h + (h > 2 ? 1 : 0);
      });
      s += `<rect class="hit" data-i="${i}" x="${gx}" y="${T}" width="${gw}" height="${ph}" fill="transparent"/>`;
    });
    return s + '</svg></div>';
  }
  function bindCharts() {
    $$('.chart-box[data-chart]').forEach(box => {
      const fn = UI.tips[box.dataset.chart]; if (!fn) return;
      const show = ev => {
        const r = ev.target.closest('rect.hit'); if (!r) return;
        const tip = box.querySelector('.tip') || box.appendChild(Object.assign(document.createElement('div'), { className: 'tip' }));
        tip.innerHTML = fn(+r.dataset.i);
        const bb = box.getBoundingClientRect(), rb = r.getBoundingClientRect();
        tip.style.left = Math.max(80, Math.min(bb.width - 80, rb.left - bb.left + rb.width / 2)) + 'px'; tip.style.top = '30px';
        box.querySelectorAll('rect.hit').forEach(h => h.setAttribute('fill', h === r ? 'rgba(127,127,127,.12)' : 'transparent'));
      };
      box.addEventListener('pointermove', show); box.addEventListener('pointerdown', show);
      box.addEventListener('pointerleave', () => { box.querySelector('.tip')?.remove(); box.querySelectorAll('rect.hit').forEach(h => h.setAttribute('fill', 'transparent')); });
    });
  }
  function renderGrafici() {
    const y = UI.gy, cs = acquaC(), ss = sessions();
    let html = switcher(String(y), 'gy-prev', 'gy-next');
    // consumi per condomino
    const per = UI.gPer;
    const rows = cs.map(c => {
      const d = per === 'ultima' ? lastDelta(c.id) : per === 'tutto' ? (r => r.length > 1 ? { m3: round2(r[r.length - 1].v - r[0].v), from: r[0].d, to: r[r.length - 1].d } : null)(readingsOf(c.id)) : consumo(c.id, `${y}-01-01`, `${y}-12-31`);
      return { c, d };
    });
    html += `<div class="card"><h2>Consumi d'acqua per condomino (m³)</h2>${seg('g-per', per, [['anno', String(y)], ['ultima', 'Ultima lettura'], ['tutto', 'Tutto']])}
      ${rows.some(r => r.d) ? hbars(rows.map(r => ({ n: r.c.nome, vals: [r.d?.m3 || 0], txt: r.d ? numQ(r.d.m3) + ' m³' : '–' })), ['var(--s1)']) : '<div class="empty">Servono almeno due letture per condomino nel periodo</div>'}
      <div class="tiny muted" style="margin-top:6px">Differenza tra le letture dei contatori${per === 'anno' ? ` fatte nel ${y} (o subito prima)` : ''}.</div></div>`;
    // andamento per lettura
    if (ss.length > 1) {
      const pts = ss.slice(1).map((l, i) => {
        const prev = ss[i];
        const tot = sumBy(cs, c => { if (l.v[c.id] == null) return 0; const r = readingsOf(c.id).filter(x => x.d < l.data); return r.length ? l.v[c.id] - r[r.length - 1].v : 0; });
        return { l, tot, gen: l.gen != null && prev.gen != null ? round2(l.gen - prev.gen) : null };
      }).slice(-12);
      html += `<div class="card"><h2>Andamento: m³ tra una lettura e l'altra</h2>${barsSvg('and', pts.map(p => [p.tot]), ['var(--s1)'], pts.map(p => fmtDM(p.l.data)), 'Consumi tra le letture', i => `${fmtDate(pts[i].l.data)}<br>Contatori: <b>${numQ(pts[i].tot)} m³</b>${pts[i].gen != null ? `<br>Generale: <b>${numQ(pts[i].gen)} m³</b>` : ''}`)}</div>`;
    }
    // bollette dell'acqua
    const bs = S.bollette.filter(b => b.tipo === 'acqua' && b.scadenza).sort((a, b) => a.scadenza < b.scadenza ? -1 : 1).slice(-10);
    if (bs.length) {
      html += `<div class="card"><h2>Bollette dell'acqua</h2>${barsSvg('bol', bs.map(b => [sumBy(b.quote, q => q.fisso), sumBy(b.quote, q => q.consumi)]), ['var(--s8)', 'var(--s1)'], bs.map(b => MESI_B[+b.scadenza.slice(5, 7) - 1] + b.scadenza.slice(2, 4)), 'Bollette dell\'acqua',
        i => `${esc(bs[i].periodo)}<br>Scadenza ${fmtDate(bs[i].scadenza)}<br>Fisso: <b>${eur(sumBy(bs[i].quote, q => q.fisso))}</b><br>Consumi: <b>${eur(sumBy(bs[i].quote, q => q.consumi))}</b>`)}
        <div class="legend-inline"><span style="--c:var(--s8)">Quota fissa</span><span style="--c:var(--s1)">Consumi</span></div></div>`;
    }
    // spese per condomino nell'anno
    const ch = charges().filter(x => x.date.startsWith(String(y)));
    const all = S.condomini.filter(c => c.attivo || ch.some(x => x.c === c.id));
    const sp = all.map(c => { const mine = ch.filter(x => x.c === c.id); const v = k => sumBy(mine.filter(x => x.kind === k), x => x.imp); return { c, a: v('acqua'), l: v('luce'), p: v('pulizia') }; });
    html += `<div class="card"><h2>Spese ${y} per condomino</h2>${sp.some(r => r.a + r.l + r.p) ? hbars(sp.map(r => ({ n: r.c.nome, vals: [r.a, r.l, r.p], txt: eur(r.a + r.l + r.p) })), ['var(--s1)', 'var(--s4)', 'var(--s3)']) : '<div class="empty">Nessuna spesa nel ' + y + '</div>'}
      <div class="legend-inline"><span style="--c:var(--s1)">Acqua</span><span style="--c:var(--s4)">Luce</span><span style="--c:var(--s3)">Pulizia</span></div></div>`;
    return html;
  }

  // ---------- allegati nella scheda ----------
  function attHtml(f) {
    return f ? `<div class="att"><span class="ico">${/pdf/.test(f.type) ? '📄' : '🖼️'}</span><div class="grow"><div class="t">${esc(f.name)}</div><div class="s">${kb(f.size || 0)}</div></div>
      <button class="btn" data-action="att-open">Apri</button><button class="icon-btn" data-action="att-del" aria-label="Togli allegato">✕</button></div><div id="att-prev"></div>`
      : '<button class="btn block" data-action="att-add">📎 Allega la bolletta (PDF o foto)</button>';
  }
  const refreshAtt = () => { const el = $('#att-box'); if (el) el.innerHTML = attHtml(sheetCtx.draft.file); };
  attInput.addEventListener('change', async () => {
    const f = attInput.files[0]; attInput.value = ''; if (!f || !sheetCtx?.draft) return;
    if (f.size > 25 * 1048576) { toast('File troppo grande (massimo 25 MB)'); return; }
    const id = 'f-' + uid();
    try { await IDB.put(id, { blob: f, name: f.name, type: f.type }); } catch (e) { toast('Allegato non salvato: ' + (e?.message || e)); return; }
    sheetCtx.draft.file = { id, name: f.name || 'bolletta', type: f.type || '', size: f.size }; refreshAtt(); toast('Bolletta allegata: ricordati di salvare');
  });
  async function openAtt(file) {
    let rec; try { rec = await IDB.get(file.id); } catch (e) { rec = null; }
    if (!rec) { toast('File non trovato sul telefono'); return; }
    const blob = rec.blob instanceof Blob ? rec.blob : new Blob([rec.blob], { type: file.type });
    if (/^image\//.test(file.type)) { const el = $('#att-prev'); if (el) { el.innerHTML = `<img class="att-img" alt="Bolletta" src="${URL.createObjectURL(blob)}">`; return; } }
    if (NATIVE) { await shareOrDownload(blob, file.name, 'Bolletta'); return; }
    const u = URL.createObjectURL(blob); const w = window.open(u, '_blank'); if (!w) download(blob, file.name);
  }

  // ---------- bolletta dell'acqua ----------
  function suggestPeriodo() {
    // il bimestre dopo il periodo più recente già inserito (es. "Set-Ott 2026" → "Nov-Dic 2026")
    let end = -1;
    for (const x of S.bollette) if (x.tipo === 'acqua') { const m = /([A-Z][a-z]{2})-([A-Z][a-z]{2}) (\d{4})/.exec(x.periodo || ''); const i = m ? MESI_B.indexOf(m[2]) : -1; if (i >= 0) end = Math.max(end, +m[3] * 12 + i); }
    if (end < 0) return '';
    const m1 = (end + 1) % 12, m2 = (end + 2) % 12, y2 = Math.floor((end + 2) / 12);
    return `${MESI_B[m1]}-${MESI_B[m2]} ${y2}`;
  }
  function editAcqua(b, preset) {
    const isNew = !b || !!preset?.copy;
    const d = preset?.copy ? preset.copy : b ? clone(b) : { id: 'b-' + uid(), tipo: 'acqua', modo: 'riparto', periodo: suggestPeriodo(), scadenza: '', entro: '', importo: null, pagata: false, nota: '', file: null, quote: [] };
    d.fisso = d.fisso ?? (d.quote.find(q => q.fisso)?.fisso ?? S.settings.fissoAcqua);
    d.metodo = d.metodo || S.settings.metodoAcqua; d.arrot = d.arrot ?? S.settings.arrot;
    const ss = sessions(); if (!d.dal && ss.length > 1) { d.dal = ss[ss.length - 2].data; d.al = ss[ss.length - 1].data; }
    // righe: tutti i condomini dell'acqua, più chi c'era già nella bolletta
    const ids = [...new Set([...d.quote.map(q => q.c), ...(isNew ? acquaC().map(c => c.id) : [])])];
    d.quote = ids.map(id => d.quote.find(q => q.c === id) || { c: id, fisso: 0, consumi: 0, imp: 0, pagato: false });
    const sOpt = cur => ss.map(l => `<option value="${l.data}" ${l.data === cur ? 'selected' : ''}>${fmtDate(l.data)}</option>`).join('');
    const pers = [...new Set(S.bollette.filter(x => x.tipo === 'acqua').map(x => x.periodo).filter(Boolean))].slice(-8);
    const html = `<div class="sheet-h"><h2>${isNew ? 'Nuova bolletta acqua' : 'Bolletta acqua'}</h2><button class="icon-btn" data-action="close" aria-label="Chiudi">✕</button></div>
      <input class="amount-inp" id="b-imp" inputmode="decimal" autocomplete="off" placeholder="Importo bolletta" value="${d.importo != null ? num2(d.importo) : ''}" aria-label="Importo della bolletta">
      <label class="fld"><span>Periodo</span><input class="inp" id="b-per" list="b-pers" placeholder="Es. Nov-Dic 2026 oppure Mag-Ago 2026 · 2a rata" value="${esc(d.periodo)}"></label><datalist id="b-pers">${pers.map(p => `<option value="${esc(p)}">`).join('')}</datalist>
      <div class="two"><label class="fld"><span>Scadenza</span><input class="inp" type="date" id="b-scad" value="${d.scadenza}"></label><label class="fld"><span>Soldi entro il</span><input class="inp" type="date" id="b-entro" value="${d.entro}"></label></div>
      <label class="check"><input type="checkbox" id="b-pag" ${d.pagata ? 'checked' : ''}> Bolletta già pagata</label>
      <div id="att-box">${attHtml(d.file)}</div>
      <div class="sec-t">Divisione tra i condomini</div>
      <div class="seg" id="r-met">${[['perc', 'Percentuali'], ['letture', 'Letture'], ['fisso', 'In parti uguali']].map(([v, l]) => `<button class="${d.metodo === v ? 'on' : ''}" data-action="r-met" data-v="${v}">${l}</button>`).join('')}</div>
      <div id="r-let" ${d.metodo === 'letture' ? '' : 'hidden'}>${ss.length > 1 ? `<div class="two"><label class="fld"><span>Consumi dalla lettura del</span><select class="inp" id="r-dal">${sOpt(d.dal)}</select></label><label class="fld"><span>alla lettura del</span><select class="inp" id="r-al">${sOpt(d.al)}</select></label></div>` : '<div class="small muted" style="margin-bottom:10px">Servono almeno due letture dei contatori (sezione Acqua › Letture).</div>'}</div>
      <div class="two"><label class="fld" id="r-fisso-f" ${d.metodo === 'fisso' ? 'hidden' : ''}><span>Quota fissa a testa (€)</span><input class="inp" id="r-fisso" inputmode="decimal" value="${num2(d.fisso)}"></label>
        <label class="fld"><span>Arrotonda le quote</span><select class="inp" id="r-arr">${[[5, 'a 5 €'], [1, 'a 1 €'], [0, 'ai centesimi']].map(([v, l]) => `<option value="${v}" ${+d.arrot === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
      <div class="table-wrap" style="max-height:none"><table class="grid rip"><thead><tr><th>Condomino</th><th>Fisso</th><th>Consumi</th><th>Totale</th><th>Pagato</th></tr></thead><tbody id="r-rows"></tbody></table></div>
      <div id="r-sum"></div>
      <div class="btn-row"><button class="btn" data-action="r-calc">Rifai la divisione</button><button class="btn" data-action="b-avviso">Avviso (immagine)</button><button class="btn" data-action="b-testo">Avviso (testo)</button>${b && !preset?.copy ? '<button class="btn" data-action="b-dup">Rata successiva</button>' : ''}</div>
      <label class="fld" style="margin-top:12px"><span>Nota</span><input class="inp" id="b-nota" value="${esc(d.nota)}"></label>
      <div class="sheet-actions">${!isNew ? '<button class="btn danger" data-action="b-del">Elimina</button>' : ''}<button class="btn primary" data-action="b-save">Salva</button></div>`;
    openSheet(html, { kind: 'acqua', draft: d, isNew, manual: !isNew || !!preset?.copy, entroTouched: !!d.entro && d.entro !== (d.scadenza ? addDays(d.scadenza, -S.settings.giorniConsegna) : '') }, true);
    renderRip();
    if (isNew && !preset?.copy) setTimeout(() => $('#b-imp')?.focus(), 60);
  }
  function renderRip() {
    const d = sheetCtx.draft; const el = $('#r-rows'); if (!el) return;
    el.innerHTML = d.quote.map((q, i) => { const c = cond(q.c); const m3 = d.metodo === 'letture' ? consumo(q.c, d.dal, d.al)?.m3 : null;
      return `<tr><td>${esc(cname(q.c))}${d.metodo === 'letture' ? `<span class="m3">${m3 != null ? numQ(m3) + ' m³' : 'nessuna lettura'}</span>` : d.metodo === 'perc' ? `<span class="m3">${numQ(c?.perc)}% consumi</span>` : ''}</td>
        <td><input class="ci" data-i="${i}" data-k="fisso" inputmode="decimal" value="${num2(q.fisso)}"></td><td><input class="ci" data-i="${i}" data-k="consumi" inputmode="decimal" value="${num2(q.consumi)}"></td>
        <td class="tq" data-i="${i}"><b>${num2(q.imp)}</b></td><td class="c">${isAcc(q.c) ? '<span class="tiny muted">acconto</span>' : `<input type="checkbox" class="cp" data-i="${i}" ${q.pagato ? 'checked' : ''} aria-label="Soldi ricevuti">`}</td></tr>`;
    }).join('');
    updRipSum();
  }
  function updRipSum() {
    const d = sheetCtx.draft; const el = $('#r-sum'); if (!el) return;
    const tot = sumBy(d.quote, q => q.imp), imp = parseAmount($('#b-imp').value), got = sumBy(d.quote.filter(isPaid), q => q.imp);
    const diff = isNaN(imp) ? null : round2(tot - imp);
    el.innerHTML = `<div class="sumline"><span>Totale quote</span><b>${eur(tot)}</b></div>
      ${diff != null ? `<div class="sumline"><span>${diff >= 0 ? 'Avanzo rispetto alla bolletta' : 'Mancano rispetto alla bolletta'}</span><b class="${diff < 0 ? 'neg' : ''}">${eur(Math.abs(diff))}</b></div>` : ''}
      <div class="sumline"><span>Soldi già ricevuti</span><b>${eur(got)}</b></div>
      ${sheetCtx.manual ? '<div class="tiny muted">Quote scritte a mano: tocca "Rifai la divisione" per ricalcolarle.</div>' : ''}`;
  }
  function readRipParams() {
    const d = sheetCtx.draft;
    d.fisso = parseAmount($('#r-fisso').value) || 0; d.arrot = +$('#r-arr').value;
    if ($('#r-dal')) { d.dal = $('#r-dal').value; d.al = $('#r-al').value; }
  }
  function recalcRip(force) {
    const d = sheetCtx.draft; readRipParams();
    if (!force && sheetCtx.manual) { updRipSum(); return; }
    const imp = parseAmount($('#b-imp').value);
    if (!(imp > 0)) { if (force) toast('Scrivi prima l\'importo della bolletta'); updRipSum(); return; }
    if (d.metodo === 'letture' && !(d.dal < d.al)) { if (force) toast('Scegli due letture diverse (la prima più vecchia)'); return; }
    const r = riparto({ importo: imp, fisso: d.fisso, metodo: d.metodo, arrot: d.arrot, dal: d.dal, al: d.al });
    const paid = new Map(d.quote.map(q => [q.c, q.pagato]));
    const extra = d.quote.filter(q => !r.rows.some(x => x.c === q.c)).map(q => ({ ...q, fisso: 0, consumi: 0, imp: 0 }));
    d.quote = [...r.rows.map(x => ({ c: x.c, fisso: x.fisso, consumi: x.consumi, imp: x.imp, pagato: !!paid.get(x.c) })), ...extra];
    sheetCtx.manual = false; renderRip();
    if (force && r.rows.length && r.tot - imp >= 0.01) toast(`Quote arrotondate: raccogli ${eur(r.tot)} per una bolletta di ${eur(imp)}`);
  }
  function readAcqua() {
    const d = sheetCtx.draft;
    const imp = parseAmount($('#b-imp').value); if (!(imp > 0)) { toast('Scrivi l\'importo della bolletta'); $('#b-imp').focus(); return null; }
    const scad = $('#b-scad').value, entro = $('#b-entro').value;
    readRipParams();
    return { ...d, importo: imp, periodo: $('#b-per').value.trim(), scadenza: scad, entro, pagata: $('#b-pag').checked, nota: $('#b-nota').value.trim(), quote: d.quote.map(q => ({ ...q })) };
  }
  function saveAcqua() {
    const x = readAcqua(); if (!x) return;
    if (!x.periodo) { toast('Scrivi il periodo (es. Nov-Dic 2026)'); $('#b-per').focus(); return; }
    if (!x.quote.some(q => q.imp > 0)) { toast('Dividi la bolletta tra i condomini (tasto "Rifai la divisione")'); return; }
    const keep = { id: x.id, tipo: 'acqua', modo: 'riparto', periodo: x.periodo, scadenza: x.scadenza, entro: x.entro, importo: x.importo, pagata: x.pagata, nota: x.nota, file: x.file, quote: x.quote.filter(q => q.imp > 0 || cond(q.c)?.acqua), fisso: x.fisso, metodo: x.metodo, arrot: x.arrot, dal: x.dal, al: x.al, ts: x.ts || Date.now() };
    const i = S.bollette.findIndex(b => b.id === x.id); if (i >= 0) S.bollette[i] = keep; else S.bollette.push(keep);
    S.settings.metodoAcqua = x.metodo; if (x.metodo !== 'fisso') S.settings.fissoAcqua = x.fisso; S.settings.arrot = x.arrot;
    if (x.scadenza) UI.ay = +x.scadenza.slice(0, 4);
    save(); closeSheet(); render(); sweepFiles();
    toast(i >= 0 ? 'Bolletta aggiornata' : `Bolletta salvata${x.scadenza ? ': ti avviso prima della scadenza' : ''}`);
  }
  function dupAcqua() {
    const x = readAcqua(); if (!x) return;
    const m = /(\d+)a rata/.exec(x.periodo);
    const periodo = m ? x.periodo.replace(/(\d+)a rata/, `${+m[1] + 1}a rata`) : x.periodo + ' · 2a rata';
    const mv = s => s ? (d => { const [y, mo] = addMonth(+s.slice(0, 4), +s.slice(5, 7), 1); const last = new Date(y, mo, 0).getDate(); return `${y}-${pad(mo)}-${pad(Math.min(+s.slice(8, 10), last))}`; })() : '';
    const copy = { ...x, id: 'b-' + uid(), periodo, scadenza: mv(x.scadenza), entro: mv(x.entro), pagata: false, file: null, ts: Date.now(), quote: x.quote.map(q => ({ ...q, pagato: false })) };
    editAcqua(null, { copy }); toast('Rata successiva: controlla importo e scadenza, poi salva');
  }

  // ---------- turno o parti uguali (luce e pulizia) ----------
  function payerHtml(modo, quote, sug) {
    const P = palazzo(); const cur = modo === 'turno' ? (quote[0]?.c || sug?.id) : null;
    const extra = quote.filter(q => !P.some(c => c.id === q.c)).map(q => cond(q.c)).filter(Boolean);
    return `<div class="sec-t">Chi paga</div><div class="seg" id="py-modo"><button class="${modo === 'turno' ? 'on' : ''}" data-action="py-modo" data-v="turno">A turno</button><button class="${modo === 'parti' ? 'on' : ''}" data-action="py-modo" data-v="parti">In parti uguali</button></div>
      <div id="py-turno" ${modo === 'turno' ? '' : 'hidden'}><div class="chips">${[...P, ...extra].map(c => `<button class="chip ${c.id === cur ? 'on' : ''}" data-action="py-chi" data-id="${c.id}">${esc(c.nome)}${sug && c.id === sug.id ? ' · di turno' : ''}</button>`).join('')}</div>
        <label class="check" id="py-pag-f"><input type="checkbox" id="py-pag" ${quote[0]?.pagato ? 'checked' : ''}> Ha pagato</label><div class="tiny muted" id="py-acc"></div></div>
      <div id="py-parti" ${modo === 'parti' ? '' : 'hidden'}><ul class="list">${P.map(c => { const q = quote.find(x => x.c === c.id); return `<li class="item"><div class="grow"><div class="t">${esc(c.nome)}</div></div><div class="a" data-pq="${c.id}"></div>${c.acconto ? '<span class="tiny muted">acconto</span>' : `<input type="checkbox" class="py-pp" data-id="${c.id}" ${q?.pagato ? 'checked' : ''} aria-label="Ha pagato" style="width:22px;height:22px">`}</li>`; }).join('')}</ul></div>`;
  }
  function updPayer(importo) {
    const P = palazzo(); const parts = splitEqual(importo > 0 ? importo : 0, P.map(c => c.id));
    P.forEach((c, i) => { const el = document.querySelector(`[data-pq="${c.id}"]`); if (el) el.textContent = importo > 0 ? eur(parts[i]) : '–'; });
    const chi = $('#py-turno .chip.on')?.dataset.id; const acc = chi && isAcc(chi);
    if ($('#py-pag-f')) $('#py-pag-f').hidden = !!acc; if ($('#py-acc')) $('#py-acc').textContent = acc ? `${cname(chi)} paga con l'acconto: la quota si scala da sola.` : '';
  }
  function readPayer(importo) {
    const modo = $('#py-modo .on')?.dataset.v || 'turno';
    if (modo === 'turno') { const chi = $('#py-turno .chip.on')?.dataset.id; if (!chi) { toast('Scegli chi paga'); return null; } return { modo, quote: [{ c: chi, imp: importo, pagato: $('#py-pag').checked }] }; }
    const P = palazzo(); if (!P.length) { toast('Nessun condomino del palazzo'); return null; }
    const parts = importo != null ? splitEqual(importo, P.map(c => c.id)) : P.map(() => null);
    return { modo, quote: P.map((c, i) => ({ c: c.id, imp: parts[i], pagato: !!document.querySelector(`.py-pp[data-id="${c.id}"]`)?.checked })) };
  }

  // ---------- bolletta della luce ----------
  function editLuce(b, preset = {}) {
    const isNew = !b;
    const d = b ? clone(b) : { id: 'b-' + uid(), tipo: 'luce', bim: preset.bim || nextBimLuce(), importo: null, scadenza: '', entro: '', pagata: false, nota: '', file: null, modo: S.settings.modoLuce, quote: [] };
    const sug = turnoLuce(d.bim);
    const y0 = +todayStr().slice(0, 4); const bims = []; for (let y = y0 - 2; y <= y0 + 1; y++) for (let m = 1; m <= 11; m += 2) bims.push(ymKey(y, m));
    if (!bims.includes(d.bim)) bims.unshift(d.bim);
    const html = `<div class="sheet-h"><h2>${isNew ? 'Nuova bolletta luce scale' : 'Bolletta luce scale'}</h2><button class="icon-btn" data-action="close" aria-label="Chiudi">✕</button></div>
      <input class="amount-inp" id="l-imp" inputmode="decimal" autocomplete="off" placeholder="Importo bolletta" value="${d.importo != null ? num2(d.importo) : ''}" aria-label="Importo della bolletta">
      <label class="fld"><span>Bimestre</span><select class="inp" id="l-bim">${bims.map(v => `<option value="${v}" ${v === d.bim ? 'selected' : ''}>${bimLabel(v)}</option>`).join('')}</select></label>
      <label class="fld"><span>Scadenza</span><input class="inp" type="date" id="l-scad" value="${d.scadenza}"></label>
      <label class="check"><input type="checkbox" id="l-pag" ${d.pagata ? 'checked' : ''}> Bolletta già pagata</label>
      <div id="att-box">${attHtml(d.file)}</div>
      ${payerHtml(d.modo, d.quote, sug)}
      <label class="fld" style="margin-top:12px"><span>Nota</span><input class="inp" id="l-nota" value="${esc(d.nota)}"></label>
      <div class="btn-row"><button class="btn" data-action="l-share">Manda su WhatsApp</button></div>
      <div class="sheet-actions">${isNew ? '' : '<button class="btn danger" data-action="b-del">Elimina</button>'}<button class="btn primary" data-action="l-save">Salva</button></div>`;
    openSheet(html, { kind: 'luce', draft: d, isNew }, true);
    updPayer(d.importo);
  }
  function readLuce() {
    const d = sheetCtx.draft; const v = $('#l-imp').value.trim(); const imp = v ? parseAmount(v) : null;
    if (v && !(imp >= 0)) { toast('Importo non valido'); return null; }
    const p = readPayer(imp); if (!p) return null;
    return { ...d, importo: imp, bim: $('#l-bim').value, periodo: bimLabel($('#l-bim').value), scadenza: $('#l-scad').value, pagata: $('#l-pag').checked, nota: $('#l-nota').value.trim(), ...p };
  }
  function saveLuce() {
    const x = readLuce(); if (!x) return;
    if (x.importo == null && !confirm('Salvare senza importo? Potrai aggiungerlo quando arriva la bolletta.')) return;
    const i = S.bollette.findIndex(b => b.id === x.id); x.ts = x.ts || Date.now(); if (i >= 0) S.bollette[i] = x; else S.bollette.push(x);
    S.settings.modoLuce = x.modo; UI.py = +x.bim.slice(0, 4);
    save(); closeSheet(); render(); sweepFiles(); toast(i >= 0 ? 'Bolletta aggiornata' : 'Bolletta della luce salvata');
  }

  // ---------- pulizia scale ----------
  function editPulizia(ym) {
    const p = S.pulizie.find(x => x.mese === ym); const isNew = !p;
    const d = p ? clone(p) : { id: 'p-' + uid(), mese: ym, importo: costoMese(ym), modo: S.settings.modoPulizia, quote: [], nota: '' };
    const sug = turnoPulizia(ym);
    const html = `<div class="sheet-h"><h2>Pulizia scale · ${meseLabel(ym)}</h2><button class="icon-btn" data-action="close" aria-label="Chiudi">✕</button></div>
      <input class="amount-inp" id="p-imp" inputmode="decimal" autocomplete="off" value="${num2(d.importo)}" aria-label="Importo">
      <div class="small muted" style="margin:-8px 0 8px;text-align:center">${passaggi(ym)} ${GIORNI_P[S.settings.giornoPulizia]} × ${eur(S.settings.costoPulizia)} = ${eur(costoMese(ym))}</div>
      ${payerHtml(d.modo, d.quote, sug)}
      <label class="fld" style="margin-top:12px"><span>Nota</span><input class="inp" id="p-nota" value="${esc(d.nota)}"></label>
      <div class="btn-row"><button class="btn" data-action="p-share" data-id="${ym}">Manda su WhatsApp</button></div>
      <div class="sheet-actions">${isNew ? '' : '<button class="btn danger" data-action="p-del">Elimina</button>'}<button class="btn primary" data-action="p-save">Salva</button></div>`;
    openSheet(html, { kind: 'pulizia', draft: d, isNew });
    updPayer(d.importo);
  }
  function savePulizia() {
    const d = sheetCtx.draft; const imp = parseAmount($('#p-imp').value); if (!(imp >= 0)) { toast('Importo non valido'); return; }
    const p = readPayer(imp); if (!p) return;
    const x = { id: d.id, mese: d.mese, importo: imp, nota: $('#p-nota').value.trim(), ...p };
    const i = S.pulizie.findIndex(q => q.mese === d.mese); if (i >= 0) S.pulizie[i] = x; else S.pulizie.push(x);
    S.settings.modoPulizia = x.modo;
    save(); closeSheet(); render(); toast('Pulizia di ' + meseLabel(d.mese).toLowerCase() + ' salvata');
  }
  function puliziaText(ym) {
    const i = puliziaInfo(ym); const m = meseLabel(ym).toLowerCase();
    const calc = `${passaggi(ym)} ${GIORNI_P[S.settings.giornoPulizia]} × ${eur(S.settings.costoPulizia)}`;
    if (i.modo === 'turno') return `*Pulizia scale di ${m}*\nQuesto mese tocca a *${cname(i.chi)}*: ${eur(i.imp)} (${calc}).`;
    const P = palazzo(); const parts = splitEqual(i.imp, P.map(c => c.id));
    return `*Pulizia scale di ${m}*\nTotale ${eur(i.imp)} (${calc}), diviso in parti uguali:\n${P.map((c, k) => `• ${c.nome}: ${eur(parts[k])}`).join('\n')}`;
  }
  function luceText(b) {
    const base = `*Luce scale ${bimLabel(b.bim)}*${b.importo != null ? `\nBolletta di ${eur(b.importo)}` : ''}${b.scadenza ? ` con scadenza ${fmtDate(b.scadenza)}` : ''}`;
    if (b.modo === 'turno') return `${base}\nQuesta volta tocca a *${cname(b.quote[0]?.c)}*.`;
    return `${base}, divisa in parti uguali:\n${b.quote.map(q => `• ${cname(q.c)}: ${q.imp != null ? eur(q.imp) : '–'}`).join('\n')}`;
  }

  // ---------- letture ----------
  function editLettura(l) {
    const isNew = !l; const d = l ? clone(l) : { id: 'r-' + uid(), data: todayStr(), v: {}, gen: null, nota: '' };
    const cs = acquaC(); const extra = Object.keys(d.v).filter(id => !cs.some(c => c.id === id)).map(cond).filter(Boolean);
    const prevOf = (cid, date) => { const r = readingsOf(cid).filter(x => x.d < date); return r.length ? r[r.length - 1] : null; };
    const prevGen = date => { const g = sessions().filter(x => x.gen != null && x.data < date); return g.length ? g[g.length - 1] : null; };
    const html = `<div class="sheet-h"><h2>${isNew ? 'Nuova lettura contatori' : 'Lettura del ' + fmtDate(d.data)}</h2><button class="icon-btn" data-action="close" aria-label="Chiudi">✕</button></div>
      <label class="fld"><span>Data della lettura</span><input class="inp" type="date" id="r-data" value="${d.data}"></label>
      <div class="small muted" style="margin-bottom:6px">Scrivi i numeri neri del contatore (metri cubi). Lascia vuoto chi non hai letto.</div>
      <div>${[...cs, ...extra].map(c => { const p = prevOf(c.id, d.data); return `<div class="reading"><div><div class="t">${esc(c.nome)}</div><div class="s" data-rd="${c.id}">${p ? `prima: ${numQ(p.v)} il ${fmtDate(p.d)}` : 'prima lettura'}</div></div>
        <input class="inp rv" data-id="${c.id}" inputmode="decimal" autocomplete="off" placeholder="${p ? numQ(p.v) : 'm³'}" value="${d.v[c.id] != null ? numQ(d.v[c.id]) : ''}"></div>`; }).join('')}
        ${(() => { const p = prevGen(d.data); return `<div class="reading"><div><div class="t">Contatore generale</div><div class="s" data-rd="gen">${p ? `prima: ${numQ(p.gen)} il ${fmtDate(p.data)}` : 'facoltativo: serve a scoprire perdite'}</div></div><input class="inp rv" data-id="gen" inputmode="decimal" autocomplete="off" value="${d.gen != null ? numQ(d.gen) : ''}"></div>`; })()}</div>
      <label class="fld" style="margin-top:12px"><span>Nota</span><input class="inp" id="r-nota" value="${esc(d.nota)}"></label>
      <div class="sheet-actions">${isNew ? '' : '<button class="btn danger" data-action="r-del">Elimina</button>'}<button class="btn primary" data-action="r-save">Salva</button></div>`;
    openSheet(html, { kind: 'lettura', draft: d, isNew, prevOf, prevGen }, true);
    updLettura();
  }
  function updLettura() {
    const ctx = sheetCtx; const date = $('#r-data').value || todayStr();
    $$('.rv').forEach(inp => {
      const id = inp.dataset.id, el = document.querySelector(`[data-rd="${id}"]`); if (!el) return;
      const p = id === 'gen' ? (g => g && { v: g.gen, d: g.data })(ctx.prevGen(date)) : ctx.prevOf(id, date); const v = parseAmount(inp.value);
      el.innerHTML = p ? `prima: ${numQ(p.v)} il ${fmtDate(p.d)}${!isNaN(v) ? ` · <b class="${v < p.v ? 'neg' : ''}">${v < p.v ? 'più basso della volta prima?' : '+' + numQ(round2(v - p.v)) + ' m³'}</b>` : ''}` : (id === 'gen' ? 'facoltativo: serve a scoprire perdite' : 'prima lettura');
    });
  }
  function saveLettura() {
    const d = sheetCtx.draft; const data = $('#r-data').value; if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) { toast('Data non valida'); return; }
    const v = {}; let gen = null, bad = '';
    $$('.rv').forEach(inp => { const t = inp.value.trim(); if (!t) return; const n = parseAmount(t); if (isNaN(n) || n < 0) { bad = inp.dataset.id; return; } if (inp.dataset.id === 'gen') gen = n; else v[inp.dataset.id] = n; });
    if (bad) { toast('Numero non valido per ' + (bad === 'gen' ? 'il contatore generale' : cname(bad))); return; }
    if (!Object.keys(v).length && gen == null) { toast('Scrivi almeno una lettura'); return; }
    const other = S.letture.find(l => l.data === data && l.id !== d.id);
    const x = { id: other ? other.id : d.id, data, v: other ? { ...other.v, ...v } : v, gen: gen ?? other?.gen ?? null, nota: $('#r-nota').value.trim() || other?.nota || '' };
    S.letture = S.letture.filter(l => l.id !== d.id && l.id !== x.id); S.letture.push(x);
    save(); closeSheet(); UI.tab = 'acqua'; UI.aView = 'letture'; render(); toast(other ? 'Lettura unita a quella dello stesso giorno' : 'Lettura salvata');
  }

  // ---------- acconti ----------
  function editAcconto(a, cid) {
    const d = a ? { ...a } : { id: 'a-' + uid(), c: cid, data: todayStr(), importo: '', nota: '' };
    formSheet(a ? 'Acconto' : 'Nuovo acconto · ' + cname(d.c), `
      <input class="amount-inp" id="ac-imp" inputmode="decimal" autocomplete="off" placeholder="0,00 €" value="${d.importo !== '' ? num2(d.importo) : ''}" aria-label="Importo">
      <label class="fld"><span>Data</span><input class="inp" type="date" id="ac-data" value="${d.data}"></label>
      <label class="fld"><span>Nota</span><input class="inp" id="ac-nota" placeholder="Es. lasciati in contanti" value="${esc(d.nota)}"></label>
      <div class="tiny muted">Per correggere il saldo scrivi un importo negativo (rettifica).</div>`,
    () => {
      const imp = parseAmount($('#ac-imp').value); if (isNaN(imp) || !imp) { toast('Scrivi l\'importo'); return false; }
      const data = $('#ac-data').value; if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) { toast('Data non valida'); return false; }
      const x = { ...d, importo: imp, data, nota: $('#ac-nota').value.trim() };
      const i = S.acconti.findIndex(z => z.id === x.id); if (i >= 0) S.acconti[i] = x; else S.acconti.push(x);
      return true;
    }, a ? () => { if (!confirm('Eliminare questo acconto?')) return false; S.acconti = S.acconti.filter(z => z.id !== a.id); return true; } : null);
    setTimeout(() => !a && $('#ac-imp')?.focus(), 60);
  }
  function estrattoText(cid) {
    const c = cond(cid); const m = movimenti(cid); const s = m.length ? m[m.length - 1].saldo : 0;
    const acc = m.filter(x => x.acc), sp = m.filter(x => x.ch);
    return [`*Condominio · conto di ${c.nome}*`, '', '*Acconti lasciati*', ...acc.map(x => `• ${fmtDate(x.date)}: ${eur(x.imp)}${x.acc.nota ? ' (' + x.acc.nota + ')' : ''}`), '', '*Spese pagate con l\'acconto*', ...sp.map(x => `• ${fmtDate(x.date)} ${x.label}: ${eur(-x.imp)}`), '',
      s >= 0 ? `*Credito rimasto: ${eur(s)}*` : `*Da versare: ${eur(-s)}*`].join('\n');
  }

  // ---------- avvisi da condividere ----------
  function acquaText(b) {
    const qs = b.quote.filter(q => q.imp > 0);
    return [`*Bolletta acqua${b.scadenza ? ' · scadenza ' + fmtDate(b.scadenza) : ''}*`, b.periodo ? 'Periodo: ' + b.periodo : '',
      S.settings.raccoglitore || b.entro ? `Si prega di consegnare i soldi${S.settings.raccoglitore ? ' a ' + S.settings.raccoglitore : ''}${b.entro ? ' entro il ' + fmtDate(b.entro) : ''}` : '', '',
      ...qs.map(q => `• ${cname(q.c)}: ${eur(q.imp)}${q.consumi ? ` (fisso ${num2(q.fisso)} + consumi ${num2(q.consumi)})` : ''}`), '', `*Totale: ${eur(sumBy(qs, q => q.imp))}*`].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n');
  }
  function avvisoBlob(b) {
    const qs = b.quote.filter(q => q.imp > 0);
    const W = 1080, P = 60, RH = 66, head = 170, intro = (S.settings.raccoglitore || b.entro) ? 150 : 40;
    const H = head + intro + 90 + qs.length * RH + 120;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
    const font = (w, s) => `${w} ${s}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
    const grd = g.createLinearGradient(0, 0, W, head); grd.addColorStop(0, '#0f2f6e'); grd.addColorStop(1, '#2a62c9'); g.fillStyle = grd; g.fillRect(0, 0, W, head);
    g.fillStyle = '#fff'; g.font = font(700, 50); g.fillText('Bolletta acqua' + (b.scadenza ? ' · scadenza ' + fmtDate(b.scadenza) : ''), P, 82);
    g.font = font(500, 34); g.fillStyle = '#dbe6ff'; g.fillText(b.periodo ? 'Periodo ' + b.periodo : 'Divisione tra i condomini', P, 132);
    let y = head + 60;
    if (S.settings.raccoglitore || b.entro) {
      g.fillStyle = '#17201d'; g.font = font(600, 36); g.fillText(`Si prega di consegnare i soldi${S.settings.raccoglitore ? ' a ' + S.settings.raccoglitore : ''}`, P, y);
      if (b.entro) { g.font = font(800, 40); g.fillStyle = '#c23a3b'; g.fillText('entro il ' + fmtDate(b.entro), P, y + 56); }
      y += intro - 20;
    }
    const cols = [P, 560, 760, W - P]; const hasC = qs.some(q => q.consumi);
    g.fillStyle = '#eaeef5'; g.fillRect(P - 16, y - 44, W - 2 * P + 32, 64);
    g.fillStyle = '#5d6b66'; g.font = font(700, 30); g.fillText('Condomino', cols[0], y);
    g.textAlign = 'right'; if (hasC) { g.fillText('Fisso', cols[1] + 90, y); g.fillText('Consumi', cols[2] + 110, y); } g.fillText('Totale', cols[3], y); g.textAlign = 'left';
    y += RH;
    qs.forEach((q, i) => {
      if (i % 2) { g.fillStyle = '#f6f8fb'; g.fillRect(P - 16, y - 44, W - 2 * P + 32, RH); }
      g.fillStyle = '#17201d'; g.font = font(500, 34); g.fillText(cname(q.c), cols[0], y);
      g.textAlign = 'right'; g.fillStyle = '#5d6b66'; if (hasC) { g.fillText(num2(q.fisso) + ' €', cols[1] + 90, y); g.fillText(num2(q.consumi) + ' €', cols[2] + 110, y); }
      g.fillStyle = '#17201d'; g.font = font(700, 34); g.fillText(num2(q.imp) + ' €', cols[3], y); g.textAlign = 'left'; y += RH;
    });
    g.fillStyle = '#1d4ea8'; g.fillRect(P - 16, y - 46, W - 2 * P + 32, 74);
    g.fillStyle = '#fff'; g.font = font(800, 38); g.fillText('Totale', cols[0], y + 2); g.textAlign = 'right'; g.fillText(eur(sumBy(qs, q => q.imp)), cols[3], y + 2); g.textAlign = 'left';
    return new Promise(res => cv.toBlob(res, 'image/png'));
  }

  // ---------- condomini ----------
  function openCondomini() {
    const P = palazzo(); const others = S.condomini.filter(c => !P.includes(c));
    const percTot = sumBy(acquaC(), c => c.perc);
    const row = (c, i) => `<li class="item${c.attivo ? '' : ' dim'}"><div class="grow" data-action="cond-edit" data-id="${c.id}"><div class="t">${esc(c.nome)}${c.acconto ? '<span class="st info">acconto</span>' : ''}${c.attivo ? '' : '<span class="st">non attivo</span>'}</div>
      <div class="s">${[c.nota, c.acqua ? `acqua ${numQ(c.perc)}%` : 'niente acqua', c.palazzo ? 'palazzo (pulizia e luce)' : ''].filter(Boolean).map(esc).join(' · ')}</div></div>
      ${i != null ? `<div class="order-btns"><button class="icon-btn" data-action="turn-up" data-id="${c.id}" aria-label="Prima nei turni" ${i === 0 ? 'disabled' : ''}>▲</button><button class="icon-btn" data-action="turn-dn" data-id="${c.id}" aria-label="Dopo nei turni" ${i === P.length - 1 ? 'disabled' : ''}>▼</button></div>` : '<span class="muted">›</span>'}</li>`;
    const html = `<div class="sheet-h"><h2>Condomini</h2><button class="icon-btn" data-action="settings" aria-label="Indietro">✕</button></div>
      <div class="card"><h2>Palazzo · pulizia e luce scale (${P.length})</h2><ul class="list">${P.map(row).join('') || '<div class="empty">Nessuno</div>'}</ul>
        <div class="tiny muted" style="margin-top:6px">Le frecce cambiano l'ordine dei turni.</div></div>
      <div class="card"><h2>Solo acqua e altri (${others.length})</h2><ul class="list">${others.map(c => row(c, null)).join('') || '<div class="empty">Nessuno</div>'}</ul></div>
      ${Math.abs(percTot - 100) > 0.01 && acquaC().length ? `<div class="banner warn"><b>Le percentuali dell'acqua fanno ${numQ(percTot)}%</b>Non è un problema: la divisione le usa in proporzione. Se vuoi, sistemale perché facciano 100%.</div>` : ''}
      <button class="btn primary block" data-action="cond-edit" data-id="">+ Nuovo condomino</button>`;
    openSheet(html, { kind: 'condomini' }, true);
  }
  function editCond(id) {
    const c = id ? cond(id) : { nome: '', nota: '', tel: '', acqua: true, palazzo: false, perc: 0, acconto: false, attivo: true };
    const used = id && (charges().some(x => x.c === id) || S.letture.some(l => l.v[id] != null) || S.acconti.some(a => a.c === id));
    formSheet(id ? 'Modifica condomino' : 'Nuovo condomino', `
      <label class="fld"><span>Nome (come compare negli avvisi)</span><input class="inp" id="k-nome" value="${esc(c.nome)}"></label>
      <label class="fld"><span>Nota (es. proprietario, nome di battesimo)</span><input class="inp" id="k-nota" value="${esc(c.nota)}"></label>
      <label class="fld"><span>Telefono</span><input class="inp" id="k-tel" type="tel" value="${esc(c.tel)}"></label>
      <label class="check"><input type="checkbox" id="k-acqua" ${c.acqua ? 'checked' : ''}> Divide la bolletta dell'acqua (ha il contatore)</label>
      <label class="fld" style="margin:4px 0 8px 30px"><span>Percentuale dei consumi (%)</span><input class="inp" id="k-perc" inputmode="decimal" value="${numQ(c.perc)}"></label>
      <label class="check"><input type="checkbox" id="k-pal" ${c.palazzo ? 'checked' : ''}> Abita nel palazzo: fa i turni di pulizia e luce scale</label>
      <label class="check"><input type="checkbox" id="k-acc" ${c.acconto ? 'checked' : ''}> Paga con un acconto (le quote si scalano da sole)</label>
      <label class="check"><input type="checkbox" id="k-att" ${c.attivo ? 'checked' : ''}> Attivo (togli la spunta se non abita più qui: resta nello storico)</label>
      ${id ? '<div class="tiny muted">Se cambia l\'inquilino puoi anche solo cambiare il nome: le bollette passate restano collegate al suo appartamento.</div>' : ''}`,
    () => {
      const nome = $('#k-nome').value.trim(); if (!nome) { toast('Scrivi il nome'); return false; }
      if (S.condomini.some(x => x.id !== id && norm(x.nome) === norm(nome))) { toast('Esiste già un condomino con questo nome'); return false; }
      const perc = parseAmount($('#k-perc').value || '0'); if (isNaN(perc) || perc < 0) { toast('Percentuale non valida'); return false; }
      const vals = { nome, nota: $('#k-nota').value.trim(), tel: $('#k-tel').value.trim(), acqua: $('#k-acqua').checked, perc, palazzo: $('#k-pal').checked, acconto: $('#k-acc').checked, attivo: $('#k-att').checked };
      if (id) Object.assign(c, vals); else S.condomini.push({ id: 'c-' + uid(), ...vals });
      fixTurni(S); return true;
    },
    id && !used ? () => { if (!confirm(`Eliminare ${c.nome}?`)) return false; S.condomini = S.condomini.filter(x => x.id !== id); fixTurni(S); return true; } : null,
    () => openCondomini());
  }

  // ---------- menu del + ----------
  function openAddMenu() {
    const ym = todayStr().slice(0, 7);
    openSheet(`<div class="sheet-h"><h2>Aggiungi</h2><button class="icon-btn" data-action="close" aria-label="Chiudi">✕</button></div>
      <ul class="list menu-list">
        <li class="item" data-action="a-new"><div class="ico">💧</div><div class="grow"><div class="t">Bolletta acqua</div><div class="s">Importo, scadenza, divisione tra i condomini</div></div></li>
        <li class="item" data-action="l-new"><div class="ico">💡</div><div class="grow"><div class="t">Bolletta luce scale</div><div class="s">Bimestre ${esc(bimLabel(nextBimLuce()))}</div></div></li>
        <li class="item" data-action="p-open" data-id="${ym}"><div class="ico">🧹</div><div class="grow"><div class="t">Pulizia scale di ${MESI[+ym.slice(5, 7) - 1].toLowerCase()}</div><div class="s">Chi paga e quanto</div></div></li>
        <li class="item" data-action="r-new"><div class="ico">📟</div><div class="grow"><div class="t">Lettura contatori</div><div class="s">I metri cubi di ciascuno</div></div></li>
        ${accontoC().map(c => `<li class="item" data-action="acc-new" data-id="${c.id}"><div class="ico">💶</div><div class="grow"><div class="t">Acconto di ${esc(c.nome)}</div><div class="s">Soldi lasciati per le spese</div></div></li>`).join('')}
      </ul>`, { kind: 'menu' });
  }

  // ---------- sheet ----------
  function openSheet(html, ctx = {}, full = false) {
    sheetCtx = ctx; sheet.innerHTML = (full ? '' : '<div class="grab"></div>') + html;
    sheet.classList.toggle('full', full); sheet.hidden = false; backdrop.hidden = full; sheet.scrollTop = 0;
    document.body.style.overflow = 'hidden';
  }
  function closeSheet() { sheet.hidden = true; backdrop.hidden = true; sheet.innerHTML = ''; sheetCtx = null; document.body.style.overflow = ''; }
  backdrop.addEventListener('click', closeSheet);
  function formSheet(title, body, onSave, onDelete, onBack) {
    openSheet(`<div class="sheet-h"><h2>${esc(title)}</h2><button class="icon-btn" data-action="f-back" aria-label="Chiudi">✕</button></div>${body}
      <div class="sheet-actions">${onDelete ? '<button class="btn danger" data-action="f-del">Elimina</button>' : ''}<button class="btn primary" data-action="f-save">Salva</button></div>`, { kind: 'form', onSave, onDelete, onBack });
  }
  function formDone(ctx) { save(); render(); if (ctx.onBack) ctx.onBack(); else closeSheet(); }
  const sheetBack = () => { const ctx = sheetCtx; if (ctx?.onBack) ctx.onBack(); else if (ctx?.kind === 'condomini') openSettings(); else closeSheet(); };

  // ---------- notifiche delle scadenze ----------
  let notifTimer = null;
  function scheduleNotif() { if (!NATIVE || !LN) return; clearTimeout(notifTimer); notifTimer = setTimeout(() => syncNotif(false), 1500); }
  function buildNotif() {
    const out = []; const t0 = Date.now(); let id = 1; const g = Math.max(0, Number(S.settings.giorniAvviso) || 0);
    const at = (s, h) => new Date(`${s}T${pad(h)}:00:00`);
    const add = (when, title, body) => { if (when.getTime() > t0 + 60000 && out.length < 60) out.push({ id: id++, title, body, schedule: { at: when, allowWhileIdle: true }, channelId: 'scadenze', smallIcon: 'ic_stat_notify' }); };
    for (const b of S.bollette) if (!b.pagata && b.scadenza) {
      const n = billLabel(b), imp = b.importo != null ? ` · ${eur(b.importo)}` : '';
      if (g > 0) add(at(addDays(b.scadenza, -g), 9), `${n}: scade tra ${g} giorni`, `Scadenza ${fmtDate(b.scadenza)}${imp}`);
      add(at(b.scadenza, 9), `${n}: scade oggi`, `Ricordati di pagarla${imp}`);
      if (b.entro && b.quote.some(q => q.imp > 0 && !isPaid(q))) add(at(b.entro, 18), `${n}: ultimo giorno per i soldi`, 'Controlla chi deve ancora consegnare la sua quota');
    }
    if (S.settings.avvisoPulizia) {
      const [y, m] = [+todayStr().slice(0, 4), +todayStr().slice(5, 7)];
      for (let k = 0; k < 3; k++) {
        const ym = ymKey(...addMonth(y, m, k)); const i = puliziaInfo(ym);
        add(at(ym + '-01', 9), `Pulizia scale di ${MESI[+ym.slice(5, 7) - 1].toLowerCase()}`, i.modo === 'turno' ? `Tocca a ${cname(i.chi)}: ${eur(i.imp)}` : `${eur(i.imp)} in parti uguali`);
      }
    }
    return out;
  }
  async function syncNotif(ask) {
    if (!NATIVE || !LN) return false;
    try {
      let p = await LN.checkPermissions();
      if (p.display !== 'granted') {
        if (!ask && S.settings.notifAsked) return false;
        S.settings.notifAsked = true; persist(); p = await LN.requestPermissions();
        if (p.display !== 'granted') { S.settings.notifErr = 'Notifiche non permesse: attivale nelle impostazioni di Android'; persist(); return false; }
      }
      try { await LN.createChannel({ id: 'scadenze', name: 'Scadenze e turni', description: 'Promemoria di bollette e pulizia scale', importance: 4, visibility: 1, vibration: true }); } catch (e) { /* canale già creato */ }
      const pend = await LN.getPending(); if (pend?.notifications?.length) await LN.cancel({ notifications: pend.notifications.map(n => ({ id: n.id })) });
      const list = S.settings.avvisi ? buildNotif() : [];
      if (list.length) await LN.schedule({ notifications: list });
      S.settings.notifN = list.length; S.settings.notifErr = ''; persist(); return true;
    } catch (e) { S.settings.notifErr = String(e?.message || e); persist(); return false; }
  }

  // ---------- impostazioni, backup, Excel ----------
  function openSettings() {
    const st = S.settings;
    const html = `<div class="sheet-h"><h2>Impostazioni</h2><button class="icon-btn" data-action="close" aria-label="Chiudi">✕</button></div>
      <div class="card" data-action="cond-list"><div class="row between"><h2 style="margin:0">Condomini</h2><span class="muted">›</span></div>
        <div class="small muted" style="margin-top:6px">${S.condomini.filter(c => c.attivo).map(c => esc(c.nome)).join(', ') || 'Nessuno: aggiungili qui'}</div></div>
      <div class="card"><h2>Bollette e avvisi</h2>
        <label class="fld"><span>Chi raccoglie i soldi (compare negli avvisi)</span><input class="inp" id="set-racc" placeholder="Es. il negozio al piano terra" value="${esc(st.raccoglitore)}"></label>
        <div class="two"><label class="fld"><span>Soldi entro (giorni prima della scadenza)</span><input class="inp" id="set-gc" inputmode="numeric" value="${st.giorniConsegna}"></label>
        <label class="fld"><span>Avviso (giorni prima della scadenza)</span><input class="inp" id="set-ga" inputmode="numeric" value="${st.giorniAvviso}"></label></div>
        <label class="check"><input type="checkbox" id="set-avv" ${st.avvisi ? 'checked' : ''}> Notifiche per le scadenze delle bollette</label>
        <label class="check"><input type="checkbox" id="set-avp" ${st.avvisoPulizia ? 'checked' : ''}> Notifica il 1° del mese con il turno della pulizia</label>
        ${NATIVE ? `<div class="small muted">${st.notifErr ? `<span style="color:var(--danger)">${esc(st.notifErr)}</span>` : st.notifN != null ? `Promemoria programmati: ${st.notifN}` : ''}</div><div class="btn-row"><button class="btn" data-action="notif-test">Prova una notifica</button></div>` : '<div class="small muted">Le notifiche funzionano nell\'app installata sul telefono.</div>'}</div>
      <div class="card"><h2>Acqua</h2>
        <div class="two"><label class="fld"><span>Quota fissa a testa (€)</span><input class="inp" id="set-fisso" inputmode="decimal" value="${num2(st.fissoAcqua)}"></label>
        <label class="fld"><span>Arrotonda le quote</span><select class="inp" id="set-arr">${[[5, 'a 5 €'], [1, 'a 1 €'], [0, 'ai centesimi']].map(([v, l]) => `<option value="${v}" ${+st.arrot === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div></div>
      <div class="card"><h2>Pulizia e luce scale</h2>
        <div class="two"><label class="fld"><span>Costo a passaggio (€)</span><input class="inp" id="set-cp" inputmode="decimal" value="${num2(st.costoPulizia)}"></label>
        <label class="fld"><span>Giorno della pulizia</span><select class="inp" id="set-gp">${GIORNI.map((g, i) => `<option value="${i}" ${+st.giornoPulizia === i ? 'selected' : ''}>${g}</option>`).join('')}</select></label></div>
        <div class="two"><label class="fld"><span>Pulizia</span><select class="inp" id="set-mp"><option value="turno" ${st.modoPulizia === 'turno' ? 'selected' : ''}>a turno</option><option value="parti" ${st.modoPulizia === 'parti' ? 'selected' : ''}>in parti uguali</option></select></label>
        <label class="fld"><span>Luce</span><select class="inp" id="set-ml"><option value="turno" ${st.modoLuce === 'turno' ? 'selected' : ''}>a turno</option><option value="parti" ${st.modoLuce === 'parti' ? 'selected' : ''}>in parti uguali</option></select></label></div>
        <button class="btn primary" data-action="set-save">Salva le impostazioni</button></div>
      <div class="card"><h2>Salvataggio automatico</h2>
        ${NATIVE ? `<label class="check"><input type="checkbox" id="set-auto" ${st.autoBackup !== false ? 'checked' : ''}> Salva da solo una copia dei dati a ogni modifica</label>
        <div class="small muted" style="margin-top:6px">Cartella <b>Documents › CondominioSmart</b> nella memoria interna, un file al giorno, ultimi ${AUTO_KEEP} giorni. Le bollette allegate non sono nelle copie automatiche: sono nel Backup completo.</div>
        <div class="small" style="margin-top:6px">${st.autoErr ? `<span style="color:var(--danger)">Ultimo tentativo non riuscito: ${esc(st.autoErr)}</span>` : st.autoAt ? `Ultima copia: ${fmtDate(ymd(new Date(st.autoAt)))} alle ${new Date(st.autoAt).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}` : 'Nessuna copia ancora'}</div>
        <div class="btn-row"><button class="btn" data-action="auto-now">Salva una copia adesso</button></div>` : '<div class="small muted">Disponibile nell\'app installata sul telefono.</div>'}</div>
      <div class="card"><h2>Dati e backup</h2>
        <div class="small muted">${S.condomini.length} condomini · ${S.bollette.length} bollette · ${S.letture.length} letture · ${S.pulizie.length} mesi di pulizia · ${S.acconti.length} acconti${st.lastBackup ? ` · ultimo backup ${fmtDate(ymd(new Date(st.lastBackup)))}` : ''}</div>
        <div class="btn-row"><button class="btn primary" data-action="backup">Backup completo (.json)</button><button class="btn" data-action="import">Importa</button></div>
        <label class="fld" style="margin-top:12px"><span>Esporta in Excel l'anno</span><select class="inp" id="set-xyear">${years().map(y => `<option ${y === UI.ay ? 'selected' : ''}>${y}</option>`).join('')}</select></label>
        <button class="btn" data-action="excel">Esporta Excel (.xlsx)</button>
        <div class="btn-row" style="margin-top:18px"><button class="btn danger" data-action="wipe">Cancella tutti i dati</button></div></div>
      <div class="tiny muted" style="text-align:center;margin:10px 0 20px">${APP} ${VERSION}</div>`;
    openSheet(html, { kind: 'settings' }, true);
  }
  function saveSettings() {
    const st = S.settings; const n = (id, min, max) => { const v = parseAmount($(id).value); return isNaN(v) || v < min || v > max ? null : v; };
    const gc = n('#set-gc', 0, 60), ga = n('#set-ga', 0, 60), fi = n('#set-fisso', 0, 10000), cp = n('#set-cp', 0, 10000);
    if ([gc, ga, fi, cp].some(v => v === null)) { toast('Controlla i numeri: c\'è un valore non valido'); return; }
    Object.assign(st, { raccoglitore: $('#set-racc').value.trim(), giorniConsegna: Math.round(gc), giorniAvviso: Math.round(ga), fissoAcqua: fi, arrot: +$('#set-arr').value, costoPulizia: cp, giornoPulizia: +$('#set-gp').value, modoPulizia: $('#set-mp').value, modoLuce: $('#set-ml').value, avvisi: $('#set-avv').checked, avvisoPulizia: $('#set-avp').checked });
    save(); render(); toast('Impostazioni salvate');
  }
  const years = () => { const ys = new Set([new Date().getFullYear()]); for (const b of S.bollette) if (b.scadenza) ys.add(+b.scadenza.slice(0, 4)); for (const p of S.pulizie) ys.add(+p.mese.slice(0, 4)); return [...ys].sort((a, b) => b - a); };
  function download(blob, name) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  const blobToBase64 = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob); });
  const base64ToBlob = (b64, type) => { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Blob([u], { type }); };
  async function shareOrDownload(blob, name, title, text) {
    if (NATIVE && Fs && Shr) {
      try { const data = await blobToBase64(blob); const w = await Fs.Filesystem.writeFile({ path: name, data, directory: Fs.Directory.Cache }); await Shr.share({ title, text, files: [w.uri], dialogTitle: title }); return true; }
      catch (e) { if (/cancel/i.test(e?.message || '')) return false; toast('Condivisione non riuscita: ' + (e?.message || e)); return false; }
    }
    if (NATIVE) { toast('Condivisione non disponibile in questa versione dell\'app'); return false; }
    const file = new File([blob], name, { type: blob.type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title }); return true; } catch (e) { if (e.name === 'AbortError') return false; } }
    download(blob, name); return true;
  }
  async function shareText(text, title) {
    if (NATIVE && Shr) { try { await Shr.share({ title, text, dialogTitle: title }); return; } catch (e) { if (/cancel/i.test(e?.message || '')) return; } }
    if (navigator.share) { try { await navigator.share({ title, text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(text); toast('Testo copiato: incollalo su WhatsApp'); } catch (e) { toast('Condivisione non disponibile'); }
  }
  async function exportBackup() {
    toast('Preparo il backup…');
    const allegati = {};
    for (const b of S.bollette) if (b.file) { try { const r = await IDB.get(b.file.id); if (r) allegati[b.file.id] = { name: b.file.name, type: b.file.type, data: await blobToBase64(r.blob) }; } catch (e) { /* allegato mancante */ } }
    const data = JSON.stringify({ app: 'condominiosmart', kind: 'backup', exportedAt: new Date().toISOString(), ...S, allegati });
    const ok = await shareOrDownload(new Blob([data], { type: 'application/json' }), `${APP}-backup-${todayStr()}.json`, `Backup ${APP}`);
    if (ok) { S.settings.lastBackup = Date.now(); save(); toast('Backup pronto'); if (UI.tab === 'home') render(); }
  }
  function loadXlsx() {
    return new Promise((res, rej) => {
      if (window.XLSX) return res(window.XLSX);
      const s = document.createElement('script'); s.src = 'vendor/xlsx.mini.min.js';
      s.onload = () => res(window.XLSX); s.onerror = () => rej(new Error('Libreria Excel non disponibile')); document.head.appendChild(s);
    });
  }
  async function exportExcel(y) {
    let X; try { X = await loadXlsx(); } catch (e) { toast(e.message); return; }
    const wb = X.utils.book_new(); const Y = String(y);
    const add = (name, rows, widths) => { const ws = X.utils.aoa_to_sheet(rows); ws['!cols'] = widths.map(w => ({ wch: w })); X.utils.book_append_sheet(wb, ws, name); };
    const cs = S.condomini;
    const bs = S.bollette.filter(b => b.tipo === 'acqua' && (b.scadenza || b.entro || '').startsWith(Y)).sort((a, b) => a.scadenza < b.scadenza ? -1 : 1);
    add(`Acqua ${y}`, [['Periodo', 'Scadenza', 'Soldi entro', 'Importo', 'Pagata', ...cs.filter(c => c.acqua).map(c => c.nome)], ...bs.map(b => [b.periodo, fmtDate(b.scadenza), fmtDate(b.entro), b.importo, b.pagata ? 'Sì' : 'No', ...cs.filter(c => c.acqua).map(c => b.quote.find(q => q.c === c.id)?.imp ?? '')])], [24, 11, 11, 10, 7, ...cs.filter(c => c.acqua).map(() => 11)]);
    add('Divisioni acqua', [['Periodo', 'Condomino', 'Fisso', 'Consumi', 'Totale', 'Pagato'], ...bs.flatMap(b => b.quote.filter(q => q.imp > 0).map(q => [b.periodo, cname(q.c), q.fisso, q.consumi, q.imp, isAcc(q.c) ? 'Acconto' : q.pagato ? 'Sì' : 'No']))], [24, 18, 8, 9, 8, 8]);
    const ss = sessions(); const ac = cs.filter(c => c.acqua);
    add('Letture', [['Condomino', ...ss.map(l => fmtDate(l.data))], ...ac.map(c => [c.nome, ...ss.map(l => l.v[c.id] ?? '')]), ['Generale', ...ss.map(l => l.gen ?? '')]], [18, ...ss.map(() => 11)]);
    add(`Pulizia ${y}`, [['Mese', 'Modo', 'Condomino', 'Importo', 'Pagato', 'Nota'], ...S.pulizie.filter(p => p.mese.startsWith(Y)).sort((a, b) => a.mese < b.mese ? -1 : 1).flatMap(p => p.quote.map(q => [MESI[+p.mese.slice(5, 7) - 1], p.modo === 'turno' ? 'Turno' : 'Parti uguali', cname(q.c), q.imp, isAcc(q.c) ? 'Acconto' : q.pagato ? 'Sì' : 'No', p.nota]))], [11, 12, 18, 9, 8, 20]);
    add(`Luce ${y}`, [['Bimestre', 'Scadenza', 'Importo', 'Pagata', 'Modo', 'Condomino', 'Quota'], ...S.bollette.filter(b => b.tipo === 'luce' && (b.bim || '').startsWith(Y)).sort((a, b) => a.bim < b.bim ? -1 : 1).flatMap(b => b.quote.map(q => [bimLabel(b.bim), fmtDate(b.scadenza), b.importo ?? '', b.pagata ? 'Sì' : 'No', b.modo === 'turno' ? 'Turno' : 'Parti uguali', cname(q.c), q.imp ?? '']))], [14, 11, 9, 7, 12, 18, 8]);
    for (const c of accontoC()) add(`Acconto ${c.nome}`.slice(0, 31), [['Data', 'Voce', 'Importo', 'Saldo'], ...movimenti(c.id).map(x => [fmtDate(x.date), x.label, x.imp, x.saldo])], [11, 34, 10, 10]);
    const out = X.write(wb, { bookType: 'xlsx', type: 'array' });
    const ok = await shareOrDownload(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${APP}-${y}.xlsx`, `${APP} ${y}`);
    if (ok) toast('Excel pronto');
  }
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files[0]; fileInput.value = ''; if (!f) return;
    let o;
    try { o = JSON.parse(await f.text()); if (!o || !Array.isArray(o.condomini)) throw new Error(); }
    catch (e) { toast(`File non valido: serve un backup o il file dei dati iniziali di ${APP}`); return; }
    if (!hasData()) { doImport(o, 'replace'); return; }
    openSheet(`<div class="sheet-h"><h2>Importa dati</h2><button class="icon-btn" data-action="close" aria-label="Chiudi">✕</button></div>
      <p class="small">Il file contiene ${o.condomini.length} condomini e ${(o.bollette || []).length} bollette. Sul telefono ce ne sono ${S.condomini.length} e ${S.bollette.length}.</p>
      <p class="small muted"><b>Unisci</b> aggiunge solo quello che manca. <b>Sostituisci</b> cancella tutto e rimette il contenuto del file.</p>
      <div class="sheet-actions"><button class="btn danger" data-action="imp-replace">Sostituisci</button><button class="btn primary" data-action="imp-merge">Unisci</button></div>`, { kind: 'import', data: o });
  });
  async function doImport(o, mode) {
    const files = o.allegati && typeof o.allegati === 'object' ? o.allegati : {};
    if (mode === 'replace') S = normalize(o);
    else {
      const n = normalize(o); let k = 0;
      for (const key of ['condomini', 'bollette', 'pulizie', 'letture', 'acconti']) { const have = new Set(S[key].map(x => x.id)); for (const x of n[key]) if (!have.has(x.id)) { S[key].push(x); k++; } }
      fixTurni(S); toast(`Aggiunti ${k} elementi`);
    }
    for (const [id, f] of Object.entries(files)) { try { await IDB.put(id, { blob: base64ToBlob(f.data, f.type), name: f.name, type: f.type }); } catch (e) { /* allegato non ripristinato */ } }
    save(); closeSheet(); render(); syncNotif(false);
    if (mode === 'replace') toast(`Importati ${S.condomini.length} condomini e ${S.bollette.length} bollette`);
  }

  // ---------- toast ----------
  let toastTimer;
  function toast(msg, actionLabel, fn, ms = 4500) {
    const el = $('#toast');
    el.innerHTML = `<span>${esc(msg)}</span>${actionLabel ? `<button>${esc(actionLabel)}</button>` : ''}`; el.hidden = false;
    if (actionLabel) el.querySelector('button').onclick = () => { el.hidden = true; fn(); };
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, ms);
  }

  // ---------- eventi ----------
  const go = tab => { UI.tab = tab; closeSheet(); render(); window.scrollTo(0, 0); };
  const findBill = id => S.bollette.find(b => b.id === id);
  const openBill = b => b.tipo === 'luce' ? editLuce(b) : editAcqua(b);
  function setSeg(el) { el.parentElement.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === el)); }
  document.addEventListener('click', async ev => {
    const el = ev.target.closest('[data-action],[data-tab]'); if (!el) return;
    const a = el.dataset.action, id = el.dataset.id;
    if (!a && el.dataset.tab) return go(el.dataset.tab);
    switch (a) {
      case 'tab': go(el.dataset.tab); break;
      case 'add':
        if (!hasData()) { openCondomini(); break; }
        if (UI.tab === 'acqua') UI.aView === 'letture' ? editLettura(null) : editAcqua(null);
        else if (UI.tab === 'scale') UI.sView === 'luce' ? editLuce(null) : editPulizia(todayStr().slice(0, 7));
        else if (UI.tab === 'acconti' && accontoC().length) editAcconto(null, accontoC()[0].id);
        else if (UI.tab === 'grafici') editLettura(null);
        else openAddMenu();
        break;
      case 'add-bill': openAddMenu(); break;
      case 'settings': openSettings(); break;
      case 'close': closeSheet(); break;
      case 'a-view': UI.aView = el.dataset.v; render(); break;
      case 's-view': UI.sView = el.dataset.v; render(); break;
      case 'g-per': UI.gPer = el.dataset.v; render(); break;
      case 'ay-prev': UI.ay--; render(); break;
      case 'ay-next': UI.ay++; render(); break;
      case 'py-prev': UI.py--; render(); break;
      case 'py-next': UI.py++; render(); break;
      case 'gy-prev': UI.gy--; render(); break;
      case 'gy-next': UI.gy++; render(); break;
      case 'a-new': editAcqua(null); break;
      case 'l-new': editLuce(null); break;
      case 'r-new': editLettura(null); break;
      case 'r-edit': { const l = S.letture.find(x => x.id === id); if (l) editLettura(l); break; }
      case 'r-save': saveLettura(); break;
      case 'r-del': if (confirm('Eliminare questa lettura?')) { const rid = sheetCtx.draft.id; S.letture = S.letture.filter(x => x.id !== rid); save(); closeSheet(); render(); toast('Lettura eliminata'); } break;
      case 'b-open': { const b = findBill(id); if (b) openBill(b); break; }
      case 'b-paid': { const b = findBill(id); if (!b) break; b.pagata = true; save(); render(); toast(`${billLabel(b)} segnata come pagata`, 'Annulla', () => { b.pagata = false; save(); render(); }); break; }
      case 'q-paid': {
        const x = el.dataset.k === 'p' ? S.pulizie.find(p => p.id === id) : findBill(id); const q = x?.quote.find(z => z.c === el.dataset.c); if (!q) break;
        q.pagato = true; save(); render(); toast(`${cname(q.c)}: ${eur(q.imp)} ricevuti`, 'Annulla', () => { q.pagato = false; save(); render(); }); break;
      }
      case 'b-save': saveAcqua(); break;
      case 'b-del': {
        const bid = sheetCtx.draft.id; const i = S.bollette.findIndex(x => x.id === bid); if (i < 0) break; if (!confirm('Eliminare questa bolletta?')) break;
        const [b] = S.bollette.splice(i, 1); save(); closeSheet(); render();
        toast('Bolletta eliminata', 'Annulla', () => { S.bollette.push(b); save(); render(); }, 7000); setTimeout(sweepFiles, 8000); break;
      }
      case 'b-dup': dupAcqua(); break;
      case 'b-avviso': { const x = readAcqua(); if (!x) break; if (!x.quote.some(q => q.imp > 0)) { toast('Prima dividi la bolletta'); break; } const blob = await avvisoBlob(x); shareOrDownload(blob, `Avviso acqua ${(x.periodo || x.scadenza).replace(/[^\w\- ]+/g, ' ').trim()}.png`, 'Avviso bolletta acqua'); break; }
      case 'b-testo': { const x = readAcqua(); if (x) shareText(acquaText(x), 'Bolletta acqua'); break; }
      case 'r-met': sheetCtx.draft.metodo = el.dataset.v; setSeg(el); $('#r-let').hidden = el.dataset.v !== 'letture'; $('#r-fisso-f').hidden = el.dataset.v === 'fisso'; sheetCtx.manual = false; recalcRip(); renderRip(); break;
      case 'r-calc': recalcRip(true); break;
      case 'att-add': attInput.click(); break;
      case 'att-open': if (sheetCtx?.draft?.file) openAtt(sheetCtx.draft.file); break;
      case 'att-del': if (sheetCtx?.draft) { sheetCtx.draft.file = null; refreshAtt(); } break;
      case 'l-save': saveLuce(); break;
      case 'l-share': { const x = readLuce(); if (x) shareText(luceText(x), 'Luce scale'); break; }
      case 'py-modo': setSeg(el); $('#py-turno').hidden = el.dataset.v !== 'turno'; $('#py-parti').hidden = el.dataset.v !== 'parti'; updPayer(parseAmount(($('#l-imp') || $('#p-imp')).value)); break;
      case 'py-chi': setSeg(el); updPayer(parseAmount(($('#l-imp') || $('#p-imp')).value)); break;
      case 'p-open': editPulizia(id); break;
      case 'p-save': savePulizia(); break;
      case 'p-del': if (confirm('Eliminare la pulizia di questo mese?')) { const m = sheetCtx.draft.mese; S.pulizie = S.pulizie.filter(p => p.mese !== m); save(); closeSheet(); render(); toast('Eliminata: torna "prevista"'); } break;
      case 'p-share': shareText(puliziaText(id), 'Pulizia scale'); break;
      case 'acc-new': editAcconto(null, id); break;
      case 'acc-edit': { const x = S.acconti.find(z => z.id === id); if (x) editAcconto(x); break; }
      case 'acc-share': shareText(estrattoText(id), 'Estratto conto'); break;
      case 'cond-list': openCondomini(); break;
      case 'cond-edit': editCond(id || null); break;
      case 'turn-up': case 'turn-dn': {
        const t = S.settings.turni; const i = t.indexOf(id); const j = a === 'turn-up' ? i - 1 : i + 1; if (i < 0 || j < 0 || j >= t.length) break;
        [t[i], t[j]] = [t[j], t[i]]; save(); render(); openCondomini(); break;
      }
      case 'f-save': { const ctx = sheetCtx; if (ctx.onSave()) formDone(ctx); break; }
      case 'f-del': { const ctx = sheetCtx; if (ctx.onDelete()) formDone(ctx); break; }
      case 'f-back': sheetBack(); break;
      case 'set-save': saveSettings(); break;
      case 'notif-test': {
        if (!LN) { toast('Notifiche non disponibili'); break; }
        const ok = await syncNotif(true); if (!ok) { toast(S.settings.notifErr || 'Notifiche non permesse'); break; }
        try { await LN.schedule({ notifications: [{ id: 999, title: 'CondominioSmart', body: 'Le notifiche funzionano: ti avviso prima delle scadenze.', schedule: { at: new Date(Date.now() + 5000), allowWhileIdle: true }, channelId: 'scadenze', smallIcon: 'ic_stat_notify' }] }); toast('Tra 5 secondi arriva una notifica di prova'); }
        catch (e) { toast('Notifica non riuscita: ' + (e?.message || e)); }
        break;
      }
      case 'backup': exportBackup(); break;
      case 'auto-now': autoBackup(true).then(() => { if (sheetCtx?.kind === 'settings') openSettings(); }); break;
      case 'import': fileInput.click(); break;
      case 'imp-replace': if (confirm('Sostituire tutti i dati del telefono con quelli del file?')) doImport(sheetCtx.data, 'replace'); break;
      case 'imp-merge': doImport(sheetCtx.data, 'merge'); break;
      case 'excel': exportExcel(+$('#set-xyear').value); break;
      case 'wipe': if (confirm('Cancellare tutti i dati? Fai prima un backup.') && confirm('Sicuro? Non si può annullare.')) { S = defaultState(); save(); closeSheet(); render(); sweepFiles(); toast('Dati cancellati'); } break;
    }
  });
  document.addEventListener('input', ev => {
    const t = ev.target, id = t.id;
    if (sheetCtx?.kind === 'acqua') {
      if (t.classList.contains('ci')) {
        const q = sheetCtx.draft.quote[+t.dataset.i]; const v = parseAmount(t.value); q[t.dataset.k] = isNaN(v) ? 0 : v; q.imp = round2((q.fisso || 0) + (q.consumi || 0));
        const cell = document.querySelector(`.tq[data-i="${t.dataset.i}"]`); if (cell) cell.innerHTML = `<b>${num2(q.imp)}</b>`; sheetCtx.manual = true; updRipSum(); return;
      }
      if (id === 'b-imp' || id === 'r-fisso') { recalcRip(); return; }
    }
    if (sheetCtx?.kind === 'lettura' && (t.classList.contains('rv') || id === 'r-data')) updLettura();
    if (id === 'l-imp' || id === 'p-imp') updPayer(parseAmount(t.value));
  });
  document.addEventListener('change', ev => {
    const t = ev.target, id = t.id;
    if (sheetCtx?.kind === 'acqua') {
      if (t.classList.contains('cp')) { sheetCtx.draft.quote[+t.dataset.i].pagato = t.checked; updRipSum(); return; }
      if (id === 'r-arr' || id === 'r-dal' || id === 'r-al') { recalcRip(); renderRip(); return; }
      if (id === 'b-scad' && !sheetCtx.entroTouched && t.value) { $('#b-entro').value = addDays(t.value, -S.settings.giorniConsegna); return; }
      if (id === 'b-entro') sheetCtx.entroTouched = true;
    }
    if (id === 'set-auto') { S.settings.autoBackup = t.checked; persist(); if (t.checked) autoBackup(true).then(() => sheetCtx?.kind === 'settings' && openSettings()); else toast('Salvataggio automatico disattivato'); }
  });
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !sheet.hidden) sheetBack(); });

  // ---------- avvio ----------
  load();
  render();
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  setTimeout(sweepFiles, 3000);
  if (autoOn() && (!S.settings.autoAt || ymd(new Date(S.settings.autoAt)) !== todayStr())) setTimeout(() => autoBackup(), 2500);
  if (NATIVE && hasData()) setTimeout(() => syncNotif(false), 1200);
  if (NATIVE && AppP) {
    AppP.addListener('pause', () => { if (autoTimer) autoBackup(); });
    AppP.addListener('resume', () => render());
    AppP.addListener('backButton', () => {
      if (!sheet.hidden) { sheetBack(); return; }
      if (!$('#toast').hidden) $('#toast').hidden = true;
      if (UI.tab !== 'home') { go('home'); return; }
      AppP.minimizeApp ? AppP.minimizeApp() : AppP.exitApp();
    });
  }
  if (NATIVE && LN) LN.addListener('localNotificationActionPerformed', () => go('home')).catch?.(() => {});
  if (!NATIVE && 'serviceWorker' in navigator && location.protocol === 'https:' && !/claudeusercontent|claude\.ai/.test(location.hostname)) {
    navigator.serviceWorker.register('sw.js').then(reg => {
      reg.addEventListener('updatefound', () => { const nw = reg.installing; nw?.addEventListener('statechange', () => { if (nw.state === 'installed' && navigator.serviceWorker.controller) toast('Nuova versione disponibile', 'Aggiorna', () => nw.postMessage('skip'), 15000); }); });
    }).catch(() => {});
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded) { reloaded = true; location.reload(); } });
  }
  window.CondominioSmart = { get state() { return S; }, render, UI, riparto, saldo, movimenti, puliziaInfo, turnoLuce, nextBimLuce, buildNotif, consumo };
})();
