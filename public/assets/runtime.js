// Small runtime for the explorer: loads the program data, keeps the filters in the
// address bar, runs the page's calculations and drawings, and talks to the backend.
//
// Backend: Firebase (Google sign-in and Firestore) when assets/firebase-config.js holds a
// config. Picks and comments are then shared live between everyone who opens the site.
// Without a config, picks stay in this browser (with export / import) and comments are off.
(function () {
  'use strict';
  const DEFAULTS = {path: '', day: '', part: '', kind: '', track: '', country: '', industry: '', q: '', unit: 'agenda', view: 'calendar', past: '', going: '', who: '', chats: '', top: '', star: '', box: ''};
  const LS_PICKS = 'nx-neurips26-picks';
  // Firestore collections. The prefix keeps them apart from anything else in the same Firebase project.
  const COL = {picks: 'neurips2026_picks', threads: 'neurips2026_threads', votes: 'neurips2026_votes'};
  // mode: 'firebase' (shared, sign-in to write), 'local' (this browser only), 'offline' (Firebase set up but unreachable)
  const state = {talks: [], allTalks: [], talksStatus: 'loading', cols: null, picks: [], threads: new Map(), votes: new Map(), voteCounts: new Map(), mode: 'local', user: null};

  // ---- days that are over
  // A day that has ended in Sydney is left out unless "Show past days" (past=1) is on: its rows, its
  // filter option and its calendar row. Once the whole conference is over, everything shows again.
  const sydneyToday = () => {
    try { return new Intl.DateTimeFormat('en-CA', {timeZone: 'Australia/Sydney', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date()); }
    catch (e) { return ''; }
  };
  const TODAY = sydneyToday(), LAST_DAY = '2026-12-12';
  const isPast = (day) => {
    const m = /Dec (\d+)/.exec(day || '');
    return !!m && !!TODAY && TODAY <= LAST_DAY && '2026-12-' + m[1].padStart(2, '0') < TODAY;
  };

  // ---- filters and history
  // The filters live in the address bar. Every change is a step in the browser history, so Back
  // (the button in the page or the browser's own) returns to the previous view and the same place on the page.
  const fromHash = () => {
    const o = {...DEFAULTS};
    try { new URLSearchParams(location.hash.slice(1)).forEach((v, k) => { if (k in DEFAULTS) o[k] = v; }); } catch (e) {}
    if (isPast(o.day)) o.past = '1'; // a link to a day that is over opens with past days shown
    return o;
  };
  const urlOf = (pr) => {
    const q = new URLSearchParams();
    Object.entries(pr).forEach(([k, v]) => { if (v && v !== DEFAULTS[k]) q.set(k, v); });
    const s = q.toString();
    return s ? '#' + s : location.pathname + location.search;
  };
  let params = fromHash();
  try { history.scrollRestoration = 'manual'; } catch (e) {}
  const stateNow = () => { try { return history.state || {}; } catch (e) { return {}; } };
  let depth = typeof stateNow().nx === 'number' ? stateNow().nx : 0; // how many steps back are ours
  try { if (typeof stateNow().nx !== 'number') history.replaceState({nx: 0}, ''); } catch (e) {}
  let lastWasSearch = false;
  const navSubs = [];
  // note where the page is scrolled to (and each calendar day sideways) before leaving a step
  const savePlace = () => {
    try { history.replaceState({...stateNow(), nx: depth, y: Math.round(window.scrollY), calx: {...(window.NX_CALX || {})}}, ''); } catch (e) {}
  };
  // keep the saved place current while scrolling, so Forward and a reload also return to it
  let scrollT = null;
  window.addEventListener('scroll', () => { clearTimeout(scrollT); scrollT = setTimeout(savePlace, 200); }, {passive: true});
  window.NX_CALX = {...(stateNow().calx || {})};
  const go = (next) => {
    const changed = Object.keys(DEFAULTS).filter((k) => next[k] !== params[k]);
    if (!changed.length) return;
    const search = changed.length === 1 && changed[0] === 'q';
    try {
      if (search && lastWasSearch) history.replaceState({...stateNow(), nx: depth}, '', urlOf(next)); // typing is one step, not one per letter
      else { savePlace(); depth++; history.pushState({nx: depth}, '', urlOf(next)); }
    } catch (e) {}
    lastWasSearch = search;
    params = next;
    schedule();
  };
  window.addEventListener('popstate', (e) => {
    let st = e.state;
    if (!st || typeof st.nx !== 'number') { // the address was edited by hand
      depth++; st = {nx: depth};
      try { history.replaceState(st, ''); } catch (err) {}
    } else depth = st.nx;
    params = fromHash();
    lastWasSearch = false;
    window.NX_CALX = {...(st.calx || {})};
    window.NX_RESTORING = true; // tells the calendar to use the saved sideways positions
    try { refresh(); } finally { window.NX_RESTORING = false; }
    navSubs.forEach((f) => { try { f(st); } catch (err) { console.error(err); } });
    if (typeof st.y === 'number') window.scrollTo(0, st.y);
  });

  // ---- calculations and drawings
  const calcs = {}, draws = {}, onDatas = [];
  let cache = {};
  const data = (id) => {
    if (id === 'talks') return {status: state.talksStatus, data: params.past ? state.allTalks : state.talks, columns: state.cols};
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
    setParams: (o) => {
      const next = {...params};
      Object.entries(o).forEach(([k, v]) => { if (k in DEFAULTS) next[k] = v === null || v === undefined ? DEFAULTS[k] : v; });
      go(next);
    },
    resetParams: () => go({...DEFAULTS}),
  };

  // ---- program data
  // after a reload (or coming back from another site) return to where the page was scrolled to
  const restorePlace = () => requestAnimationFrame(() => requestAnimationFrame(() => {
    const y = stateNow().y;
    if (typeof y === 'number' && y > 0 && window.scrollY < 2) window.scrollTo(0, y);
  }));
  // stars from outside shortlists (data/stars.csv); the program still loads without them
  const starsFile = fetch('data/stars.csv').then((r) => (r.ok ? r.text() : '')).catch(() => '');
  // each workshop's and competition's own website and where its schedule was read (data/event_details.csv); optional too
  const eventsFile = fetch('data/event_details.csv').then((r) => (r.ok ? r.text() : '')).catch(() => '');
  Promise.all([fetch('data/program.csv').then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); }), starsFile, eventsFile])
    .then(([text, starText, eventText]) => { const all = d3.csvParse(text);
      const stars = new Map(d3.csvParse(starText).map((s) => [s.id, s]));
      const events = new Map(d3.csvParse(eventText).map((e) => [e.id, e]));
      all.forEach((r) => { const s = stars.get(r.id); r.stars = s ? +s.stars || 0 : 0; r.starwhy = s ? s.sources : '';
        const e = events.get(r.id); r.site = e ? e.site : ''; r.src = e ? e.source : ''; r.srcurl = e ? e.schedule_url : ''; r.srcday = e ? e.retrieved : ''; }); const rows = all.filter((r) => !isPast(r.day)); state.cols = all.columns; state.allTalks = all; state.talks = rows; state.talksStatus = 'ok'; schedule(); restorePlace(); })
    .catch((e) => { console.error('program data', e); state.talksStatus = 'error'; schedule(); });

  // ---- who is using the page
  const userSubs = [];
  let userKnown = false;
  const setUser = (u) => {
    state.user = u; userKnown = true;
    userSubs.forEach((f) => { try { f(u); } catch (e) { console.error(e); } });
    schedule();
  };
  const toUser = (u) => (u ? {uid: u.uid, name: u.displayName || '', email: u.email || ''} : null);

  // ---- local mode: picks in this browser
  const loadLocal = () => { try { const v = JSON.parse(localStorage.getItem(LS_PICKS) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
  const saveLocal = () => { try { localStorage.setItem(LS_PICKS, JSON.stringify(state.picks)); return true; } catch (e) { return false; } };

  // ---- Firebase mode: everyone's picks and the comment counts arrive live
  let fb = null; // {A: auth module, F: firestore module, auth, db}
  let unsubs = [];
  let listenFailed = false;
  const listen = () => {
    unsubs.forEach((u) => { try { u(); } catch (e) {} });
    listenFailed = false;
    const {F, db} = fb;
    const failed = (what) => (e) => { listenFailed = true; console.warn(what + ' unavailable:', (e && e.code) || e); };
    unsubs = [
      F.onSnapshot(F.collection(db, COL.picks), (snap) => {
        state.picks = snap.docs.map((d) => {
          const v = d.data();
          return {id: d.id, name: String(v.name || ''), color: String(v.color ?? ''), picks: String(v.picks || '')};
        });
        schedule();
      }, failed('picks')),
      F.onSnapshot(F.collection(db, COL.threads), (snap) => {
        state.threads = new Map(snap.docs.map((d) => {
          const v = d.data({serverTimestamps: 'estimate'});
          return [d.id, {count: Number(v.count) || 0, updated: v.updated && v.updated.toMillis ? v.updated.toMillis() : 0}];
        }));
        schedule();
      }, failed('comment counts')),
      F.onSnapshot(F.collection(db, COL.votes), (snap) => {
        state.votes = new Map(snap.docs.map((d) => [d.id, String(d.data().votes || '').split(',').filter(Boolean)]));
        const counts = new Map();
        state.votes.forEach((ids) => ids.forEach((id) => counts.set(id, (counts.get(id) || 0) + 1)));
        state.voteCounts = counts;
        schedule();
      }, failed('upvotes')),
    ];
  };
  const startFirebase = async (config) => {
    const base = new URL('assets/vendor/', document.baseURI).href;
    const [appM, A, F] = await Promise.all([
      import(base + 'firebase-app.js'), import(base + 'firebase-auth.js'), import(base + 'firebase-firestore.js')]);
    const app = appM.initializeApp(config);
    const auth = A.getAuth(app);
    const db = F.getFirestore(app);
    const emu = window.NX_FIREBASE_EMULATORS; // local testing only, see README
    if (emu && emu.auth) A.connectAuthEmulator(auth, emu.auth, {disableWarnings: true});
    if (emu && emu.firestore) F.connectFirestoreEmulator(db, emu.firestore.host, emu.firestore.port);
    fb = {A, F, auth, db};
    state.mode = 'firebase';
    listen();
    // wait until we know whether someone is already signed in (kept from the last visit)
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 5000);
      A.onAuthStateChanged(auth, (u) => {
        setUser(toUser(u));
        if (listenFailed) listen(); // reads may need sign-in, depending on the Firestore rules
        clearTimeout(timer); resolve();
      }, () => { clearTimeout(timer); resolve(); });
    });
  };

  const ready = (async () => {
    const config = window.NX_FIREBASE;
    if (config && config.apiKey && location.protocol !== 'file:') {
      try { await startFirebase(config); if (!userKnown) setUser(null); }
      catch (e) { console.error('Firebase could not start', e); state.mode = 'offline'; fb = null; setUser(null); }
    } else {
      state.mode = 'local';
      state.picks = loadLocal();
      setUser({uid: 'me', name: '', email: ''});
    }
    schedule();
  })();

  const needFirebase = () => { if (state.mode !== 'firebase' || !fb) throw new Error('unavailable'); };
  const needUser = () => { if (!state.user) throw new Error('signed out'); return state.user; };

  window.NXRT = {
    isPast,
    ready,
    mode: () => state.mode,
    user: () => state.user,
    // fn(user) runs once the user is known and again on every sign-in or sign-out
    onUser: (fn) => { userSubs.push(fn); if (userKnown) { try { fn(state.user); } catch (e) { console.error(e); } } },
    // Must be called straight from a click, so the browser allows the sign-in window.
    signIn: () => {
      needFirebase();
      return fb.A.signInWithPopup(fb.auth, new fb.A.GoogleAuthProvider()).then((cred) => { setUser(toUser(cred.user)); return state.user; });
    },
    signOut: () => { needFirebase(); return fb.A.signOut(fb.auth); },

    savePicks: async (obj) => {
      const u = needUser();
      const row = {name: String(obj.name || '').slice(0, 40), color: String(obj.color ?? ''), picks: String(obj.picks || '')};
      if (state.mode === 'firebase') {
        await fb.F.setDoc(fb.F.doc(fb.db, COL.picks, u.uid), {...row, updated: fb.F.serverTimestamp()});
      } else if (state.mode === 'local') {
        state.picks = state.picks.filter((r) => r.id !== u.uid).concat([{id: u.uid, ...row}]);
        if (!saveLocal()) throw new Error('not saved');
        schedule();
      } else throw new Error('unavailable');
    },

    // ---- history: Back returns to the previous view and place
    back: () => history.back(),
    canBack: () => depth > 0,
    onNav: (fn) => { navSubs.push(fn); }, // fn(state) runs after every Back / Forward
    // An overlay (the Paper talk panel) is a step too, so Back closes it.
    openOverlay: (data) => {
      try {
        if (stateNow().talk) history.replaceState({...stateNow(), talk: data}, '');
        else { savePlace(); depth++; history.pushState({nx: depth, talk: data}, ''); }
      } catch (e) {}
      schedule();
    },
    overlayOpen: () => !!stateNow().talk,
    overlay: () => stateNow().talk || null,
    dropOverlay: () => { try { const st = {...stateNow()}; delete st.talk; history.replaceState(st, ''); } catch (e) {} },

    // ---- upvotes: one document per person listing what they upvoted; the counts are added up here
    voteCount: (id) => state.voteCounts.get(id) || 0,
    hasVoted: (id) => !!state.user && (state.votes.get(state.user.uid) || []).includes(id),
    toggleVote: async (id) => {
      needFirebase();
      const u = needUser();
      const mine = new Set(state.votes.get(u.uid) || []);
      if (mine.has(id)) mine.delete(id); else mine.add(id);
      await fb.F.setDoc(fb.F.doc(fb.db, COL.votes, u.uid), {votes: Array.from(mine).join(','), updated: fb.F.serverTimestamp()});
    },
    // the n ids with the most upvotes, highest first
    topVoted: (n) => Array.from(state.voteCounts, ([id, count]) => ({id, count}))
      .filter((v) => v.count > 0).sort((a, b) => b.count - a.count || a.id.localeCompare(b.id)).slice(0, n),

    // ---- comments ("Paper talk"): one thread per paper, event or agenda slot
    talkCount: (threadId) => (state.threads.get(threadId) || {}).count || 0,
    // the n threads with the most recent comment, newest first (threads with no comments left are skipped)
    latestThreads: (n) => Array.from(state.threads, ([id, v]) => ({id, count: v.count, updated: v.updated}))
      .filter((t) => t.count > 0).sort((a, b) => b.updated - a.updated).slice(0, n),
    // cb(comments, error) runs now and on every change; returns a function that stops it
    watchComments: (threadId, cb) => {
      needFirebase();
      const {F, db} = fb;
      const q = F.query(F.collection(db, COL.threads, threadId, 'comments'), F.orderBy('at'));
      return F.onSnapshot(q, (snap) => cb(snap.docs.map((d) => {
        const v = d.data({serverTimestamps: 'estimate'});
        return {id: d.id, uid: String(v.uid || ''), name: String(v.name || ''), color: String(v.color ?? ''), text: String(v.text || ''),
          at: v.at && v.at.toMillis ? v.at.toMillis() : Date.now()};
      }), null), (e) => cb(null, e));
    },
    addComment: (threadId, c) => {
      needFirebase();
      const u = needUser();
      const {F, db} = fb;
      const batch = F.writeBatch(db);
      batch.set(F.doc(F.collection(db, COL.threads, threadId, 'comments')),
        {uid: u.uid, name: String(c.name || '').slice(0, 40), color: String(c.color ?? ''), text: String(c.text || '').slice(0, 2000), at: F.serverTimestamp()});
      batch.set(F.doc(db, COL.threads, threadId), {count: F.increment(1), updated: F.serverTimestamp()}, {merge: true});
      return batch.commit();
    },
    deleteComment: (threadId, commentId) => {
      needFirebase();
      needUser();
      const {F, db} = fb;
      const batch = F.writeBatch(db);
      batch.delete(F.doc(db, COL.threads, threadId, 'comments', commentId));
      // "updated" is left alone, so only new comments count as activity
      batch.set(F.doc(db, COL.threads, threadId), {count: F.increment(-1)}, {merge: true});
      return batch.commit();
    },

    // ---- local mode only: swap picks with colleagues as small files
    exportPicks: () => {
      const me = state.user && state.picks.find((r) => r.id === state.user.uid);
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
    removeImported: () => { state.picks = state.picks.filter((r) => r.id === 'me'); saveLocal(); schedule(); },
  };

  let resizeTimer;
  window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(refresh, 150); });
  window.addEventListener('DOMContentLoaded', schedule);
})();
