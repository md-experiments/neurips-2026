// Page logic for the NeurIPS 2026 Sydney explorer. Runs on the small runtime in runtime.js (dash, NXRT).

// ===== Shared helpers and calculations =====
window.NX = {
  ALL_DAYS: ['Sun Dec 6', 'Mon Dec 7', 'Tue Dec 8', 'Wed Dec 9', 'Thu Dec 10', 'Fri Dec 11', 'Sat Dec 12'],
  // days that are over are left out unless "Show past days" is on
  get DAYS() { return dash.params().past ? NX.ALL_DAYS : NX.COMING_DAYS; },
  PARTS: ['All day', 'Morning', 'Afternoon', 'Evening'],
  fmt: d3.format(','),
  pathOf(p) { return p.path ? String(p.path).split('|').filter(Boolean) : []; },
  agenda(p) { return p.unit !== 'paper'; }, // agenda slots are the default; 'paper' counts every paper and talk
  color(i) { const c = dash.colors; return c[((+i || 0) % c.length + c.length) % c.length]; },
  // item id -> [{uid, name, color}] from the saved picks
  goingMap(picks) {
    const m = new Map();
    (picks || []).forEach((r) => {
      const who = {uid: r.id, name: r.name || 'Someone', color: r.color};
      String(r.picks || '').split(',').filter(Boolean).forEach((id) => {
        if (!m.has(id)) m.set(id, []);
        m.get(id).push(who);
      });
    });
    return m;
  },
  people(rows, gm) {
    const out = new Map();
    rows.forEach((r) => (gm.get(r.id) || []).forEach((w) => {
      if (!out.has(w.uid)) out.set(w.uid, {...w, n: 0});
      out.get(w.uid).n++;
    }));
    return Array.from(out.values()).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  },
  when(ms) { return new Date(ms).toLocaleString([], {month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'}); },
  // id of the comment thread that belongs to an agenda slot (papers and events use their own id)
  slotId(box) { return 'slot-' + String(box).replace(/[^\w.-]+/g, '_'); },
  // the 10 Paper talk threads with the most recent comment, newest first
  latestChats() { return NXRT.latestThreads(10); },
  // Bring the list into view once the page has been redrawn for the new filters (the calendar above it changes height).
  toList() {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      document.querySelectorAll('#list').forEach((e) => e.scrollIntoView({behavior: 'smooth', block: 'start'}));
    }));
  },
  // A workshop or competition is one agenda slot whose own row comes first, followed by what happens inside it
  // (talks, panels, poster sessions, papers). head() is that own row when the slot has anything inside.
  head(all, box) { return all && all.length > 1 ? all.find((r) => r.id === box) || null : null; },
  isInside(r) { return r.id !== r.box && /^(Workshop|Competition) /.test(r.kind); },
  // open one workshop: its own agenda in the calendar and everything inside it in the list
  openBox(f) {
    window.NX_LIMIT = 100;
    dash.setParams({box: f.box, day: null, part: null, kind: null, unit: 'paper', view: 'calendar', chats: null, top: null});
    requestAnimationFrame(() => requestAnimationFrame(() => {
      document.querySelectorAll('#inside').forEach((e) => e.scrollIntoView({behavior: 'smooth', block: 'start'}));
    }));
  },
  insideBtn(f, n) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'nx-link';
    b.textContent = 'See inside' + (n ? ' (' + NX.fmt(n) + ')' : '');
    b.title = 'The talks, panels, poster sessions and papers inside ' + f.boxtitle;
    b.onclick = () => NX.openBox(f);
    return b;
  },
  // Special lists: "Latest chats" (p.chats) and "Most upvoted" (p.top). Ids in the order they are shown.
  special(p) { return p.chats ? 'chats' : p.top ? 'top' : ''; },
  specialList(p) {
    return p.chats ? NX.latestChats().map((t) => ({id: t.id, last: t.updated}))
      : p.top ? NXRT.topVoted(20).map((v) => ({id: v.id, votes: v.count})) : [];
  },
  // One entry per listed id, in that order, after every other filter.
  // The id of a paper or event gives {item}; the id of an agenda slot gives {slot: the items inside}.
  specialRows(talks, p, gm) {
    const base = NX.match(talks, p, gm, ['special']);
    const byId = new Map(base.map((r) => [r.id, r]));
    const bySlot = d3.group(base, (r) => NX.slotId(r.box));
    const out = [];
    NX.specialList(p).forEach((t) => {
      if (byId.has(t.id)) out.push({entry: t, item: byId.get(t.id)});
      else if (bySlot.has(t.id)) out.push({entry: t, slot: bySlot.get(t.id)});
    });
    return out;
  },
  // rows matching every filter except the ones named in skip
  match(rows, p, gm, skip) {
    skip = skip || [];
    const only = NX.special(p) && !skip.includes('special') ? new Set(NX.specialList(p).map((t) => t.id)) : null;
    const q = (p.q || '').trim().toLowerCase();
    const path = NX.pathOf(p);
    return rows.filter((r) =>
      (skip.includes('day') || !p.day || r.day === p.day) &&
      (skip.includes('part') || !p.part || r.part === p.part) &&
      (!p.kind || r.kind === p.kind) &&
      (!p.box || r.box === p.box) &&
      (!p.track || r.track === p.track) &&
      (!p.country || r.country === p.country) &&
      (skip.includes('industry') || !p.industry || r.industry === p.industry) &&
      (skip.includes('path') || ((!path[0] || r.l1 === path[0]) && (!path[1] || r.l2 === path[1]) && (!path[2] || r.l3 === path[2]))) &&
      (!p.going || gm.has(r.id)) &&
      (!p.star || r.stars > 0) &&
      (!only || only.has(r.id)) &&
      (!p.who || (gm.get(r.id) || []).some((w) => w.uid === p.who)) &&
      (!q || (r.title || '').toLowerCase().includes(q) || (r.authors || '').toLowerCase().includes(q)));
  },
  // papers/talks, or distinct agenda slots (a poster session counts once)
  count(rows, p) { return NX.agenda(p) ? new Set(rows.map((r) => r.box)).size : rows.length; },
  // ★ per shortlist that picked the paper; the tooltip names the shortlists
  stars(r) {
    const s = document.createElement('span'); s.className = 'nx-stars';
    s.textContent = '★'.repeat(r.stars);
    s.title = 'Picked by: ' + r.starwhy;
    s.setAttribute('role', 'img');
    s.setAttribute('aria-label', r.stars + (r.stars === 1 ? ' star' : ' stars') + ', picked by ' + r.starwhy);
    return s;
  },
  // for an agenda slot: how many starred papers are inside
  starsInside(rs) {
    const n = rs.filter((r) => r.stars > 0).length;
    if (!n) return null;
    const s = document.createElement('div'); s.className = 'nx-stars-in';
    s.textContent = '★ ' + n + ' starred inside';
    s.title = rs.filter((r) => r.stars > 0).map((r) => '★'.repeat(r.stars) + ' ' + r.title).join('\n');
    return s;
  },
  chip(w, extra) {
    const s = document.createElement('span'); s.className = 'nx-chip';
    const d = document.createElement('span'); d.className = 'nx-dot'; d.style.background = NX.color(w.color);
    const t = document.createElement('span'); t.textContent = w.name + (extra ? ' · ' + extra : '');
    s.append(d, t); return s;
  },
};

dash.calc('kpis', {
  title: 'Totals for the current selection',
  description: 'Counts of items (or agenda slots) matching the filters and the selected topic branch, and the number of people going to any of them.',
  inputs: ['talks', 'picks'],
  fn: (talks, picks) => {
    const p = dash.params(), gm = NX.goingMap(picks);
    const m = NX.match(talks, p, gm);
    const c = (...k) => NX.count(m.filter((r) => k.includes(r.kind)), p);
    return [{items: NX.special(p) ? NX.specialRows(talks, p, gm).length : NX.count(m, p), papers: c('Poster', 'Spotlight', 'Oral'), orals: c('Oral'), wst: NX.count(m.filter((r) => /^(Workshop|Tutorial)/.test(r.kind)), p),
      other: NX.count(m.filter((r) => !/^(Poster|Spotlight|Oral|Workshop|Tutorial)/.test(r.kind)), p),
      people: NX.people(m, gm).length}];
  },
});

