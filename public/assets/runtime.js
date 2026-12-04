// Small runtime for the explorer: loads the program data, keeps the filters in the
// address bar, runs the page's calculations and drawings, and stores picks.
// Picks are shared through /api/picks when the deployment has a store connected;
// otherwise they stay in this browser (with export / import to swap them by file).
(function () {
  'use strict';
  const DEFAULTS = {path: '', day: '', part: '', kind: '', track: '', country: '', industry: '', q: '', unit: '', view: 'calendar', going: '', who: ''};
  const LS_PICKS = 'nx-neurips26-picks';
  const LS_KEY = 'nx-neurips26-key';
  const state = {talks: [], talksStatus: 'loading', cols: null, picks: [], shared: false, myId: 'me', key: null};

  // ---- filters
  let params = {...DEFAULTS};
  try { new URLSearchParams(location.hash.slice(1)).forEach((v, k) => { if (k in DEFAULTS) params[k] = v; }); } catch (e) {}
  const writeHash = () => {
    try {
      const q = new URLSearchParams();
      Object.entries(params).forEach(([k, v]) => { if (v && v !== DEFAULTS[k]) q.set(k, v); });
      const s = q.toString();
      history.replaceState(null, '', s ? '#' + s : location.pathname + location.search);
    } catch (e) {}
  };

  // ---- calculations and drawings
  const calcs = {}, draws = {}, onDatas = [];
  let cache = {};
  const data = (id) => {
    if (id === 'talks') return {status: state.talksStatus, data: state.talks, columns: state.cols};
    if (id === 'picks') return {status: 'ok', data: state.picks};
    if (calcs[id]) {
      if (state.talksStatus !== 'ok') return {status: state.talksStatus, data: null};
      if (!(id in cache)) cache[id] = calcs[id].fn(...calcs[id].inputs.map((i) => data(i).data));
      return {status: 'ok', data: cache[id]};
    }
    return {status: 'missing', data: []};
  };
  const runDraw = (name) => {
    const d = draws[name];
    if (!d) return;
    document.querySelectorAll('[data-draw="' + name + '"]').forEach((el) => {
      if (el.closest('[hidden]')) return;
      try {
        if (typeof d === 'function') d(el);
        else { if (!el.__made) el.__made = (d.mount && d.mount(el)) || {}; if (d.update) d.update(el, el.__made); }
      } catch (e) { console.error('draw ' + name, e); }
    });
  };
  const refresh = () => {
    cache = {};
    onDatas.forEach((f) => { try { f(); } catch (e) { console.error(e); } });
    Object.keys(draws).forEach(runDraw);
    writeHash();
  };
  let pending = false;
  const schedule = () => { if (pending) return; pending = true; requestAnimationFrame(() => { pending = false; refresh(); }); };

  window.dash = {
    colors: ['#2f6fdf', '#e0612b', '#1f9d74', '#a64bd6', '#d4a20b', '#d23f6b', '#3aa7c4', '#7a8a1e', '#8c5a3c', '#5b6bd6'],
    data,
    calc: (id, o) => { calcs[id] = o; },
    draw: (name, fn) => { if (fn === undefined) { cache = {}; runDraw(name); return; } draws[name] = fn; },
    onData: (fn) => { onDatas.push(fn); },
    params: () => ({...params}),
    setParams: (o) => { Object.entries(o).forEach(([k, v]) => { params[k] = v === null || v === undefined ? (DEFAULTS[k] ?? '') : v; }); schedule(); },
    resetParams: () => { params = {...DEFAULTS}; schedule(); },
  };

  // ---- program data
  fetch('data/program.csv')
    .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
    .then((text) => { const rows = d3.csvParse(text); state.cols = rows.columns; state.talks = rows; state.talksStatus = 'ok'; schedule(); })
    .catch((e) => { console.error('program data', e); state.talksStatus = 'error'; schedule(); });

  // ---- picks
  const loadLocal = () => { try { const v = JSON.parse(localStorage.getItem(LS_PICKS) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
  const saveLocal = () => { try { localStorage.setItem(LS_PICKS, JSON.stringify(state.picks)); return true; } catch (e) { return false; } };
  const hex = (buf) => Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  // the server stores picks under a hash of a key that only this browser holds, so nobody else can overwrite them
  const publicId = async (key) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('nx:' + key))).slice(0, 20);
  const fetchShared = async () => {
    const r = await fetch('api/picks', {cache: 'no-store', headers: {Accept: 'application/json'}});
    if (!r.ok) return null;
    const j = await r.json();
    return j && j.shared && Array.isArray(j.people) ? j.people : null;
  };
  const poll = async () => {
    if (document.hidden || !state.shared) return;
    try {
      const people = await fetchShared();
      if (people && JSON.stringify(people) !== JSON.stringify(state.picks)) { state.picks = people; schedule(); }
    } catch (e) {}
  };
  const ready = (async () => {
    let people = null;
    try { if (window.crypto && crypto.subtle && location.protocol !== 'file:') people = await fetchShared(); } catch (e) {}
    if (people) {
      let key = null;
      try { key = localStorage.getItem(LS_KEY); } catch (e) {}
      if (!key) { key = hex(crypto.getRandomValues(new Uint8Array(24))); try { localStorage.setItem(LS_KEY, key); } catch (e) {} }
      state.key = key; state.myId = await publicId(key); state.shared = true; state.picks = people;
      setInterval(poll, 30000);
      document.addEventListener('visibilitychange', poll);
    } else {
      state.picks = loadLocal();
    }
    schedule();
  })();

  const db = {
    doc: () => ({
      set: async (obj) => {
        await ready;
        if (state.shared) {
          const r = await fetch('api/picks', {method: 'POST', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({key: state.key, name: obj.name, color: obj.color, picks: obj.picks})});
          if (!r.ok) throw new Error('not saved');
          const j = await r.json();
          if (j && Array.isArray(j.people)) state.picks = j.people;
        } else {
          state.picks = state.picks.filter((r) => r.id !== state.myId).concat([{id: state.myId, ...obj}]);
          if (!saveLocal()) throw new Error('not saved');
        }
        schedule();
      },
    }),
  };
  const user = {id: async () => { await ready; return state.myId; }, profiles: async () => ({})};

  window.NXRT = {
    ready,
    mode: () => (state.shared ? 'shared' : 'local'),
    use: async (name) => { await ready; return name === 'db' ? db : name === 'user' ? user : null; },
    // local mode only: swap picks with colleagues as small files
    exportPicks: () => {
      const me = state.picks.find((r) => r.id === state.myId);
      if (!me) return false;
      const blob = new Blob([JSON.stringify({neuripsPicks: 1, name: me.name, color: me.color, picks: me.picks}, null, 1)], {type: 'application/json'});
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'neurips2026-picks-' + String(me.name || 'me').replace(/[^\w-]+/g, '_') + '.json';
      document.body.append(a); a.click(); a.remove();
      return true;
    },
    importPicks: async (files) => {
      let n = 0;
      for (const f of files) {
        try {
          const o = JSON.parse(await f.text());
          if (!o || !o.neuripsPicks || !o.name) continue;
          const id = 'imp-' + String(o.name).toLowerCase().replace(/[^\w]+/g, '-');
          state.picks = state.picks.filter((r) => r.id !== id).concat([{id, name: String(o.name), color: String(o.color ?? ''), picks: String(o.picks || '')}]);
          n++;
        } catch (e) {}
      }
      saveLocal(); schedule();
      return n;
    },
    removeImported: () => { state.picks = state.picks.filter((r) => r.id === state.myId); saveLocal(); schedule(); },
  };

  let resizeTimer;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(refresh, 150); });
  window.addEventListener('DOMContentLoaded', schedule);
})();
