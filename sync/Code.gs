/**
 * Materiaal en voorraad: picklists in de productiesheets gelijkzetten met de app.
 *
 * Eén keer instellen (zie LEESMIJ.md):
 *   1. Projectinstellingen > Scripteigenschappen: SUPABASE_URL en SERVICE_KEY invullen.
 *   2. Functie `instellen` één keer uitvoeren en de gevraagde toegang goedkeuren.
 * Daarna draait `allesGelijkzetten` elke 5 minuten, onder het account dat het script heeft ingesteld.
 * Dat account moet de productiesheets mogen bewerken.
 *
 * Hoe het vergelijkt, per artikel: de sheet nu, de app nu, en de stand bij de vorige keer.
 *   - alleen de sheet gewijzigd  -> de app neemt het over
 *   - alleen de app gewijzigd    -> de sheet neemt het over
 *   - allebei anders gewijzigd   -> niets overschrijven; in de app kiest iemand welke geldt
 * Het script raakt alleen de cellen met aantallen aan, en voegt onderaan regels toe voor artikelen
 * die wel in de app staan maar niet in de sheet.
 */
var ADDH = 'TOEGEVOEGD VIA APP';

/* ---------- rekenkern (zonder Google of database; wordt los getest) ---------- */
function slug_(s) {
  return String(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'x';
}
function n_(v) { return Math.max(0, parseInt(v, 10) || 0); }
function cell_(v) { return String(v === null || v === undefined ? '' : v).trim(); }
function qn_(raw) {
  var t = cell_(raw);
  if (t === '') return { n: 0, num: true, t: t };
  if (/^\d+([.,]0+)?$/.test(t)) return { n: parseInt(t, 10), num: true, t: t };
  return { n: 1, num: false, t: t };
}
function fmtOf_(v) {
  var h = (v[1] || []).map(function (x) { return cell_(x).toLowerCase(); });
  if (h[0] === 'materiaal' && h[1] === 'aantal') return 'B';
  if (h.some(function (x, c) { return c > 0 && x === 'aantal'; })) return 'A';
  return '';
}
function parseSheet_(v, fmt, P, cat) {
  var out = [], last = 2, hasAdd = false, map = P.map || {}, r, w, name, raw, c;
  if (fmt === 'B') {
    for (r = 2; r < v.length; r++) {
      w = v[r] || []; name = cell_(w[0]); if (!name) continue; last = r + 1;
      raw = cell_(w[1]); c = cell_(w[2]); if (!raw && !c) continue;
      out.push({ name: name, key: slug_(name), raw: raw, col: 1, row: r + 1, cat: c, note: cell_(w[3]) });
    }
  } else {
    var h = v[1] || [], blocks = [];
    h.forEach(function (x, i) { if (i > 0 && cell_(x).toUpperCase() === 'AANTAL') blocks.push(i); });
    blocks.forEach(function (b) {
      var cur = '';
      for (var r2 = 2; r2 < v.length; r2++) {
        var w2 = v[r2] || [], nm = cell_(w2[b - 1]); if (!nm) continue; last = Math.max(last, r2 + 1);
        var rw = cell_(w2[b]), key = slug_(nm);
        if (!rw && nm === nm.toUpperCase() && /[A-Z]/.test(nm) && !cat[key] && !map[key]) { cur = nm; if (nm === ADDH) hasAdd = true; continue; }
        out.push({ name: nm, key: key, raw: rw, col: b, row: r2 + 1, cat: cur, note: cell_(w2[b + 1]) });
      }
    });
  }
  return { entries: out, last: last, hasAdd: hasAdd };
}
function synced_(P, ln) { return !!(P.sheet && ln && ln.sk === P.sheet.k && ln.sv !== undefined && ln.sv !== null); }
function mergePlan_(P, ps, cat) {
  var ix = {}, k0;
  for (k0 in cat) { var s0 = slug_(cat[k0].name); if (!ix[s0]) ix[s0] = k0; }
  var seen = {}, patch = {}, writes = [], unm = [], conf = [], pulled = 0, pushed = 0, renamed = 0, k = P.sheet.k, prefer = P.sheet.prefer, map = P.map || {}, lines = P.lines || {};
  // Naam in de app gewijzigd: de rij wordt teruggevonden op het artikel-id of op de naam van de vorige keer (sn),
  // en de naam in de sheet wordt bijgewerkt. Een rij die een beheerder handmatig heeft gekoppeld (map) blijft zoals hij is.
  var keys = {}, bySn = {}, snSet = {}, a0;
  ps.entries.forEach(function (e) { keys[e.key] = true; });
  for (a0 in lines) { if (cat[a0] && lines[a0] && lines[a0].sn && synced_(P, lines[a0]) && !bySn[lines[a0].sn]) bySn[lines[a0].sn] = a0; }
  ps.entries.forEach(function (e) {
    var m = map[e.key], aid, viaMap = !!(m && cat[m]);
    if (m === '-') return;
    aid = viaMap ? m : ix[e.key] !== undefined ? ix[e.key] : cat[e.key] ? e.key : bySn[e.key];
    if (aid === undefined) { if (e.raw && e.raw !== '0') unm.push({ key: e.key, name: e.name, raw: e.raw, cat: e.cat }); return; }
    if (!viaMap) {
      var now = slug_(cat[aid].name);
      if (now !== e.key) {
        if (keys[now] || seen[aid]) return;
        writes.push({ col: e.col - 1, row: e.row, v: cat[aid].name }); renamed++;
      }
      if (!seen[aid]) snSet[aid] = now;
    }
    if (seen[aid]) return; seen[aid] = e;
    var ln = lines[aid], S = qn_(e.raw);
    if (!ln) {
      if (S.n > 0) { patch[aid] = { q: S.n, p: 0, r: 0, l: 0, n: e.note || (S.num ? '' : 'Picklist: "' + S.t + '"'), sv: S.t, sq: S.n, sk: k }; pulled++; }
      return;
    }
    var A = n_(ln.q);
    if (!synced_(P, ln)) {
      if (S.t === '') { if (A > 0) { writes.push({ col: e.col, row: e.row, v: A }); patch[aid] = { sv: String(A), sq: A, sk: k }; pushed++; } else patch[aid] = { sv: '', sq: 0, sk: k }; }
      else if (S.n === A) patch[aid] = { sv: S.t, sq: A, sk: k };
      else if (prefer === 'app') { writes.push({ col: e.col, row: e.row, v: A }); patch[aid] = { sv: String(A), sq: A, sk: k }; pushed++; }
      else { patch[aid] = { q: S.n, sv: S.t, sq: S.n, sk: k }; pulled++; }
      return;
    }
    var B = qn_(ln.sv), sCh = !(S.t === B.t || (S.num && B.num && S.n === B.n)), aCh = A !== n_(ln.sq);
    if (!sCh && !aCh) return;
    if (sCh && !aCh) { patch[aid] = { q: S.n, sv: S.t, sq: S.n, sk: k }; pulled++; }
    else if (!sCh && aCh) { writes.push({ col: e.col, row: e.row, v: A }); patch[aid] = { sv: String(A), sq: A, sk: k }; pushed++; }
    else if (S.n === A) patch[aid] = { sv: S.t, sq: A, sk: k };
    else conf.push({ aid: aid, S: S.t, Sn: S.n, A: A });
  });
  var add = [], gone = [], a, s1;
  for (s1 in snSet) {
    if ((lines[s1] || patch[s1]) && (!lines[s1] || lines[s1].sn !== snSet[s1])) { if (!patch[s1]) patch[s1] = {}; patch[s1].sn = snSet[s1]; }
  }
  for (a in lines) {
    if (seen[a] || !cat[a]) continue;
    var q = n_(lines[a].q); if (!q) continue;
    // Stond al eens in de sheet maar de rij is weg: alleen opnieuw bijschrijven als het aantal in de app sindsdien is gewijzigd.
    if (synced_(P, lines[a]) && q === n_(lines[a].sq)) gone.push(a); else add.push(a);
  }
  return { patch: patch, writes: writes, unm: unm, conf: conf, add: add, gone: gone, pulled: pulled, pushed: pushed, renamed: renamed };
}
function appendRows_(P, m, fmt, ps, cat) {
  var rows = m.add.map(function (a) { var x = cat[a], q = n_(P.lines[a].q), nt = P.lines[a].n || ''; return fmt === 'B' ? [x.name, q, x.cat || '', nt] : [x.name, q, nt]; });
  var start = ps.last + 1;
  if (fmt === 'A' && !ps.hasAdd) { rows.unshift([ADDH, '', '']); start = ps.last + 2; }
  return { start: start, rows: rows };
}

/* ---------- Google Sheets en database ---------- */
function placeRows_(P, m, ps, cat) {
  var lastOf = {}, lastCat = 0;
  ps.entries.forEach(function (e) { var c = cell_(e.cat).toLowerCase(); if (!c) return; if (!lastOf[c] || e.row > lastOf[c]) lastOf[c] = e.row; if (e.row > lastCat) lastCat = e.row; });
  var out = m.add.map(function (a) {
    var x = cat[a], c = cell_(x.cat).toLowerCase();
    return { after: lastOf[c] || lastCat || ps.last, row: [x.name, n_(P.lines[a].q), x.cat || '', P.lines[a].n || ''] };
  });
  out.sort(function (p, q) { return q.after - p.after; });
  return out;
}
function prop_(k) { var v = PropertiesService.getScriptProperties().getProperty(k); if (!v) throw new Error('Scripteigenschap ontbreekt: ' + k); return v; }
function api_(method, path, body) {
  var key = prop_('SERVICE_KEY');
  var res = UrlFetchApp.fetch(prop_('SUPABASE_URL').replace(/\/$/, '') + path, {
    method: method, muteHttpExceptions: true, contentType: 'application/json',
    headers: { apikey: key, Authorization: 'Bearer ' + key }, payload: body === undefined ? undefined : JSON.stringify(body)
  });
  var code = res.getResponseCode(), txt = res.getContentText();
  if (code >= 300) throw new Error('Database ' + code + ': ' + txt.slice(0, 200));
  return txt ? JSON.parse(txt) : null;
}
function findTab_(ss, wanted) {
  if (wanted) { var s = ss.getSheetByName(wanted); if (!s) throw new Error('Het tabblad "' + wanted + '" bestaat niet (meer) in de productiesheet.'); return s; }
  var c = ss.getSheets().filter(function (x) { return /pick/i.test(x.getName()); });
  if (!c.length) throw new Error('In deze sheet staat geen tabblad met "picklist" in de naam.');
  return c[c.length - 1];
}
function syncOne_(id, P, cat) {
  var state = { at: new Date().toISOString(), err: '', addErr: 0, unm: [], conf: [], gone: [] }, patch = {}, extra = {};
  try {
    var ss;
    try { ss = SpreadsheetApp.openById(P.sheet.id); } catch (e) { throw new Error('De productiesheet kan niet worden geopend. Heeft het account van het sync-script bewerkrechten op deze sheet?'); }
    var sh = findTab_(ss, P.sheet.tab);
    if (!P.sheet.tab) extra.sheet = { tab: sh.getName() };
    var v = sh.getDataRange().getDisplayValues(), fmt = fmtOf_(v);
    if (!fmt) throw new Error('Het tabblad "' + sh.getName() + '" is niet herkend als picklist. Op rij 2 horen de kolommen Materiaal en Aantal, of AANTAL en OPMERKING.');
    var ps = parseSheet_(v, fmt, P, cat), m = mergePlan_(P, ps, cat);
    m.writes.forEach(function (w) { sh.getRange(w.row, w.col + 1).setValue(w.v); });
    patch = m.patch;
    if (m.add.length) {
      try {
        if (fmt === 'B') {
          // Nieuwe regel onder de laatste regel van dezelfde categorie, zodat hij op zijn plek en binnen het filter staat.
          placeRows_(P, m, ps, cat).forEach(function (x) { sh.insertRowAfter(x.after); sh.getRange(x.after + 1, 1, 1, x.row.length).setValues([x.row]); });
        } else {
          var ap = appendRows_(P, m, fmt, ps, cat), need = ap.start + ap.rows.length - 1 - sh.getMaxRows();
          if (need > 0) sh.insertRowsAfter(sh.getMaxRows(), need);
          sh.getRange(ap.start, 1, ap.rows.length, ap.rows[0].length).setValues(ap.rows);
        }
        m.add.forEach(function (a) { var q = n_(P.lines[a].q); patch[a] = { sv: String(q), sq: q, sk: P.sheet.k }; });
      } catch (e2) { state.addErr = m.add.length; }
    }
    state.unm = m.unm; state.conf = m.conf; state.gone = m.gone;
  } catch (err) { state.err = String(err && err.message || err); patch = {}; }
  var old = P.sync || {}, same = JSON.stringify([old.err || '', old.addErr || 0, old.unm || [], old.conf || [], old.gone || []]) === JSON.stringify([state.err, state.addErr, state.unm, state.conf, state.gone]);
  var changed = Object.keys(patch).length > 0, stale = !old.at || (Date.now() - Date.parse(old.at)) > 36e5;
  if (!changed && same && !P.syncReq && !stale && !extra.sheet) return false;
  var body = { sync: state, syncReq: '' };
  if (changed) body.lines = patch;
  if (extra.sheet) body.sheet = extra.sheet;
  api_('post', '/rest/v1/rpc/doc_merge', { p: 'projects/' + id, patch: body });
  return true;
}
/** Draait elke 5 minuten: zet alle gekoppelde, lopende weekenden gelijk. */
function allesGelijkzetten() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    var rows = api_('get', '/rest/v1/docs?select=path,data&or=(path.eq.catalog%2Fmain,path.like.projects%2F*)');
    var cat = {}, done = 0;
    rows.forEach(function (r) { if (r.path === 'catalog/main') { var it = (r.data && r.data.items) || {}; for (var k in it) if (it[k] && it[k].name) cat[k] = it[k]; } });
    rows.forEach(function (r) {
      var P = r.data || {};
      if (r.path.indexOf('projects/') !== 0 || !P.sheet || !P.sheet.id || P.closed || P.template) return;
      if (syncOne_(r.path.slice(9), P, cat)) done++;
    });
    console.log('Gelijkgezet: ' + done + ' weekend(en) bijgewerkt.');
  } finally { lock.releaseLock(); }
}
/** Eén keer uitvoeren: controleert de instellingen en zet de timer op elke 5 minuten. */
function instellen() {
  api_('get', '/rest/v1/docs?select=path&limit=1');
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'allesGelijkzetten') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('allesGelijkzetten').timeBased().everyMinutes(5).create();
  allesGelijkzetten();
}