dash.calc('branches', {
  title: 'Branches under the selected topic',
  description: 'Each child branch of the selected topic with its number of matching items (or agenda slots) and the people going to something in it.',
  inputs: ['talks', 'picks'],
  fn: (talks, picks) => {
    const p = dash.params(), gm = NX.goingMap(picks);
    const depth = NX.pathOf(p).length;
    if (depth >= 3) return [];
    const key = ['l1', 'l2', 'l3'][depth];
    const sub = ['l2', 'l3', null][depth];
    const g = d3.group(NX.match(talks, p, gm), (r) => r[key]);
    return Array.from(g, ([branch, rs]) => {
      const kids = sub ? d3.rollups(rs, (v) => NX.count(v, p), (r) => r[sub]).sort((a, b) => b[1] - a[1]) : [];
      const ppl = NX.people(rs, gm);
      return {
        branch,
        count: NX.count(rs, p),
        orals: NX.count(rs.filter((r) => r.kind === 'Oral'), p),
        events: NX.count(rs.filter((r) => r.kind === 'Workshop' || r.kind === 'Tutorial'), p),
        children: kids.length,
        top: kids.slice(0, 3).map((k) => k[0]).join(', '),
        people: ppl.length,
        who: JSON.stringify(ppl.map((w) => [w.name, w.color, w.n])),
      };
    }).sort((a, b) => b.count - a.count);
  },
});

dash.calc('industries', {
  title: 'Industries',
  description: 'Each industry with its number of matching items (or agenda slots), ignoring the industry filter itself.',
  inputs: ['talks', 'picks'],
  fn: (talks, picks) => {
    const p = dash.params(), gm = NX.goingMap(picks);
    const g = d3.group(NX.match(talks, p, gm, ['industry']), (r) => r.industry || 'Untagged');
    const general = (n) => (/^General/.test(n) ? 1 : 0);
    const out = Array.from(g, ([industry, rs]) => ({industry, count: NX.count(rs, p)}));
    if (p.industry && !g.has(p.industry)) out.push({industry: p.industry, count: 0});
    return out.sort((a, b) => general(a.industry) - general(b.industry) || b.count - a.count);
  },
});

dash.calc('slots', {
  title: 'Sessions by day and time of day',
  description: 'Matching items (or agenda slots) in the selected branch per day and time of day, ignoring the day and time filters.',
  inputs: ['talks', 'picks'],
  fn: (talks, picks) => {
    const p = dash.params(), gm = NX.goingMap(picks);
    const m = NX.match(talks, p, gm, ['day', 'part']);
    const out = [];
    NX.DAYS.forEach((day) => NX.PARTS.forEach((part) => {
      if (!talks.some((r) => r.day === day && r.part === part)) return;
      out.push({slot: day + ' · ' + part, day, part, count: NX.count(m.filter((r) => r.day === day && r.part === part), p)});
    }));
    return out;
  },
});

// ===== Who I am, and saving my picks =====
// ME.ready is true when picks can be saved for someone: signed in (Firebase) or always (local mode).
window.ME = {uid: null, ready: false, profileName: ''};
window.NX_SHOW = (id, on) => document.querySelectorAll('#' + id).forEach((p) => { p.hidden = !on; });
window.NX_MYROW = () => {
  const d = dash.data('picks');
  return (d.status === 'ok' ? d.data : []).find((r) => r.id === ME.uid) || null;
};
// Opens the Google sign-in window. Must run straight from a click. Returns true when signed in.
window.NX_SIGNIN = async () => {
  const say = (t) => document.querySelectorAll('#signin-failed').forEach((p) => { p.textContent = t; p.hidden = !t; });
  try { await NXRT.signIn(); say(''); return true; } catch (e) {
    const code = (e && e.code) || '';
    say(code === 'auth/unauthorized-domain' ? "Sign-in is not set up for this address yet: add this site's domain to the Firebase project's authorised domains."
      : code === 'auth/operation-not-allowed' ? 'Sign-in is not set up yet: enable Google as a sign-in provider in the Firebase project.'
      : code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request' ? ''
      : code === 'auth/popup-blocked' ? 'Your browser blocked the sign-in window. Allow pop-ups for this site and try again.'
      : code === 'auth/network-request-failed' || code === 'auth/internal-error' ? "Couldn't reach Google to sign in. Check your connection and try again."
      : "Sign-in didn't work. Please try again.");
    return false;
  }
};
// The name shown next to my picks and comments.
window.NX_MYNAME = () => {
  const mine = NX_MYROW();
  const input = document.querySelector('.nx-name');
  return ((input && input.value) || (mine && mine.name) || ME.profileName || '').trim();
};
window.NX_SAVE = async (change) => {
  if (!ME.ready) {
    if (NXRT.mode() !== 'firebase') { NX_SHOW('unsaved', true); return; }
    if (!(await NX_SIGNIN())) return;
  }
  const mine = NX_MYROW();
  const input = document.querySelector('.nx-name');
  const name = NX_MYNAME();
  const picks = new Set(String((mine && mine.picks) || '').split(',').filter(Boolean));
  let color = mine ? mine.color : null;
  if (color === null || color === undefined || color === '') {
    const used = new Set((dash.data('picks').data || []).map((r) => String(r.color)));
    color = String(dash.colors.findIndex((c, i) => !used.has(String(i))));
    if (color === '-1') color = String(Math.floor(Math.random() * dash.colors.length));
  }
  if (change.toggle) {
    if (!name) { NX_SHOW('needname', true); input && input.focus(); return; }
    picks.has(change.toggle) ? picks.delete(change.toggle) : picks.add(change.toggle);
  }
  if (change.color !== undefined) color = String(change.color);
  if (!name && !picks.size) return;
  NX_SHOW('needname', false);
  let ok = true;
  try { await NXRT.savePicks({name, color, picks: Array.from(picks).join(',')}); } catch (e) { ok = false; }
  NX_SHOW('unsaved', !ok);
};
// +1 on a paper, event or agenda slot. It only says "interesting", not "going".
window.NX_VOTE = async (id) => {
  if (!ME.ready) {
    if (NXRT.mode() !== 'firebase') return;
    if (!(await NX_SIGNIN())) return;
  }
  let ok = true;
  try { await NXRT.toggleVote(id); } catch (e) { ok = false; }
  NX_SHOW('unsaved', !ok);
};

NX.COMING_DAYS = NX.ALL_DAYS.filter((d) => !NXRT.isPast(d));

