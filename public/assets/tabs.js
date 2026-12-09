// The tab bar shared by the explorer (index.html) and the post-conference summaries (summaries.html):
// "Program", then one tab per topic in data/summaries/index.json.
(function () {
  'use strict';
  const nav = document.getElementById('nx-tabs');
  if (!nav) return;
  const onSummary = /summaries\.html$/.test(location.pathname);
  const current = onSummary ? new URLSearchParams(location.search).get('topic') : '';
  const tab = (label, href, isCurrent) => {
    const a = document.createElement('a');
    a.className = 'nx-tab';
    a.textContent = label;
    a.href = href;
    if (isCurrent) a.setAttribute('aria-current', 'page');
    return a;
  };
  const draw = (topics) => {
    nav.replaceChildren(tab('Program', 'index.html', !onSummary));
    if (!topics.length) return;
    const label = document.createElement('span');
    label.className = 'nx-tabs-label';
    label.textContent = 'Summaries';
    nav.append(label);
    // on the summaries page with no (or an unknown) topic in the address, the first topic is the one shown
    const shown = topics.some((t) => t.slug === current) ? current : topics[0].slug;
    topics.forEach((t) => nav.append(tab(t.tab, 'summaries.html?topic=' + encodeURIComponent(t.slug), onSummary && t.slug === shown)));
    const cur = nav.querySelector('[aria-current]');
    if (cur && cur.scrollIntoView) cur.scrollIntoView({block: 'nearest', inline: 'nearest'});
  };
  draw([]);
  window.NX_TOPICS = fetch('data/summaries/index.json')
    .then((r) => (r.ok ? r.json() : []))
    .catch(() => [])
    .then((topics) => { draw(topics); return topics; });
})();
