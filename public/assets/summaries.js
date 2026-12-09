// Post-conference summaries: one written summary per topic (summaries.html?topic=<slug>).
// The text and the paper lists come from data/summaries/<slug>.json, built by pipeline/05_build_summaries.py.
(function () {
  'use strict';
  const root = document.getElementById('sm');
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const fail = (msg) => { root.replaceChildren(el('p', 'nx-warn', msg)); };

  let topic = null;

  // ---- text with citations: "… [[153790|CFT]] …" becomes a link to that paper's row on this page
  const CITE = /\[\[([^|\]]+)\|([^\]]+)\]\]/g;
  const prose = (tag, cls, text) => {
    const n = el(tag, cls);
    let last = 0, m;
    CITE.lastIndex = 0;
    while ((m = CITE.exec(text))) {
      if (m.index > last) n.append(text.slice(last, m.index));
      const p = topic.papers[m[1]];
      const a = el('a', 'sm-cite', m[2]);
      a.href = '#p-' + m[1];
      if (p) a.title = p.title;
      n.append(a);
      last = m.index + m[0].length;
    }
    if (last < text.length) n.append(text.slice(last));
    return n;
  };

  // ---- one paper
  const explorerLink = (p) => 'index.html#' + new URLSearchParams({q: p.title, unit: 'paper', past: '1'}).toString();
  const paperRow = (id, note) => {
    const p = topic.papers[id];
    const li = el('li', 'sm-paper');
    li.id = 'p-' + id;
    li.dataset.find = (p.title + ' ' + p.authors + ' ' + note).toLowerCase();
    const head = el('div', 'sm-paper-head');
    const a = el('a', 'sm-paper-title', p.title);
    a.href = p.url; a.target = '_blank'; a.rel = 'noopener';
    head.append(a);
    if (p.kind !== 'Poster') head.append(el('span', 'nx-pill sm-kind' + (p.kind === 'Oral' || p.kind === 'Spotlight' ? ' sm-kind-top' : ''), p.kind));
    if (p.stars) {
      const s = el('span', 'nx-stars', '★'.repeat(p.stars.n));
      s.title = 'Picked by: ' + p.stars.sources;
      s.setAttribute('aria-label', 'Picked by ' + p.stars.sources);
      head.append(s);
    }
    if (p.titleOnly) {
      const t = el('span', 'nx-pill sm-title-only', 'title only');
      t.title = 'No abstract was available for this one, so it is placed and described from its title alone.';
      head.append(t);
    }
    li.append(head);
    li.append(el('div', 'sm-paper-note', note));
    const meta = el('div', 'nx-note sm-paper-meta');
    if (p.authors) meta.append(p.authors + ' · ');
    meta.append([p.day, p.session].filter(Boolean).join(', ') + ' · ');
    const x = el('a', null, 'Find in the program');
    x.href = explorerLink(p);
    meta.append(x);
    li.append(meta);
    return li;
  };

  // ---- the same summary as a Markdown file: citations become links to the paper on neurips.cc
  const mdEsc = (t) => String(t).replace(/([\\\[\]*_`|<>])/g, '\\$1');
  const mdLink = (label, url) => '[' + mdEsc(label) + '](' + url.replace(/[()]/g, encodeURIComponent) + ')';
  const mdProse = (text) => {
    let out = '', last = 0, m;
    CITE.lastIndex = 0;
    while ((m = CITE.exec(text))) {
      const p = topic.papers[m[1]];
      out += mdEsc(text.slice(last, m.index)) + (p ? mdLink(m[2], p.url) : mdEsc(m[2]));
      last = m.index + m[0].length;
    }
    return out + mdEsc(text.slice(last));
  };
  const markdown = () => {
    const ids = Object.keys(topic.papers);
    const read = ids.filter((i) => !topic.papers[i].titleOnly).length;
    const L = [];
    L.push('# ' + mdEsc(topic.title), '', '_' + mdEsc(topic.question) + '_', '');
    L.push('NeurIPS 2026 Sydney, post-conference summary. ' + ids.length + ' papers and sessions: ' + read + ' read from their abstracts, ' + (ids.length - read) +
      ' placed from the title alone (marked "title only"). Written ' + topic.updated + ' by an AI model (Claude) from abstracts, not from the full papers.', '');
    L.push('## In short', '');
    topic.takeaways.forEach((t, i) => L.push((i + 1) + '. ' + mdProse(t)));
    L.push('');
    topic.sections.forEach((s) => {
      L.push('## ' + mdEsc(s.title), '');
      if (s.intro) L.push(mdProse(s.intro), '');
      s.groups.forEach((g) => {
        if (g.title) L.push('### ' + mdEsc(g.title), '');
        if (g.text) L.push(mdProse(g.text), '');
        g.papers.forEach((x) => {
          const p = topic.papers[x.id];
          const tags = [p.kind !== 'Poster' ? p.kind : '', p.stars ? '★'.repeat(p.stars.n) : '', p.titleOnly ? 'title only' : ''].filter(Boolean);
          const meta = [p.authors, [p.day, p.session].filter(Boolean).join(', ')].filter(Boolean).map(mdEsc).join(' · ');
          L.push('- **' + mdLink(p.title, p.url) + '**' + (tags.length ? ' (' + tags.join(', ') + ')' : '') + ': ' + mdEsc(x.note) + (meta ? ' _' + meta + '_' : ''));
        });
        L.push('');
      });
    });
    L.push('## Weaknesses and fixes', '', '| Weakness | What the papers report | What they propose |', '|---|---|---|');
    topic.gaps.forEach((g) => L.push('| ' + [g.problem, g.evidence, g.fixes].map(mdProse).join(' | ') + ' |'));
    L.push('');
    return L.join('\n');
  };

  // ---- the page
  const draw = () => {
    document.title = topic.title + ' — NeurIPS 2026 Sydney summaries';
    const ids = Object.keys(topic.papers);
    const read = ids.filter((i) => !topic.papers[i].titleOnly).length;
    const out = [];

    const header = el('header', 'sm-header');
    header.append(el('div', 'nx-label', 'Post-conference summary'));
    header.append(el('h1', 'nx-title', topic.title));
    header.append(el('p', 'sm-question', topic.question));
    const when = new Date(topic.updated + 'T00:00:00').toLocaleDateString('en-AU', {day: 'numeric', month: 'short', year: 'numeric'});
    header.append(el('p', 'nx-note', ids.length + ' papers and sessions from the Sydney program. ' + read + ' were read from their abstracts; ' + (ids.length - read) +
      ' had no abstract available and are placed from the title alone (marked “title only”). Written ' + when +
      ' by an AI model (Claude) from abstracts, not from the full papers, so check a paper before relying on a claim about it.'));
    const dl = el('button', 'nx-btn sm-download', '↓ Download as Markdown');
    dl.type = 'button';
    dl.addEventListener('click', () => {
      const url = URL.createObjectURL(new Blob([markdown()], {type: 'text/markdown;charset=utf-8'}));
      const a = el('a');
      a.href = url;
      a.download = 'neurips-2026-' + topic.slug + '.md';
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    header.append(dl);
    out.push(header);

    const short = el('section', 'nx-card sm-short');
    short.append(el('h2', 'nx-h', 'In short'));
    const ol = el('ol', 'sm-takeaways');
    topic.takeaways.forEach((t) => ol.append(prose('li', null, t)));
    short.append(ol);
    out.push(short);

    const toc = el('nav', 'sm-toc');
    toc.setAttribute('aria-label', 'Sections of this summary');
    const tocLink = (label, href, n) => {
      const a = el('a', 'sm-toc-link', label);
      a.href = href;
      if (n != null) a.append(el('span', 'sm-toc-n', String(n)));
      toc.append(a);
    };
    topic.sections.forEach((s) => tocLink(s.title, '#' + s.id, s.groups.reduce((n, g) => n + g.papers.length, 0)));
    tocLink('Weaknesses and fixes', '#gaps');
    out.push(toc);

    const find = el('div', 'sm-find');
    const input = el('input', 'nx-search');
    input.type = 'search';
    input.placeholder = 'Find a paper in this summary (title, author or note)…';
    input.setAttribute('aria-label', 'Find a paper in this summary');
    const count = el('span', 'nx-note');
    find.append(input, count);
    out.push(find);

    topic.sections.forEach((s) => {
      const sec = el('section', 'sm-section');
      sec.id = s.id;
      sec.append(el('h2', 'sm-h2', s.title));
      if (s.intro) sec.append(prose('p', 'sm-p', s.intro));
      s.groups.forEach((g) => {
        const grp = el('div', 'sm-group');
        if (g.title) grp.append(el('h3', 'sm-h3', g.title));
        if (g.text) grp.append(prose('p', 'sm-p', g.text));
        const det = el('details', 'sm-papers');
        det.open = true;
        det.append(el('summary', null, g.papers.length + (g.papers.length === 1 ? ' paper' : ' papers')));
        const ul = el('ul', 'sm-paper-list');
        g.papers.forEach((p) => ul.append(paperRow(p.id, p.note)));
        det.append(ul);
        grp.append(det);
        sec.append(grp);
      });
      out.push(sec);
    });

    const gaps = el('section', 'sm-section');
    gaps.id = 'gaps';
    gaps.append(el('h2', 'sm-h2', 'Weaknesses and fixes'));
    gaps.append(el('p', 'sm-p', 'The main shortcomings the papers name, the evidence they give, and what they propose. The linked papers are examples, not the full list.'));
    const wrap = el('div', 'nx-tablewrap');
    const table = el('table', 'nx-table sm-gaps');
    const thead = el('thead'), hr = el('tr');
    ['Weakness', 'What the papers report', 'What they propose'].forEach((h) => hr.append(el('th', null, h)));
    thead.append(hr);
    const tbody = el('tbody');
    topic.gaps.forEach((g) => {
      const tr = el('tr');
      tr.append(prose('th', 'sm-gap-name', g.problem), prose('td', null, g.evidence), prose('td', null, g.fixes));
      tr.firstChild.scope = 'row';
      tbody.append(tr);
    });
    table.append(thead, tbody);
    wrap.append(table);
    gaps.append(wrap);
    out.push(gaps);

    const how = el('details', 'nx-card sm-how');
    how.append(el('summary', null, 'How this summary was made'));
    [
      'Candidates were found by searching the title and abstract of every item in the Sydney program for terms tied to the topic, then widening the search to neighbouring terms. Each candidate’s abstract was read, papers that only mention the topic in passing were left out, and the rest were grouped by what they contribute. Abstracts come from the public NeurIPS 2026 paper list (Paper Copilot, from OpenReview), which does not cover every paper in the program.',
      'The text is a reading of abstracts. Numbers are the ones authors report in their abstracts and were not checked against the papers. Each paper sits in one group even when it fits several. Papers presented in Atlanta or Paris are not included.',
    ].forEach((t) => how.append(el('p', 'nx-sub', t)));
    out.push(how);

    root.replaceChildren(...out);

    // filter the paper rows; a group with no match is hidden, the prose always stays
    const rows = [...root.querySelectorAll('.sm-paper')];
    const apply = () => {
      const q = input.value.trim().toLowerCase();
      let shown = 0;
      rows.forEach((r) => { const ok = !q || r.dataset.find.includes(q); r.hidden = !ok; if (ok) shown++; });
      root.querySelectorAll('.sm-papers').forEach((d) => {
        const n = d.querySelectorAll('.sm-paper:not([hidden])').length;
        d.hidden = !!q && !n;
        if (q && n) d.open = true;
      });
      count.textContent = q ? shown + ' of ' + rows.length + ' match' : '';
    };
    input.addEventListener('input', apply);

    // a citation (or an address ending in #p-<id>) opens the paper's list, clears a filter hiding it, and marks the row
    const reveal = () => {
      const id = decodeURIComponent(location.hash.slice(1));
      if (!id) return;
      const target = document.getElementById(id);
      if (!target) return;
      if (target.classList.contains('sm-paper')) {
        if (target.hidden) { input.value = ''; apply(); }
        const det = target.closest('details');
        if (det) det.open = true;
        root.querySelectorAll('.sm-paper[data-on]').forEach((r) => r.removeAttribute('data-on'));
        target.setAttribute('data-on', '');
      }
      target.scrollIntoView({block: target.classList.contains('sm-paper') ? 'center' : 'start'});
    };
    window.addEventListener('hashchange', reveal);
    reveal();
  };

  (window.NX_TOPICS || Promise.resolve([])).then((topics) => {
    if (!topics.length) return fail('No summaries have been published yet.');
    const want = new URLSearchParams(location.search).get('topic');
    const pick = topics.find((t) => t.slug === want) || topics[0];
    return fetch('data/summaries/' + encodeURIComponent(pick.slug) + '.json')
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
      .then((t) => { topic = t; draw(); });
  }).catch(() => fail('The summary could not be loaded. Reload the page to try again.'));
})();