// ===== Controls: listeners only; values follow the filters =====
(function () {
  const dayOptions = Array.from(document.querySelectorAll('.nx-filters select[data-f="day"] option'));
  const sync = () => {
    const p = dash.params();
    // the day filter lists past days only while they are shown
    const sel = document.querySelector('.nx-filters select[data-f="day"]');
    if (sel && sel.dataset.past !== String(!!p.past)) {
      sel.dataset.past = String(!!p.past);
      sel.replaceChildren(...dayOptions.filter((o) => p.past || !NXRT.isPast(o.value)));
    }
    document.querySelectorAll('#nx-past').forEach((b) => { b.setAttribute('aria-pressed', String(!!p.past)); b.hidden = NX.COMING_DAYS.length === NX.ALL_DAYS.length; });
    document.querySelectorAll('.nx-filters select[data-f]').forEach((s) => {
      if (document.activeElement !== s) s.value = p[s.dataset.f] || '';
    });
    document.querySelectorAll('.nx-search').forEach((i) => {
      if (document.activeElement !== i) i.value = p.q || '';
    });
    const cur = {view: p.view === 'hierarchy' ? 'hierarchy' : 'calendar', unit: p.unit === 'paper' ? 'paper' : 'agenda'};
    document.querySelectorAll('.nx-seg').forEach((b) => {
      b.setAttribute('aria-pressed', String((b.dataset.v || '') === cur[b.dataset.p]));
    });
    document.querySelectorAll('#going-only').forEach((c) => { c.checked = !!p.going; });
    document.querySelectorAll('#nx-star').forEach((b) => { b.setAttribute('aria-pressed', String(!!p.star)); });
    document.querySelectorAll('#nx-chats').forEach((b) => { b.setAttribute('aria-pressed', String(!!p.chats)); b.hidden = NXRT.mode() !== 'firebase'; });
    document.querySelectorAll('#nx-top').forEach((b) => { b.setAttribute('aria-pressed', String(!!p.top)); b.hidden = NXRT.mode() !== 'firebase'; });
    document.querySelectorAll('#list-title').forEach((e) => { e.textContent = p.chats ? 'Latest chats' : p.top ? 'Most upvoted' : 'Sessions in this branch'; });
    document.querySelectorAll('#nx-back').forEach((b) => { b.disabled = !NXRT.canBack(); });
    const cal = cur.view === 'calendar';
    document.querySelectorAll('#hier').forEach((e) => { e.hidden = cal; });
    document.querySelectorAll('#calendar').forEach((e) => { e.hidden = !cal; });
    const mine = window.ME && ME.uid ? NX_MYROW() : null;
    document.querySelectorAll('.nx-name').forEach((i) => {
      if (document.activeElement !== i && !i.dataset.touched) i.value = (mine && mine.name) || (window.ME && ME.profileName) || '';
    });
  };
  window.NX_SYNC = sync;
  document.querySelectorAll('.nx-filters select[data-f]').forEach((s) => {
    if (s.dataset.draw) return;
    s.addEventListener('change', () => { window.NX_LIMIT = 100; dash.setParams({[s.dataset.f]: s.value || null}); });
  });
  document.querySelectorAll('.nx-seg').forEach((b) => b.addEventListener('click', () => {
    window.NX_LIMIT = 100; dash.setParams({[b.dataset.p]: b.dataset.v || null});
  }));
  // "See latest chats" and "Most upvoted": one at a time
  [['#nx-chats', 'chats', 'top'], ['#nx-top', 'top', 'chats']].forEach(([sel, key, other]) => {
    document.querySelectorAll(sel).forEach((b) => b.addEventListener('click', () => {
      const on = !dash.params()[key];
      window.NX_LIMIT = 100;
      dash.setParams({[key]: on ? '1' : null, [other]: null});
      // the sorted list is below the calendar, so bring it into view
      if (on) NX.toList();
    }));
  });
  // "Starred": only papers picked by outside shortlists
  document.querySelectorAll('#nx-star').forEach((b) => b.addEventListener('click', () => {
    window.NX_LIMIT = 100;
    const on = !dash.params().star;
    // list the starred papers themselves, not the sessions they are in
    dash.setParams(on ? {star: '1', unit: 'paper', chats: null, top: null} : {star: null});
    if (on) NX.toList();
  }));
  // "Show past days": off by default; turning it off also drops a filter on a past day
  document.querySelectorAll('#nx-past').forEach((b) => b.addEventListener('click', () => {
    const p = dash.params();
    window.NX_LIMIT = 100;
    dash.setParams(p.past ? {past: null, day: NXRT.isPast(p.day) ? null : p.day} : {past: '1'});
  }));
  document.querySelectorAll('#nx-back').forEach((b) => b.addEventListener('click', () => NXRT.back()));
  document.querySelectorAll('#going-only').forEach((c) => c.addEventListener('change', () => {
    window.NX_LIMIT = 100; dash.setParams({going: c.checked ? '1' : null});
  }));
  let t;
  document.querySelectorAll('.nx-search').forEach((i) => i.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(() => { window.NX_LIMIT = 100; dash.setParams({q: i.value.trim() || null}); }, 250);
  }));
  document.querySelectorAll('.nx-name').forEach((i) => {
    i.addEventListener('input', () => { i.dataset.touched = '1'; });
    i.addEventListener('change', () => { if (NX_MYROW() || i.value.trim()) NX_SAVE({}); });
  });
  document.querySelectorAll('#reset').forEach((b) => b.addEventListener('click', () => { window.NX_LIMIT = 100; dash.resetParams(); }));
  document.querySelectorAll('#more').forEach((b) => b.addEventListener('click', () => { window.NX_LIMIT = (window.NX_LIMIT || 100) + 100; dash.draw('rows'); dash.draw('listnote'); }));
  dash.onData(sync);
})();

// ===== Drawings =====
const unskel = (el, id) => { if (dash.data(id).status !== 'loading') el.classList.remove('dash-skeleton'); };
const picksRows = () => { const d = dash.data('picks'); return d.status === 'ok' ? d.data : []; };
const goBtn = (id) => {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'nx-go';
  const mine = window.ME && ME.uid ? NX_MYROW() : null;
  const on = !!mine && String(mine.picks || '').split(',').includes(id);
  b.setAttribute('aria-pressed', String(on));
  b.textContent = on ? '✓ Going' : '+ Going';
  // signed out on a shared site: the button still works, and asks you to sign in first
  b.disabled = !(ME.ready || NXRT.mode() === 'firebase');
  b.title = b.disabled ? 'Adding yourself is not available right now' : (ME.ready ? '' : 'Sign in to add yourself');
  b.onclick = () => NX_SAVE({toggle: id});
  return b;
};
// +1 for "interesting". The id is a paper or event id, or an agenda slot id (NX.slotId).
const voteBtn = (id) => {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'nx-vote';
  const n = NXRT.voteCount(id), mine = NXRT.hasVoted(id);
  b.textContent = n ? '▲ ' + NX.fmt(n) : '▲';
  b.setAttribute('aria-pressed', String(mine));
  b.setAttribute('aria-label', (mine ? 'Remove your upvote' : 'Upvote') + ' (' + n + (n === 1 ? ' upvote' : ' upvotes') + ')');
  b.title = mine ? 'You upvoted this. Click to take it back.' : 'Upvote: this looks interesting';
  b.hidden = NXRT.mode() !== 'firebase';
  b.onclick = () => NX_VOTE(id);
  return b;
};
// Opens the comment thread for a paper, event or agenda slot. Shown only when comments are available.
const talkBtn = (thread) => {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'nx-talk';
  const n = NXRT.talkCount(thread.id);
  b.textContent = n ? '💬 ' + NX.fmt(n) : '💬';
  b.setAttribute('aria-label', 'Paper talk: ' + (n ? n + (n === 1 ? ' comment' : ' comments') : 'no comments yet'));
  b.title = 'Paper talk: comments and notes';
  if (n) b.dataset.has = '';
  b.hidden = NXRT.mode() !== 'firebase';
  b.onclick = () => NX_TALK.open(thread);
  return b;
};
const slotThread = (box, title, f, n) => ({id: NX.slotId(box), title,
  sub: [f.day, f.time, f.room, n ? NX.fmt(n) + ' inside' : ''].filter(Boolean).join(' · '), url: '', items: null, box});
const itemThread = (r) => ({id: r.id, title: r.title, sub: [r.kind, r.day, r.time, r.room].filter(Boolean).join(' · '), url: r.url, items: [r.id]});

dash.draw('swatches', (el) => {
  const mine = window.ME && ME.uid ? NX_MYROW() : null;
  el.replaceChildren(...dash.colors.map((c, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'nx-sw'; b.style.background = c;
    b.setAttribute('aria-label', 'Colour ' + (i + 1));
    b.setAttribute('aria-pressed', String(!!mine && String(mine.color) === String(i)));
    b.disabled = !ME.ready;
    b.onclick = () => NX_SAVE({color: i});
    return b;
  }));
});

dash.draw('mestatus', (el) => {
  if (!ME.ready) { el.textContent = ''; return; }
  const mine = NX_MYROW();
  const n = mine ? String(mine.picks || '').split(',').filter(Boolean).length : 0;
  el.textContent = n ? 'You have picked ' + NX.fmt(n) + (n === 1 ? ' item.' : ' items.') + ' Filter by your name to see them.' : 'Pick papers and events with “+ Going”.';
});

dash.draw('country', (sel) => {
  const t = dash.data('talks');
  const rows = t.status === 'ok' ? t.data : [];
  const counts = d3.rollups(rows.filter((r) => r.country), (v) => v.length, (r) => r.country).sort((a, b) => b[1] - a[1]);
  sel.replaceChildren(new Option('All countries', ''), ...counts.map(([c, n]) => new Option(c + ' (' + NX.fmt(n) + ')', c)));
  sel.value = dash.params().country || '';
  sel.onchange = () => { window.NX_LIMIT = 100; dash.setParams({country: sel.value || null}); };
});

['kind', 'track'].forEach((f) => {
  dash.draw(f, (sel) => {
    const t = dash.data('talks');
    const rows = t.status === 'ok' ? t.data : [];
    const counts = d3.rollups(rows.filter((r) => r[f]), (v) => v.length, (r) => r[f]).sort((a, b) => b[1] - a[1]);
    sel.replaceChildren(new Option(f === 'kind' ? 'All types' : 'All tracks', ''), ...counts.map(([c, n]) => new Option(c + ' (' + NX.fmt(n) + ')', c)));
    sel.value = dash.params()[f] || '';
    sel.onchange = () => { window.NX_LIMIT = 100; dash.setParams({[f]: sel.value || null}); };
  });
});

dash.draw('who', (sel) => {
  const rows = picksRows().filter((r) => String(r.picks || '').length);
  sel.replaceChildren(new Option('Anyone', ''), ...rows.map((r) => new Option((r.name || 'Someone') + ' (' + String(r.picks).split(',').filter(Boolean).length + ')', r.id))
    .sort((a, b) => a.text.localeCompare(b.text)));
  sel.value = dash.params().who || '';
  sel.onchange = () => { window.NX_LIMIT = 100; dash.setParams({who: sel.value || null}); };
});

[['k-items', 'items'], ['k-orals', 'orals'], ['k-post', 'papers'], ['k-ws', 'wst'], ['k-tut', 'other'], ['k-ppl', 'people']].forEach(([name, f]) => {
  dash.draw(name, (el) => {
    unskel(el, 'kpis');
    const k = dash.data('kpis');
    el.textContent = k.status === 'ok' && k.data && k.data[0] ? NX.fmt(k.data[0][f]) : (k.status === 'error' ? 'n/a' : '—');
  });
});

dash.draw('unitnote', (el) => {
  const p = dash.params();
  el.textContent = p.view !== 'hierarchy'
    ? 'The calendar always shows agenda slots. "Count by" changes the totals above and the list below.'
    : NX.agenda(p)
      ? 'Each box on the official agenda counts once. A poster session is one slot however many papers it holds, so branch counts can add up to more than the total.'
      : 'Every paper, oral talk, workshop, tutorial and event counts once.';
});

dash.draw('lede', (el) => {
  const k = dash.data('kpis'), b = dash.data('branches'), t = dash.data('talks');
  if (t.status === 'error') { el.textContent = 'The program data failed to load.'; return; }
  if (!(k.status === 'ok' && b.status === 'ok' && t.status === 'ok') || !k.data) { el.textContent = '—'; return; }
  const p = dash.params();
  const path = NX.pathOf(p);
  const where = path.length ? path[path.length - 1] : 'the Sydney program';
  const top = b.data[0];
  const n = k.data[0].items;
  if (p.chats) {
    el.textContent = n ? 'Showing the ' + (n === 1 ? 'most recently active Paper talk thread' : n + ' most recently active Paper talk threads') + ', and only the papers and events they are about.'
      : 'No Paper talk to show yet.';
    return;
  }
  if (p.top) {
    el.textContent = n ? 'Showing the ' + (n === 1 ? 'most upvoted session' : n + ' most upvoted sessions') + ', highest first.' : 'Nothing has been upvoted yet.';
    return;
  }
  const unit = NX.agenda(p) ? ' agenda slots' : ' papers, talks and events';
  let s = NX.fmt(n) + ' of ' + NX.fmt(NX.count(t.data, p)) + unit + ' match in ' + where + (p.industry ? ', industry: ' + p.industry : '') + '.';
  if (top && n) s += ' The largest topic branch is ' + top.branch + ' (' + NX.fmt(top.count) + ', ' + Math.round(100 * top.count / n) + '%).';
  el.textContent = s;
});

dash.draw('industries', (el) => {
  const d = dash.data('industries');
  el.replaceChildren();
  const msg = (txt) => { const q = document.createElement('p'); q.className = 'nx-muted'; q.textContent = txt; el.append(q); };
  if (d.status === 'error') return msg('Industry counts failed to load.');
  if (d.status !== 'ok' || !d.data) return msg('—');
  const p = dash.params();
  const max = d3.max(d.data.filter((x) => !/^General/.test(x.industry)), (x) => x.count) || 1;
  d.data.forEach((x, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'nx-ind';
    b.setAttribute('aria-pressed', String(p.industry === x.industry));
    const name = document.createElement('span'); name.textContent = x.industry;
    const n = document.createElement('span'); n.className = 'nx-ind-n'; n.textContent = NX.fmt(x.count);
    n.dataset.source = 'industries'; n.dataset.field = 'count'; n.dataset.row = String(i);
    const bar = document.createElement('span'); bar.className = 'nx-bar';
    const fill = document.createElement('i'); fill.style.width = Math.min(100, 100 * x.count / max) + '%'; fill.style.background = dash.colors[0]; bar.append(fill);
    b.append(name, n, bar);
    b.onclick = () => { window.NX_LIMIT = 100; dash.setParams({industry: p.industry === x.industry ? null : x.industry}); };
    el.append(b);
  });
});

dash.draw('crumbs', (el) => {
  const path = NX.pathOf(dash.params());
  const parts = ['All topics', ...path];
  el.replaceChildren();
  parts.forEach((name, i) => {
    if (i) { const s = document.createElement('span'); s.className = 'nx-sep'; s.textContent = '›'; el.append(s); }
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'nx-crumb'; b.textContent = name;
    if (i === parts.length - 1) b.setAttribute('aria-current', 'page');
    else b.onclick = () => { window.NX_LIMIT = 100; dash.setParams({path: path.slice(0, i).join('|') || null}); };
    el.append(b);
  });
});

dash.draw('here', (el) => {
  const t = dash.data('talks');
  el.replaceChildren();
  if (t.status !== 'ok') return;
  const p = dash.params(), gm = NX.goingMap(picksRows());
  if (!NX.pathOf(p).length) return;
  const ppl = NX.people(NX.match(t.data, p, gm), gm);
  if (!ppl.length) return;
  const l = document.createElement('span'); l.className = 'nx-label'; l.textContent = 'Going here:';
  el.append(l, ...ppl.map((w) => NX.chip(w, w.n > 1 ? w.n : '')));
});

dash.draw('branches', (el) => {
  const b = dash.data('branches');
  const path = NX.pathOf(dash.params());
  el.replaceChildren();
  const msg = (txt) => { const p = document.createElement('p'); p.className = 'nx-muted'; p.textContent = txt; el.append(p); };
  if (b.status === 'error') return msg('Topic counts failed to load.');
  if (b.status !== 'ok' || !b.data) return msg('—');
  if (path.length >= 3) return msg('This is the most detailed level. Everything in this theme is listed below.');
  if (!b.data.length) return msg('Nothing matches these filters in this branch.');
  const max = d3.max(b.data, (d) => d.count) || 1;
  const color = dash.colors[Math.min(path.length, dash.colors.length - 1)];
  b.data.forEach((d, i) => {
    const row = document.createElement('button');
    row.type = 'button'; row.className = 'nx-row';
    row.setAttribute('aria-label', d.branch + ', ' + d.count + ', ' + d.people + ' people going. Drill down.');
    const name = document.createElement('span'); name.className = 'nx-row-name'; name.textContent = d.branch;
    const ppl = document.createElement('span'); ppl.className = 'nx-ppl'; ppl.textContent = '👥 ' + d.people;
    ppl.dataset.source = 'branches'; ppl.dataset.field = 'people'; ppl.dataset.row = String(i);
    if (!d.people) ppl.dataset.zero = '';
    const n = document.createElement('span'); n.className = 'nx-row-n'; n.textContent = NX.fmt(d.count);
    n.dataset.source = 'branches'; n.dataset.field = 'count'; n.dataset.row = String(i);
    const bar = document.createElement('span'); bar.className = 'nx-bar';
    const fill = document.createElement('i'); fill.style.width = (100 * d.count / max) + '%'; fill.style.background = color; bar.append(fill);
    const meta = document.createElement('span'); meta.className = 'nx-row-meta';
    const bits = [];
    if (d.orals) bits.push(d.orals + ' oral' + (d.orals > 1 ? 's' : ''));
    if (d.events) bits.push(d.events + ' workshop/tutorial' + (d.events > 1 ? 's' : ''));
    if (d.children && path.length < 2) bits.push(d.children + ' sub-branches: ' + d.top + (d.children > 3 ? '…' : ''));
    meta.textContent = bits.join(' · ');
    row.append(name, ppl, n, bar, meta);
    if (path.length >= 1 && d.people) {
      const chips = document.createElement('span'); chips.className = 'nx-chips';
      let who = [];
      try { who = JSON.parse(d.who); } catch (e) { who = []; }
      who.forEach(([nm, c, k]) => chips.append(NX.chip({name: nm, color: c}, k > 1 ? k : '')));
      row.append(chips);
    }
    row.onclick = () => { window.NX_LIMIT = 100; dash.setParams({path: [...path, d.branch].join('|')}); };
    el.append(row);
  });
});

dash.draw('slots', {
  mount: () => ({}),
  update: (el) => {
    const s = dash.data('slots');
    el.replaceChildren();
    if (s.status === 'error') { const p = document.createElement('p'); p.textContent = 'Schedule counts failed to load.'; el.append(p); return; }
    if (s.status !== 'ok' || !s.data) { el.textContent = '—'; return; }
    const p = dash.params();
    const data = s.data;
    const W = el.clientWidth || 320;
    const rowH = 22, labelW = Math.min(170, W * 0.45), right = 44;
    const H = data.length * rowH + 8;
    const x = d3.scaleLinear().domain([0, d3.max(data, (d) => d.count) || 1]).range([0, Math.max(10, W - labelW - right)]);
    const svg = d3.select(el).append('svg').attr('width', W).attr('height', H).attr('role', 'img')
      .attr('aria-label', 'Count per day and time of day: ' + data.map((d) => d.slot + ' ' + d.count).join(', '));
    const tip = d3.select(el).append('div').attr('class', 'nx-tip').style('opacity', 0);
    const g = svg.selectAll('g').data(data).join('g').attr('transform', (d, i) => `translate(0,${i * rowH + 4})`)
      .style('cursor', 'pointer')
      .on('click', (e, d) => {
        const same = p.day === d.day && p.part === d.part;
        window.NX_LIMIT = 100;
        dash.setParams(same ? {day: null, part: null} : {day: d.day, part: d.part});
      })
      .on('mousemove', (e, d) => {
        const [mx, my] = d3.pointer(e, el);
        tip.style('opacity', 1).text(d.slot + ': ' + NX.fmt(d.count))
          .style('left', Math.min(mx + 10, W - 170) + 'px').style('top', (my - 30) + 'px');
      })
      .on('mouseleave', () => tip.style('opacity', 0));
    const active = (d) => (!p.day || p.day === d.day) && (!p.part || p.part === d.part);
    g.append('text').attr('x', 0).attr('y', rowH / 2 + 1).attr('dominant-baseline', 'middle')
      .text((d) => d.day + ' · ' + d.part.toLowerCase());
    g.append('rect').attr('x', labelW).attr('y', 3).attr('height', rowH - 8).attr('rx', 2)
      .attr('width', (d) => x(d.count)).style('fill', dash.colors[0]).style('opacity', (d) => active(d) ? 1 : 0.3);
    g.append('text').attr('x', (d) => labelW + x(d.count) + 6).attr('y', rowH / 2 + 1).attr('dominant-baseline', 'middle')
      .text((d) => NX.fmt(d.count));
  },
});

dash.draw('calendar', (el) => {
  const t = dash.data('talks');
  // remember where each day was scrolled sideways, and hold the height so the page doesn't jump while redrawing
  window.NX_CALX = window.NX_CALX || {};
  if (!window.NX_RESTORING) el.querySelectorAll('.nx-cscroll').forEach((s) => { if (s.dataset.day) NX_CALX[s.dataset.day] = s.scrollLeft; });
  el.style.minHeight = el.offsetHeight ? el.offsetHeight + 'px' : '';
  el.replaceChildren();
  const msg = (txt) => { el.style.minHeight = ''; const q = document.createElement('p'); q.className = 'nx-muted'; q.textContent = txt; el.append(q); };
  if (t.status === 'error') return msg('The program failed to load.');
  if (t.status !== 'ok') return msg('—');
  const p = dash.params(), gm = NX.goingMap(picksRows());
  const m = NX.match(t.data, p, gm);
  // in "Latest chats" and "Most upvoted", agenda slots that are listed themselves are shown too
  const slotChats = NX.special(p) ? NX.specialRows(t.data, p, gm).filter((c) => c.slot) : [];
  if (!m.length && !slotChats.length) {
    return msg(p.chats ? 'No Paper talk to show yet. Open 💬 on any paper or event to start one.'
      : p.top ? 'Nothing has been upvoted yet. Press ▲ on any session to upvote it.' : 'Nothing matches these filters.');
  }
  const allBy = d3.group(t.data, (r) => r.box);
  const mins = (s) => { const [h, mm] = String(s || '0:0').split(':').map(Number); return h * 60 + (mm || 0); };
  const span = (f) => {
    if (f.kind === 'Oral') return [930, 1020];
    const [a, b] = String(f.time || '').split('–');
    const s = mins(a); let e = b ? mins(b) : s + 60;
    if (e <= s) e = s + 30;
    return [s, e];
  };
  const hhmm = (v) => String(Math.floor(v / 60)).padStart(2, '0') + ':' + String(v % 60).padStart(2, '0');
  // With one workshop open (p.box), the calendar is that workshop's own agenda: a card per talk or panel,
  // and one card per poster session with its papers inside.
  const open = p.box ? NX.head(allBy.get(p.box), p.box) : null;
  const partKey = (r) => (/ (paper|session)$/.test(r.kind) ? 's:' + r.time + '|' + r.session : r.id);
  const allParts = open ? d3.group(allBy.get(p.box).filter((r) => r !== open), partKey) : null;
  const byBox = open ? d3.group(m.filter((r) => r !== open), partKey) : d3.group(m, (r) => r.box);
  if (!open) slotChats.forEach((c) => { const box = c.slot[0].box; if (!byBox.has(box)) byBox.set(box, c.slot); });
  if (open && !byBox.size) return msg('Nothing inside this workshop matches these filters.');
  const boxes = Array.from(byBox, ([box, rs]) => {
    const all = (open ? allParts.get(box) : allBy.get(box)) || rs;
    const head = open ? null : NX.head(all, box);
    const f = head || rs[0]; const [s, e] = span(f);
    return {box, rs, f, s, e, all, head};
  });
  const byDay = d3.group(boxes, (b) => b.f.day);
  const GUT = 46, MINW = 125, TOP = 10;
  NX.DAYS.filter((d) => byDay.has(d)).forEach((day) => {
    const evs = byDay.get(day).sort((a, b) => a.s - b.s || (b.e - b.s) - (a.e - a.s));
    // group overlapping events, give each a lane, then let it widen into free lanes to its right
    const clusters = []; let c = [], ce = -1;
    evs.forEach((ev) => { if (c.length && ev.s >= ce) { clusters.push(c); c = []; ce = -1; } c.push(ev); ce = Math.max(ce, ev.e); });
    if (c.length) clusters.push(c);
    clusters.forEach((cl) => {
      const ends = [];
      cl.forEach((ev) => { let i = ends.findIndex((x) => x <= ev.s); if (i < 0) { i = ends.length; ends.push(0); } ends[i] = ev.e; ev.lane = i; });
      cl.forEach((ev) => {
        ev.lanes = ends.length;
        let k = ev.lane + 1;
        while (k < ev.lanes && !cl.some((o) => o.lane === k && o.s < ev.e && o.e > ev.s)) k++;
        ev.span = k - ev.lane;
      });
    });
    const maxLanes = d3.max(evs, (e) => e.lanes) || 1;
    const start = Math.floor(d3.min(evs, (e) => e.s) / 60) * 60;
    const end = Math.ceil(d3.max(evs, (e) => e.e) / 60) * 60;

    const wrap = document.createElement('div'); wrap.className = 'nx-cday';
    const h = document.createElement('h3'); h.textContent = day + ' · ' + (open ? open.boxtitle + ' · ' : '') + evs.length + (evs.length === 1 ? ' slot' : ' slots') + (maxLanes > 1 ? ', up to ' + maxLanes + ' at once' : '');
    const sc = document.createElement('div'); sc.className = 'nx-cscroll';
    sc.dataset.day = day;
    sc.addEventListener('scroll', () => { NX_CALX[day] = sc.scrollLeft; });
    const grid = document.createElement('div'); grid.className = 'nx-cgrid';
    grid.style.minWidth = (GUT + maxLanes * MINW) + 'px';
    const hours = [];
    for (let v = start; v <= end; v += 60) {
      const line = document.createElement('div'); line.className = 'nx-hour';
      const lab = document.createElement('span'); lab.textContent = hhmm(v);
      line.append(lab); grid.append(line); hours.push([v, line]);
    }
    const cards = evs.map((ev) => {
      const {box, rs, f, all, head} = ev;
      const part = !!open; // a part of the open workshop
      const single = !head && rs.length === 1 && (part ? all.length === 1 : f.boxtitle === f.title && f.kind !== 'Oral');
      const ppl = NX.people(all, gm);
      const kids = head ? all.length - 1 : 0, hits = head ? rs.filter((r) => r !== head).length : rs.length;
      const papers = part ? all.filter((r) => / paper$/.test(r.kind)).length : 0;
      const card = document.createElement('div'); card.className = 'nx-ev';
      card.style.borderLeftColor = ppl.length ? NX.color(ppl[0].color) : 'var(--color-border-line)';
      card.style.left = `calc(${GUT}px + (100% - ${GUT}px) * ${ev.lane / ev.lanes})`;
      card.style.width = `calc((100% - ${GUT}px) * ${ev.span / ev.lanes} - 3px)`;
      const tm = document.createElement('div'); tm.className = 'nx-ev-time';
      tm.textContent = hhmm(ev.s) + '–' + hhmm(ev.e) + ' · ' + (part
        ? (single ? [f.session !== f.title ? f.session : f.kind.replace(/^\S+ /, ''), f.authors].filter(Boolean).join(' · ') : NX.fmt(papers) + (papers === 1 ? ' paper' : ' papers'))
        : (f.room || '') + ' · ' + (single ? f.kind : head ? f.kind + ' · ' + NX.fmt(kids) + ' inside' : (f.kind === 'Oral' ? all.length + ' oral talks' : NX.fmt(all.length) + ' inside')));
      const ti = document.createElement('div'); ti.className = 'nx-ev-title';
      const name = part ? (single ? f.title : f.session) : f.boxtitle;
      const url = single || head || part ? (single || head ? f.url : '') : ((f.kind === 'Oral' || /Poster Session/.test(f.boxtitle)) ? 'https://neurips.cc/virtual/2026/session/' + box : f.url);
      if (/^https?:\/\//.test(url || '')) { const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = name; ti.append(a); }
      else ti.textContent = name;
      card.append(tm, ti);
      if (single && f.stars) ti.prepend(NX.stars(f), ' ');
      const inside = single ? null : NX.starsInside(rs);
      if (inside) card.append(inside);
      if (!single && hits && hits !== (head ? kids : all.length)) {
        const k = document.createElement('div'); k.className = 'nx-ev-time'; k.textContent = NX.fmt(hits) + (head ? ' inside' : '') + (hits === 1 ? ' matches your filters' : ' match your filters'); card.append(k);
      }
      const foot = document.createElement('div'); foot.className = 'nx-slot-foot';
      ppl.forEach((w) => foot.append(NX.chip(w, !single && w.n > 0 ? w.n : '')));
      if (single || head) {
        // a workshop keeps its own upvotes, comments and "Going", whatever is listed inside it
        foot.append(voteBtn(f.id), talkBtn(itemThread(f)), goBtn(f.id));
        if (head) foot.append(NX.insideBtn(f, kids));
      } else if (part) {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'nx-link'; b.textContent = 'Pick in the list';
        b.onclick = () => { window.NX_LIMIT = Math.max(window.NX_LIMIT || 100, 500); dash.draw('rows'); dash.draw('listnote'); NX.toList(); };
        foot.append(b);
      } else {
        foot.append(voteBtn(NX.slotId(box)));
        foot.append(talkBtn(slotThread(box, f.boxtitle, f, all.length)));
        const b = document.createElement('button'); b.type = 'button'; b.className = 'nx-link'; b.textContent = 'Pick inside';
        b.onclick = () => {
          window.NX_LIMIT = 100;
          // show the papers and talks of this slot only; Back returns to this place in the calendar
          dash.setParams({box, day: null, part: null, kind: null, q: null, unit: 'paper', chats: null, top: null});
          NX.toList();
        };
        foot.append(b);
      }
      card.append(foot);
      grid.append(card);
      return [ev, card];
    });
    sc.append(grid); wrap.append(h, sc); el.append(wrap);

    // place by time; shrink text to fit, and stretch the hours if the smallest text still doesn't fit
    const place = (pph) => {
      grid.style.height = (TOP + (end - start) / 60 * pph + 4) + 'px';
      hours.forEach(([v, line]) => { line.style.top = (TOP + (v - start) / 60 * pph) + 'px'; });
      let over = false;
      cards.forEach(([ev, card]) => {
        card.style.top = (TOP + (ev.s - start) / 60 * pph + 1) + 'px';
        card.style.height = Math.max(18, (ev.e - ev.s) / 60 * pph - 2) + 'px';
        let fs = 12;
        card.style.fontSize = fs + 'px';
        while (card.scrollHeight > card.clientHeight + 1 && fs > 8) { fs -= 0.5; card.style.fontSize = fs + 'px'; }
        if (card.scrollHeight > card.clientHeight + 1) over = true;
      });
      return over;
    };
    let pph = 64;
    for (let i = 0; i < 6 && place(pph); i++) pph = Math.round(pph * 1.3);
    sc.scrollLeft = NX_CALX[day] || 0;
  });
  el.style.minHeight = '';
});

// Shown while one workshop or competition is open: what it is, where its agenda came from, and the way out.
dash.draw('inside', (el) => {
  const t = dash.data('talks'), p = dash.params();
  el.replaceChildren();
  const all = p.box && t.status === 'ok' ? d3.group(t.data, (r) => r.box).get(p.box) : null;
  el.classList.toggle('nx-off', !all); // not the hidden attribute: a hidden element is never redrawn
  if (!all) return;
  const f = NX.head(all, p.box) || all[0];
  const link = (href, text) => { const a = document.createElement('a'); a.href = href; a.target = '_blank'; a.rel = 'noopener'; a.textContent = text; return a; };
  const h = document.createElement('div'); h.className = 'nx-inside-title';
  h.append('Inside: ', /^https?:\/\//.test(f.url || '') && f.id === p.box ? link(f.url, f.boxtitle) : f.boxtitle);
  const sub = document.createElement('div'); sub.className = 'nx-muted';
  const n = (re) => all.filter((r) => re.test(r.kind)).length;
  const counts = [[n(/ talk$/), 'talk'], [n(/ panel$/), 'panel'], [n(/ session$/), 'session'], [n(/ paper$/), 'paper']]
    .filter((c) => c[0]).map(([k, w]) => NX.fmt(k) + ' ' + w + (k === 1 ? '' : 's')).join(', ');
  const oral = f.kind === 'Oral' && f.id !== p.box; // an oral session: its rows carry each talk's own time
  sub.append([f.day, oral ? '' : f.time, f.room].filter(Boolean).join(' · ') + ' · ' + (counts || (oral ? all.length + ' oral talks' : NX.fmt(all.length) + ' inside')));
  if (f.id === p.box && f.authors) { const o = document.createElement('div'); o.textContent = 'Organisers: ' + f.authors; sub.append(o); }
  const src = document.createElement('div');
  if (f.src) {
    src.append('Agenda read from ' + (f.src === 'neurips.cc' ? 'neurips.cc' : "the workshop's own website") + (f.srcday ? ' on ' + f.srcday : '') + '. It may have changed since. ');
    if (/^https?:\/\//.test(f.srcurl || '')) src.append(link(f.srcurl, 'Open the source'), ' ');
  } else if (f.id === p.box && all.length === 1) src.append('No public agenda was found for this one. ');
  if (/^https?:\/\//.test(f.site || '') && f.site !== f.srcurl) src.append(link(f.site, 'Workshop website'));
  sub.append(src);
  const b = document.createElement('button'); b.type = 'button'; b.className = 'nx-btn'; b.textContent = '✕ Back to the whole program';
  b.onclick = () => { window.NX_LIMIT = 100; dash.setParams({box: null, unit: null}); };
  el.append(h, sub, b);
});

dash.draw('listnote', (el) => {
  const t = dash.data('talks');
  if (t.status !== 'ok') { el.textContent = t.status === 'error' ? 'The session list failed to load.' : '—'; return; }
  const p = dash.params(), gm = NX.goingMap(picksRows());
  if (NX.special(p)) {
    const k = NX.specialRows(t.data, p, gm).length;
    el.textContent = p.chats
      ? (k ? 'The ' + (k === 1 ? 'most recently active Paper talk thread' : k + ' most recently active Paper talk threads') + ', newest first. Press “See latest chats” again to show everything.'
        : 'No Paper talk to show yet. Open 💬 on any paper or event to start one.')
      : (k ? 'The ' + (k === 1 ? 'most upvoted session' : k + ' most upvoted sessions') + ', highest first. Press “Most upvoted” again to show everything.'
        : 'Nothing has been upvoted yet. Press ▲ on any session to upvote it.');
    return;
  }
  const n = NX.count(NX.match(t.data, p, gm), p);
  const lim = window.NX_LIMIT || 100;
  el.textContent = n === 0 ? 'Nothing matches. Try widening the filters.' :
    'Showing ' + NX.fmt(Math.min(n, lim)) + ' of ' + NX.fmt(n) + (NX.agenda(p) ? ' agenda slots' : '') + ', ordered by day and start time.' +
    (NX.agenda(p) ? ' Switch Count by to Paper / talk to pick individual papers.' : '');
});

dash.draw('rows', (tb) => {
  const t = dash.data('talks');
  tb.replaceChildren();
  document.querySelectorAll('#more').forEach((b) => { b.hidden = true; });
  if (t.status !== 'ok') return;
  const p = dash.params(), gm = NX.goingMap(picksRows());
  const kindOrder = {Workshop: 0, Tutorial: 0, 'Invited talk': 0, Oral: 1, Spotlight: 2, Poster: 3};
  // one row standing for a whole agenda slot
  const groupRow = (box, rs, label) => {
    const f = rs[0];
    const ls = Array.from(new Set(rs.map((x) => x.l2)));
    const inds = Array.from(new Set(rs.map((x) => x.industry)));
    return {...f, industry: inds.length > 1 ? inds.length + ' industries' : inds[0], title: f.boxtitle, authors: NX.fmt(rs.length) + label,
      kind: Array.from(new Set(rs.map((x) => x.kind))).join(' / '), oral: '', country: '', _group: true,
      l3: ls.length > 1 ? ls.length + ' subtopics' : f.l3, l2: ls.length > 1 ? 'mixed topics' : ls[0],
      url: (f.kind === 'Oral' || /Poster Session/.test(f.boxtitle)) ? 'https://neurips.cc/virtual/2026/session/' + box : f.url};
  };
  const allBy = d3.group(t.data, (r) => r.box);
  let m, groups = null;
  if (NX.special(p)) {
    // "Latest chats" (newest comment first) or "Most upvoted" (highest first): one row per listed paper, event or slot
    groups = new Map();
    m = NX.specialRows(t.data, p, gm).map((c) => {
      if (c.item) return {...c.item, _last: c.entry.last};
      groups.set(c.slot[0].box, c.slot);
      return {...groupRow(c.slot[0].box, c.slot, ' inside'), _last: c.entry.last};
    });
  } else {
    m = NX.match(t.data, p, gm).sort((a, b) =>
      NX.ALL_DAYS.indexOf(a.day) - NX.ALL_DAYS.indexOf(b.day) || (a.time || '').localeCompare(b.time || '') ||
      (kindOrder[a.kind] ?? 1) - (kindOrder[b.kind] ?? 1) || a.title.localeCompare(b.title));
    if (NX.agenda(p)) {
      groups = d3.group(m, (r) => r.box);
      m = Array.from(groups, ([box, rs]) => {
        // a workshop stays one row of its own, noting how much inside it matches
        const head = NX.head(allBy.get(box), box);
        if (head) return {...head, day: rs[0].day, _hits: rs.filter((r) => r.id !== box).length};
        return rs.length === 1 && rs[0].boxtitle === rs[0].title ? rs[0]
          : groupRow(box, rs, ' matching ' + (rs.length === 1 ? 'item' : 'items') + ' inside');
      });
    }
  }
  const lim = window.NX_LIMIT || 100;
  m.slice(0, lim).forEach((r) => {
    const tr = document.createElement('tr');
    const td = () => { const c = document.createElement('td'); tr.append(c); return c; };
    const g = td();
    const inner = r._group ? groups.get(r.box) : [r];
    NX.people(inner, gm).forEach((w) => g.append(NX.chip(w, r._group && w.n ? w.n : '')));
    if (!r._group) g.append(goBtn(r.id));
    g.append(voteBtn(r._group ? NX.slotId(r.box) : r.id));
    g.append(talkBtn(r._group ? slotThread(r.box, r.title, r, inner.length) : itemThread(r)));
    const c1 = td(); c1.className = 'nx-t';
    if (/^https?:\/\//.test(r.url || '')) {
      const a = document.createElement('a'); a.href = r.url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = r.title; c1.append(a);
    } else c1.textContent = r.title;
    if (!r._group && r.stars) c1.prepend(NX.stars(r), ' ');
    const inside = r._group ? NX.starsInside(inner) : null;
    if (inside) c1.append(inside);
    if (r.authors) { const s = document.createElement('div'); s.className = 'nx-muted'; s.textContent = r.authors; c1.append(s); }
    const head = r._group ? null : NX.head(allBy.get(r.box), r.box);
    if (!r._group && NX.isInside(r)) {
      // which workshop this talk or paper is in, and which part of it
      const s = document.createElement('div'); s.className = 'nx-muted';
      const b = document.createElement('button'); b.type = 'button'; b.className = 'nx-link'; b.textContent = r.boxtitle;
      b.title = 'Open this workshop'; b.onclick = () => NX.openBox(r);
      s.append((r.session && r.session !== r.title && !r.kind.toLowerCase().endsWith(' ' + r.session.toLowerCase()) ? r.session + ' · ' : '') + 'in ', b); c1.append(s);
    } else if (head && head.id === r.id) {
      const s = document.createElement('div'); s.className = 'nx-muted';
      const kids = allBy.get(r.box).length - 1;
      if (r._hits !== undefined && r._hits !== kids) s.append(NX.fmt(r._hits) + ' of ' + NX.fmt(kids) + ' inside match · ');
      s.append(NX.insideBtn(r, kids)); c1.append(s);
    }
    if (r._last) { const s = document.createElement('div'); s.className = 'nx-muted'; s.textContent = 'Latest comment: ' + NX.when(r._last); c1.append(s); }
    const pill = document.createElement('span');
    pill.className = 'nx-pill' + (r.kind === 'Oral' ? ' o' : /^(Workshop|Tutorial)/.test(r.kind) ? ' w' : '');
    pill.textContent = r.kind; td().append(pill);
    const w = td(); w.textContent = r.day; const tt = document.createElement('div'); tt.className = 'nx-muted'; tt.textContent = r.time; w.append(tt);
    if (r.oral) { const o = document.createElement('div'); o.className = 'nx-muted'; o.textContent = r.oral; w.append(o); }
    td().textContent = r.room;
    const th = td(); th.textContent = r.l3; const l2 = document.createElement('div'); l2.className = 'nx-muted'; l2.textContent = r.l2; th.append(l2);
    td().textContent = r.industry || '';
    td().textContent = r.country || '';
    tr.dataset.key = r.id;
    tb.append(tr);
  });
  document.querySelectorAll('#more').forEach((b) => { b.hidden = m.length <= lim; });
});

// ===== Paper talk: a comment thread per paper, event or agenda slot =====
window.NX_TALK = (function () {
  let cur = null, stop = null;
  const $ = (id) => document.getElementById(id);
  const when = NX.when;
  const note = (text) => { const p = document.createElement('p'); p.className = 'nx-note'; p.textContent = text; return p; };
  const say = (t) => { $('nx-talk-err').textContent = t; $('nx-talk-err').hidden = !t; };

  const render = (comments, err) => {
    const list = $('nx-talk-list');
    list.replaceChildren();
    if (err || !comments) { list.append(note('Comments could not be loaded.')); return; }
    if (!comments.length) { list.append(note('No comments yet. Add the first note.')); return; }
    comments.forEach((c) => {
      const row = document.createElement('div'); row.className = 'nx-comment';
      const head = document.createElement('div'); head.className = 'nx-comment-head';
      const t = document.createElement('span'); t.className = 'nx-note'; t.textContent = when(c.at);
      head.append(NX.chip({name: c.name || 'Someone', color: c.color}), t);
      if (ME.uid && c.uid === ME.uid) {
        const del = document.createElement('button'); del.type = 'button'; del.className = 'nx-link'; del.textContent = 'Delete';
        del.onclick = () => { NXRT.deleteComment(cur.id, c.id).catch(() => say("That wasn't deleted. Please try again.")); };
        head.append(del);
      }
      const body = document.createElement('div'); body.className = 'nx-comment-text'; body.textContent = c.text;
      row.append(head, body);
      list.append(row);
    });
    list.scrollTop = list.scrollHeight;
  };
  const going = () => {
    const el = $('nx-talk-going');
    el.replaceChildren();
    if (!cur) return;
    const t = dash.data('talks'), pk = dash.data('picks');
    if (t.status !== 'ok') return;
    const gm = NX.goingMap(pk.data);
    const rows = cur.items ? t.data.filter((r) => cur.items.includes(r.id)) : t.data.filter((r) => r.box === cur.box);
    const ppl = NX.people(rows, gm);
    if (!ppl.length) return;
    const l = document.createElement('span'); l.className = 'nx-label'; l.textContent = 'Going:';
    el.append(l, ...ppl.map((w) => NX.chip(w, !cur.items && w.n > 1 ? w.n : '')));
  };
  const userChanged = () => {
    document.querySelectorAll('#nx-talk-send').forEach((b) => { b.textContent = ME.ready ? 'Post' : 'Sign in to post'; });
  };
  const hide = () => {
    if (stop) { try { stop(); } catch (e) {} }
    stop = null; cur = null;
    $('nx-talk').hidden = true;
  };
  const show = (thread) => {
    hide();
    cur = thread;
    $('nx-talk-title').textContent = thread.title;
    $('nx-talk-sub').textContent = thread.sub || '';
    const link = $('nx-talk-link');
    link.hidden = !/^https?:\/\//.test(thread.url || '');
    if (!link.hidden) link.href = thread.url;
    say(''); userChanged(); going();
    $('nx-talk-list').replaceChildren(note('Loading…'));
    $('nx-talk').hidden = false;
    try { stop = NXRT.watchComments(thread.id, render); } catch (e) { render(null, e); }
  };
  // Opening the panel is a step in the browser history, so Back closes it.
  const open = (thread) => { show(thread); NXRT.openOverlay(thread); };
  const close = () => { if (NXRT.overlayOpen()) NXRT.back(); else hide(); };
  NXRT.onNav((st) => { if (st && st.talk) show(st.talk); else hide(); });
  // after a reload with the panel open, open it again (or forget it when comments are unavailable)
  NXRT.ready.then(() => { const t = NXRT.overlay(); if (!t) return; if (NXRT.mode() === 'firebase') show(t); else NXRT.dropOverlay(); });
  document.querySelectorAll('#nx-talk-close').forEach((b) => b.addEventListener('click', () => close()));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && cur) close(); });
  document.querySelectorAll('#nx-talk-form').forEach((f) => f.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!cur) return;
    const box = $('nx-talk-text');
    const text = box.value.trim();
    if (!ME.ready && !(await NX_SIGNIN())) { say('Sign in to post.'); return; }
    if (!text) { box.focus(); return; }
    const mine = NX_MYROW();
    say('');
    box.value = ''; // the comment shows at once; put the text back if saving fails
    try { await NXRT.addComment(cur.id, {name: NX_MYNAME() || 'Someone', color: mine ? mine.color : '', text}); }
    catch (err) { if (!box.value) box.value = text; say("That wasn't posted. Please try again."); }
  }));
  dash.onData(going);
  return {open, close, userChanged};
})();

// ===== Local mode only: swap picks as files =====
document.querySelectorAll('#nx-export').forEach((b) => b.addEventListener('click', () => {
  const ok = NXRT.exportPicks();
  document.querySelectorAll('#nx-io').forEach((e) => { e.textContent = ok ? 'Saved a file with your picks.' : 'Pick something first.'; });
}));
document.querySelectorAll('#nx-import').forEach((i) => i.addEventListener('change', async (e) => {
  const n = await NXRT.importPicks(e.target.files);
  document.querySelectorAll('#nx-io').forEach((el) => { el.textContent = n ? 'Added picks from ' + n + (n === 1 ? ' person.' : ' people.') : 'No picks found in that file.'; });
  e.target.value = '';
}));
document.querySelectorAll('#nx-clear').forEach((b) => b.addEventListener('click', () => {
  NXRT.removeImported();
  document.querySelectorAll('#nx-io').forEach((e) => { e.textContent = 'Removed imported picks.'; });
}));

// ===== Account: optional sign-in, and what each mode offers =====
NXRT.onUser((u) => {
  const mode = NXRT.mode();
  ME.uid = u ? u.uid : null; ME.ready = !!u; ME.profileName = u ? (u.name || '') : '';
  document.querySelectorAll('.nx-name').forEach((i) => { i.value = ''; delete i.dataset.touched; });
  NX_SHOW('nx-account', mode === 'firebase');
  NX_SHOW('nx-signin', mode === 'firebase' && !u);
  NX_SHOW('nx-signout', mode === 'firebase' && !!u);
  NX_SHOW('nx-mine', !!u);
  NX_SHOW('nx-local', mode === 'local');
  NX_SHOW('needname', false); NX_SHOW('unsaved', false);
  document.querySelectorAll('#nx-who').forEach((e) => {
    e.textContent = u ? 'Signed in as ' + (u.email || u.name || 'you') + '.' : 'Sign in to add yourself to sessions and to comment. Browsing needs no account.';
  });
  document.querySelectorAll('#nx-mode').forEach((e) => {
    e.textContent = mode === 'firebase' ? '' : mode === 'local' ? 'Picks are saved in this browser only.'
      : "Couldn't reach the sign-in service, so adding yourself and comments are off. Reload to try again.";
  });
  ['swatches', 'mestatus', 'rows', 'calendar'].forEach((n) => dash.draw(n));
  window.NX_SYNC && NX_SYNC();
  NX_TALK.userChanged();
});
document.querySelectorAll('#nx-signin').forEach((b) => b.addEventListener('click', () => { NX_SIGNIN(); }));
document.querySelectorAll('#nx-signout').forEach((b) => b.addEventListener('click', () => { NXRT.signOut().catch(() => {}); }));
