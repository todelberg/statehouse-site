/* Ask Statehouse (prototype)
   A visitor asks a question. The page picks the relevant items from the site's own data,
   asks Claude for a short answer plus a chart *specification*, and then counts the chart's
   numbers itself from the data, so figures are exact and every point links to its source. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var form = $('ask-form'), input = $('ask-q'), goBtn = $('ask-go'), out = $('ask-out'), startersEl = $('ask-starters');
  if (!form) return;

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var MONTHS_LONG = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  var SVGNS = 'http://www.w3.org/2000/svg';

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function sv(tag, attrs) { var e = document.createElementNS(SVGNS, tag); for (var k in attrs) e.setAttribute(k, attrs[k]); return e; }
  function pd(s) { var p = String(s || '').split('-'); return new Date(+p[0], (+p[1] || 1) - 1, +p[2] || 1); }
  function iso(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function nice(s) { var d = pd(s); return MONTHS[d.getMonth()] + ' ' + d.getDate(); }
  function addDays(d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; }

  /* ---------- the site's data, normalized into one list ---------- */
  var TYPES = {
    story:    { label: 'Story',             view: 'coverage', color: 'var(--accent)' },
    incident: { label: 'Incident',          view: 'coverage', color: 'var(--alert)' },
    leg:      { label: 'State legislature', view: 'legs',     color: 'var(--leg)' },
    gov:      { label: 'Governor',          view: 'govs',     color: 'var(--gov)' },
    ag:       { label: 'Attorney general',  view: 'ags',      color: 'var(--warn)' },
    poll:     { label: 'Poll',              view: 'polls',    color: 'var(--muted)' },
    saip:     { label: 'Secure AI Project', view: 'saip',     color: 'var(--accent-mid)' },
    enc:      { label: 'Encode',            view: 'encode',   color: 'var(--accent-mid)' },
    fed:      { label: 'Federal',           view: 'federal',  color: 'var(--exec)' }
  };
  var GROUP_LABEL = { exec: 'Executive branch', cong: 'Congress', D: 'Democrats', R: 'Republicans', I: 'Independents', Bipartisan: 'Bipartisan',
    'fed-exec': 'Federal: executive', 'fed-cong': 'Federal: Congress' };
  var SPLIT_COLOR = { 'fed-exec': 'var(--exec)', 'fed-cong': 'var(--accent-mid)', exec: 'var(--exec)', cong: 'var(--accent-mid)',
    D: 'var(--leg)', R: 'var(--alert)', Bipartisan: 'var(--gov)', I: 'var(--muted)' };

  var REC = [], BYID = {}, STATES = [], TODAY = new Date(), loaded = null, MAP = null;
  try { MAP = JSON.parse($('us-map-data').textContent); } catch (e) { MAP = null; }
  if (MAP) STATES = MAP.s.map(function (x) { return x.n; });

  /* Outlets: the data labels the same publisher many ways ("The Wall Street Journal", "Reuters (via Yahoo News)",
     "CNBC (Reuters)"), so each source is mapped to one canonical name, using the web address first. */
  var HOSTS = { 'wsj.com': 'Wall Street Journal', 'nytimes.com': 'New York Times', 'reuters.com': 'Reuters', 'apnews.com': 'Associated Press',
    'bloomberg.com': 'Bloomberg', 'news.bgov.com': 'Bloomberg Government', 'news.bloomberglaw.com': 'Bloomberg Law', 'washingtonpost.com': 'Washington Post',
    'ft.com': 'Financial Times', 'bbc.com': 'BBC News', 'bbc.co.uk': 'BBC News', 'punchbowl.news': 'Punchbowl News', 'politico.com': 'Politico',
    'axios.com': 'Axios', 'cnbc.com': 'CNBC', 'cnn.com': 'CNN', 'nbcnews.com': 'NBC News', 'cbsnews.com': 'CBS News', 'npr.org': 'NPR',
    'theguardian.com': 'Guardian', 'theverge.com': 'The Verge', 'wired.com': 'Wired', 'techcrunch.com': 'TechCrunch', 'thehill.com': 'The Hill',
    'rollcall.com': 'Roll Call', 'semafor.com': 'Semafor', 'time.com': 'TIME', 'fortune.com': 'Fortune', 'latimes.com': 'Los Angeles Times', 'calmatters.org': 'CalMatters' };
  var WIRE = /^(Reuters|AP|Associated Press|Bloomberg|AFP)$/i;
  var OUT_ALIAS = { 'ap': 'Associated Press', 'wsj': 'Wall Street Journal', 'nyt': 'New York Times', 'nytimes': 'New York Times', 'wapo': 'Washington Post',
    'ft': 'Financial Times', 'the guardian': 'Guardian', 'bbc': 'BBC News', 'latimes': 'Los Angeles Times', 'la times': 'Los Angeles Times' };
  function canon(label, url) {
    var h = ''; try { h = new URL(url).hostname.replace(/^www\./, ''); } catch (e) {}
    for (var k in HOSTS) if (h === k || h.slice(-(k.length + 1)) === '.' + k) return HOSTS[k];
    var s = String(label || '').trim(), m;
    if ((m = s.match(/^(.+?)\s*\(via\s+[^)]+\)$/i))) s = m[1];
    else if ((m = s.match(/^.+?\s*\(([^)]+)\)$/)) && WIRE.test(m[1].trim())) s = m[1].trim();
    else if ((m = s.match(/^(.+?)\s+via\s+.+$/i))) s = m[1];
    s = s.replace(/^the\s+(?!hill$|verge$|information$|atlantic$|hacker news$|register$|star$|times$)/i, '').trim();
    var a = OUT_ALIAS[s.toLowerCase()]; return a || s;
  }
  var OUTLETS = {}, OUTKEYS = [];
  function realStates(a) { return (a.states || []).filter(function (x) { return !/coalition|\(\d+/i.test(x); }); }
  function norm(t, a) {
    var r = { id: a.id, t: t, date: a.date, h: a.headline || '', s: a.summary || a.topline || '', states: realStates(a),
      issues: (a.issues || a.topics || []).slice(), who: '', party: null, branch: null, companies: [], sub: '',
      src: [], links: [], outlets: [] };
    (a.sources || []).forEach(function (x) {
      if (!/^https:\/\//.test(x.url || '')) return;
      var o = canon(x.outlet, x.url), L = { o: o, label: x.outlet || o, url: x.url, title: x.title || '' };
      r.links.push(L); if (r.outlets.indexOf(o) < 0) r.outlets.push(o);
    });
    r.src = r.links.slice(0, 3).map(function (L) { return { outlet: L.label, url: L.url }; });
    if (t === 'incident') { r.companies = a.actor ? [a.actor] : []; r.sub = a.occurred || ''; }
    else if (t === 'ag') { r.companies = (a.targets || []).map(function (c) { return String(c).replace(/\s*\([^)]*\)\s*$/, ''); }).filter(function (c, i, arr) { return c && arr.indexOf(c) === i; }); r.who = a.leadAg || ''; r.sub = a.type || ''; }
    else if (t === 'gov') { r.who = a.governor || ''; r.sub = a.type || ''; }
    else if (t === 'leg') {
      r.who = a.sponsors || ''; r.sub = a.type || '';
      var D = /\(D\)/.test(r.who), R = /\(R\)/.test(r.who); r.party = D && R ? 'Bipartisan' : D ? 'D' : R ? 'R' : null;
    }
    else if (t === 'poll') { r.who = a.pollster || ''; r.sub = a.scope || ''; }
    else if (t === 'saip' || t === 'enc') { r.who = (a.people || []).join(', '); r.sub = a.mention || ''; }
    else if (t === 'fed') { r.who = a.who || ''; r.party = a.party || null; r.branch = a.branch || null; r.sub = a.kind || ''; }
    return r;
  }
  function load() {
    if (loaded) return loaded;
    var j = function (u) { return fetch(u, { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw 0; return r.json(); }); };
    loaded = Promise.all([j('stories.json'), j('federal.json').catch(function () { return { items: [] }; })]).then(function (res) {
      var d = res[0], f = res[1];
      (d.stories || []).forEach(function (a) { REC.push(norm(a.kind === 'incident' ? 'incident' : 'story', a)); });
      (d.legActions || []).forEach(function (a) { REC.push(norm('leg', a)); });
      (d.govActions || []).forEach(function (a) { REC.push(norm('gov', a)); });
      (d.agActions || []).forEach(function (a) { REC.push(norm('ag', a)); });
      (d.pollNews || []).forEach(function (a) { REC.push(norm('poll', a)); });
      (d.saipNews || []).forEach(function (a) { REC.push(norm('saip', a)); });
      (d.encodeNews || []).forEach(function (a) { REC.push(norm('enc', a)); });
      (f.items || []).forEach(function (a) { REC.push(norm('fed', a)); });
      REC = REC.filter(function (r) { return r.id && /^\d{4}-\d{2}-\d{2}$/.test(r.date || ''); });
      REC.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
      REC.forEach(function (r) { BYID[r.id] = r; r.outlets.forEach(function (o) { OUTLETS[o] = (OUTLETS[o] || 0) + 1; }); });
      OUTKEYS = Object.keys(OUTLETS).sort(function (a, b) { return b.length - a.length; });
      if (d.lastRun) { var lr = new Date(d.lastRun); if (!isNaN(lr)) TODAY = lr; }
    });
    return loaded;
  }

  /* ---------- starter questions (refreshed by the daily update) ---------- */
  function renderStarters(list) {
    startersEl.textContent = '';
    if (!list.length) return;
    startersEl.appendChild(el('span', 'flabel', 'Try'));
    list.slice(0, 6).forEach(function (s) {
      var b = el('button', 'ask-chip', s.q); b.type = 'button'; if (s.why) b.title = s.why;
      b.addEventListener('click', function () { input.value = s.q; ask(s.q); });
      startersEl.appendChild(b);
    });
  }
  fetch('starters.json', { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : { questions: [] }; })
    .then(function (d) { renderStarters((d.questions || []).filter(function (x) { return x && typeof x.q === 'string'; })); })
    .catch(function () {});

  /* ---------- reading the question: dates, states, kinds of item, keywords ---------- */
  var STOP = ' the a an and or of to in on for with about what which who how why when where are is was were did does do has have had this that these those there their they them it its be been than then from by at as into most more any all each per vs versus me show tell give list compare between over across since this past last week weeks month months year years day days today right now new recent recently ai artificial intelligence statehouse '.split(' ');
  var STOPSET = {}; STOP.forEach(function (w) { STOPSET[w] = 1; });
  var TYPEWORDS = [[/\bgovernors?\b|\bexecutive orders?\b|\bvetoe?s?\b/, 'gov'], [/\blegislat\w*|\bstate (senators?|lawmakers?|bills?)|\bbills?\b/, 'leg'],
    [/\battorneys? general\b|\bags?\b/, 'ag'], [/\bpolls?\b|\bsurvey\w*|\bpublic opinion\b|\bvoters\b/, 'poll'], [/\bincidents?\b|\bharms?\b|\bhacks?\b|\brogue\b/, 'incident'],
    [/\bcongress\w*|\bsenat\w*|\bwhite house\b|\btrump\b|\bvance\b|\bfederal\b|\bcabinet\b|\bpentagon\b|\bschumer\b|\bjeffries\b|\brepublicans\b|\bdemocrats\b/, 'fed'],
    [/\bsecure ai project\b|\bsaip\b/, 'saip'], [/\bencode\b/, 'enc']];
  function stem(w) { return w.length > 5 ? w.replace(/(ings|ing|ers|ies|es|ed|s)$/, '') : w.replace(/s$/, ''); }
  function parseWindow(q) {
    var t = q.toLowerCase(), now = TODAY, m;
    if (/\btoday\b/.test(t)) return { since: iso(now) };
    if (/\b(this|past|last) week\b/.test(t)) return { since: iso(addDays(now, -7)) };
    if (/\b(this|past|last) month\b/.test(t)) return { since: iso(addDays(now, -30)) };
    if ((m = t.match(/\b(?:past|last) (\d{1,3}) (day|week|month)s?\b/))) return { since: iso(addDays(now, -(+m[1]) * (m[2] === 'day' ? 1 : m[2] === 'week' ? 7 : 30))) };
    var mi = -1, mm = t.match(/\b(since|in|during|from)\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\b(?:\s+(\d{4}))?/);
    if (mm) {
      mi = MONTHS_LONG.findIndex(function (x) { return x.indexOf(mm[2].slice(0, 3)) === 0; });
      var yr = mm[3] ? +mm[3] : (mi > now.getMonth() ? now.getFullYear() - 1 : now.getFullYear());
      var start = new Date(yr, mi, 1);
      if (mm[1] === 'since' || mm[1] === 'from') return { since: iso(start) };
      return { since: iso(start), until: iso(new Date(yr, mi + 1, 0)) };
    }
    return {};
  }
  function readQuestion(q) {
    var t = ' ' + q.toLowerCase() + ' ';
    var types = []; TYPEWORDS.forEach(function (p) { if (p[0].test(t) && types.indexOf(p[1]) < 0) types.push(p[1]); });
    var states = STATES.filter(function (n) { return t.indexOf(' ' + n.toLowerCase()) >= 0; });
    var words = t.replace(/[^a-z0-9\s'-]/g, ' ').split(/\s+/).filter(function (w) { return w.length > 2 && !STOPSET[w]; }).map(stem);
    var seen = {}; words = words.filter(function (w) { if (seen[w]) return false; seen[w] = 1; return true; });
    return { win: parseWindow(q), types: types, states: states, words: words, outlets: findOutlets(q) };
  }
  var COMMON = { time: 1, hill: 1, star: 1, standard: 1, register: 1, fortune: 1, guardian: 1, verge: 1, information: 1, atlantic: 1, wired: 1, mint: 1, sun: 1, post: 1, independent: 1, observer: 1, times: 1, journal: 1 };
  function findOutlets(q) {
    var found = [], low = ' ' + q.toLowerCase().replace(/[^a-z0-9.&' -]/g, ' ') + ' ';
    Object.keys(OUT_ALIAS).forEach(function (k) {
      if (k.length <= 4 && k.indexOf(' ') < 0 ? new RegExp('(^|[^A-Za-z])(' + k + '|' + k.toUpperCase() + ')([^A-Za-z]|$)').test(q) && (k !== 'ap' || /(^|[^A-Za-z])AP([^A-Za-z]|$)/.test(q)) : low.indexOf(' ' + k + ' ') >= 0) {
        var c = OUT_ALIAS[k]; if (OUTLETS[c] && found.indexOf(c) < 0) found.push(c);
      }
    });
    OUTKEYS.forEach(function (o) {
      if (found.indexOf(o) >= 0 || o.length < 3 || /\((statement|report|release|filing|transcript|letter|order|fact sheet)\)/i.test(o)) return;
      var ol = o.toLowerCase(), bare = ol.replace(/^the /, '');
      if (COMMON[bare] && q.indexOf(o) < 0 && low.indexOf(' the ' + bare + ' ') < 0) return;
      if (low.indexOf(' ' + ol + ' ') >= 0 && !found.some(function (f) { return f.toLowerCase().indexOf(ol) >= 0; })) found.push(o);
    });
    return found.slice(0, 4);
  }
  function pick(Q) {
    var w = Q.win, nowT = TODAY.getTime();
    var pool = REC.filter(function (r) { return (!w.since || r.date >= w.since) && (!w.until || r.date <= w.until); });
    var scored = pool.map(function (r) {
      var head = r.h.toLowerCase(), body = (r.s + ' ' + r.issues.join(' ') + ' ' + r.who + ' ' + r.companies.join(' ') + ' ' + r.sub + ' ' + r.states.join(' ')).toLowerCase();
      var sc = 0;
      Q.words.forEach(function (x) { if (head.indexOf(x) >= 0) sc += 3; else if (body.indexOf(x) >= 0) sc += 1; });
      if (Q.types.indexOf(r.t) >= 0) sc += 3;
      if (Q.states.length && r.states.some(function (s) { return Q.states.indexOf(s) >= 0; })) sc += 5;
      if (Q.outlets.length && r.outlets.some(function (o) { return Q.outlets.indexOf(o) >= 0; })) sc += 12;
      sc += Math.max(0, 1 - (nowT - pd(r.date).getTime()) / (120 * 864e5));
      return { r: r, sc: sc };
    }).sort(function (a, b) { return b.sc - a.sc; });
    var chosen = scored.filter(function (x) { return x.sc >= 2; }).slice(0, Q.outlets.length ? 80 : 60).map(function (x) { return x.r; });
    if (chosen.length < 25) pool.slice(0, 25).forEach(function (r) { if (chosen.indexOf(r) < 0) chosen.push(r); });
    return { items: chosen.slice(0, Q.outlets.length ? 80 : 70), pool: pool };
  }
  function tally(list, fn, n) {
    var c = {}; list.forEach(function (r) { fn(r).forEach(function (k) { if (k) c[k] = (c[k] || 0) + 1; }); });
    return Object.keys(c).sort(function (a, b) { return c[b] - c[a]; }).slice(0, n).map(function (k) { return k + ' ' + c[k]; }).join('; ');
  }
  function context(P, Q) {
    var pool = P.pool;
    var months = {}; pool.forEach(function (r) { var m = r.date.slice(0, 7); months[m] = months[m] || {}; months[m][r.t] = (months[m][r.t] || 0) + 1; });
    var mlines = Object.keys(months).sort().slice(-8).map(function (m) { return m + ': ' + Object.keys(months[m]).map(function (t) { return t + ' ' + months[m][t]; }).join(', '); }).join('\n');
    var stats = [
      'Window: ' + (Q.win.since || 'all') + ' to ' + (Q.win.until || iso(TODAY)) + '; ' + pool.length + ' items in window.',
      'By type: ' + tally(pool, function (r) { return [r.t]; }, 12),
      'By month and type:\n' + mlines,
      'Top states (state-level items): ' + tally(pool, function (r) { return r.states; }, 14),
      'Top issues: ' + tally(pool, function (r) { return r.issues; }, 12),
      'Most-named companies: ' + tally(pool, function (r) { return r.companies; }, 10),
      'Most-cited outlets (items citing each): ' + tally(pool, function (r) { return r.outlets; }, 15)
    ].concat(Q.outlets.map(function (o) {
      var hits = pool.filter(function (r) { return r.outlets.indexOf(o) >= 0; });
      return 'Items citing ' + o + ': ' + hits.length + (hits.length ? ' (from ' + hits[hits.length - 1].date + ' to ' + hits[0].date + '; by type: ' + tally(hits, function (r) { return [r.t]; }, 9) + ')' : '');
    })).join('\n');
    var lines = P.items.map(function (r) {
      var extra = [r.outlets.length ? 'outlets: ' + r.outlets.slice(0, 5).join('/') : '', r.states.join('/'), r.who, r.party ? 'party ' + r.party : '', r.branch ? 'branch ' + r.branch : '', r.companies.join('/'), r.sub, r.issues.join('/')].filter(Boolean).join(' | ');
      return r.id + ' | ' + r.t + ' | ' + r.date + ' | ' + r.h + ' | ' + r.s.slice(0, 230) + (extra ? ' | ' + extra : '');
    }).join('\n');
    return { stats: stats, lines: lines };
  }

  /* ---------- the request to Claude ---------- */
  function prompt(q, C) {
    return [
      'You are the analyst behind Statehouse, a news site that tracks AI news: stories, AI incidents, US state legislature, governor and attorney general actions, polls, federal (White House and Congress) actions, and news coverage of two advocacy groups.',
      'Answer the reader\'s question using ONLY the data below. Never use outside knowledge, never guess facts that are not in the items, and say plainly when the data does not cover something. Be specific, neutral and concise, and write in your own words.',
      '',
      'READER QUESTION: ' + q,
      'TODAY: ' + iso(TODAY),
      '',
      'SUMMARY STATISTICS (exact counts from the site):',
      C.stats,
      '',
      'MATCHING ITEMS (id | type | date | headline | summary | details). Types: story, incident, leg (state legislature), gov (governor), ag (state attorney general), poll, saip, enc, fed (federal; branch exec or cong):',
      C.lines,
      '',
      'Reply with ONE JSON object and nothing else, with keys in this order:',
      '{"title": short headline for the answer (under 70 characters),',
      ' "answer": 2-4 plain sentences that directly answer the question,',
      ' "points": 2-5 objects {"text": one specific supporting point, "ids": [1-4 item ids from the list that back it]},',
      ' "chart": the single most illuminating visual. The site computes its numbers from the full data, so you only describe it:',
      '   {"kind": "bar" | "line" | "map" | "timeline" | "list" | "bubbles" (always pick one; there is no "none"),',
      '    "title": chart title,',
      '    "groupBy": for bar: "state" | "type" | "issue" | "party" | "branch" | "who" | "company" | "outlet" | "subtype"; for line: "week" or "month"; for map: "state"; for bubbles: "theme" (topics, companies and products named in the items) | "issue" | "company" | "who" | "outlet",',
      '    "splitBy": optional, for bar or line: "type" | "branch" | "party",',
      '    "filter": {"types": [types], "since": "YYYY-MM-DD", "until": "YYYY-MM-DD", "states": [full state names], "issues": [issue words], "keywords": [words to match in headlines or summaries], "outlets": [news outlet names exactly as written in the data], "branch": "exec" | "cong", "party": "D" | "R"} (omit keys you do not need; keep filters loose enough to match many items),',
      '    "ids": [for timeline only: 4-12 item ids in any order],',
      '    "top": number of bars (5-15) or bubbles (8-20)}',
      '   Choose creatively: a map for anything about where; a line for change over time; a bar for comparing who, what or which (including which outlets); a timeline for how a story unfolded; bubbles for what themes, topics or companies dominate, or when nothing else fits; a list (with filter) when the reader asks to pull, list or show all items or articles, e.g. everything from one outlet. A list shows every matching item with links to the articles.',
      ' "followups": 3 short, specific follow-up questions the data could answer,',
      ' "caveat": optional one short sentence on gaps in the data, or ""}'
    ].join('\n');
  }

  var sampleP = null;
  function getSample() { if (!sampleP) sampleP = (window.claude && window.claude.use ? window.claude.use('sample') : Promise.resolve(null)).catch(function () { return null; }); return sampleP; }
  getSample();

  function extractJSON(text) {
    var t = String(text || '').replace(/```(?:json)?/g, ''); var a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a < 0 || b <= a) throw new Error('no json');
    return JSON.parse(t.slice(a, b + 1));
  }
  function partialField(text, key) {
    var m = String(text || '').match(new RegExp('"' + key + '"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)'));
    if (!m) return null;
    try { return JSON.parse('"' + m[1].replace(/\\$/, '') + '"'); } catch (e) { return m[1]; }
  }

  /* ---------- checking what Claude sent back ---------- */
  var KINDS = ['bar', 'line', 'map', 'timeline', 'list', 'bubbles'], GROUPS = ['theme', 'state', 'type', 'issue', 'party', 'branch', 'who', 'company', 'outlet', 'subtype', 'week', 'month'];
  function outletName(x) { if (OUTLETS[x]) return x; var c = canon(x, ''); if (OUTLETS[c]) return c; var l = String(x).toLowerCase(); return OUTKEYS.filter(function (o) { return o.toLowerCase() === l; })[0] || ''; }
  function str(x, n) { return typeof x === 'string' ? x.slice(0, n) : ''; }
  function strs(x, n, m) { return Array.isArray(x) ? x.filter(function (v) { return typeof v === 'string'; }).slice(0, n).map(function (v) { return v.slice(0, m || 80); }) : []; }
  function clean(o) {
    o = o && typeof o === 'object' ? o : {};
    var c = o.chart && typeof o.chart === 'object' ? o.chart : {}, f = c.filter && typeof c.filter === 'object' ? c.filter : {};
    var kind = KINDS.indexOf(c.kind) >= 0 ? c.kind : 'none';
    var BUBG = ['theme', 'issue', 'company', 'who', 'state', 'outlet'];
    var g = GROUPS.indexOf(c.groupBy) >= 0 ? c.groupBy : (kind === 'line' ? 'week' : 'state');
    if (kind === 'line' && g !== 'week' && g !== 'month') g = 'week';
    if (kind === 'map') g = 'state';
    if (kind === 'bubbles' && BUBG.indexOf(c.groupBy) < 0) g = 'theme';
    var res = {
      title: str(o.title, 120) || 'Answer', answer: str(o.answer, 1500),
      points: (Array.isArray(o.points) ? o.points : []).slice(0, 6).map(function (p) { return { text: str(p && p.text, 500), ids: strs(p && p.ids, 5).filter(function (i) { return BYID[i]; }) }; }).filter(function (p) { return p.text; }),
      chart: {
        kind: kind, title: str(c.title, 120), groupBy: g, splitBy: ['type', 'branch', 'party'].indexOf(c.splitBy) >= 0 ? c.splitBy : null,
        filter: { types: strs(f.types, 12).filter(function (t) { return TYPES[t]; }), since: /^\d{4}-\d{2}-\d{2}$/.test(f.since || '') ? f.since : '', until: /^\d{4}-\d{2}-\d{2}$/.test(f.until || '') ? f.until : '',
          states: strs(f.states, 60).filter(function (s) { return STATES.indexOf(s) >= 0; }), issues: strs(f.issues, 8, 40), keywords: strs(f.keywords, 8, 40),
          outlets: strs(f.outlets, 6, 80).map(outletName).filter(Boolean), ids: strs(f.ids, 100).filter(function (i) { return BYID[i]; }),
          branch: f.branch === 'exec' || f.branch === 'cong' ? f.branch : '', party: ['D', 'R', 'Bipartisan'].indexOf(f.party) >= 0 ? f.party : '' },
        ids: strs(c.ids, 16).filter(function (i) { return BYID[i]; }), top: kind === 'bubbles' ? Math.max(6, Math.min(24, +c.top || 16)) : Math.max(3, Math.min(20, +c.top || 10))
      },
      followups: strs(o.followups, 3, 160), caveat: str(o.caveat, 300)
    };
    return res;
  }

  /* ---------- counting the chart from the data ---------- */
  function applyFilter(f) {
    return REC.filter(function (r) {
      if (f.types.length && f.types.indexOf(r.t) < 0) return false;
      if (f.since && r.date < f.since) return false;
      if (f.until && r.date > f.until) return false;
      if (f.states.length && !r.states.some(function (s) { return f.states.indexOf(s) >= 0; })) return false;
      if (f.issues.length) { var iss = r.issues.join(' | ').toLowerCase(); if (!f.issues.some(function (x) { return iss.indexOf(x.toLowerCase()) >= 0; })) return false; }
      if (f.keywords.length) { var tx = (r.h + ' ' + r.s + ' ' + r.who + ' ' + r.companies.join(' ')).toLowerCase(); if (!f.keywords.some(function (k) { return tx.indexOf(k.toLowerCase()) >= 0; })) return false; }
      if (f.ids && f.ids.length && f.ids.indexOf(r.id) < 0) return false;
      if (f.outlets.length && !r.outlets.some(function (o) { return f.outlets.indexOf(o) >= 0; })) return false;
      if (f.branch && r.branch !== f.branch) return false;
      if (f.party && r.party !== f.party) return false;
      return true;
    });
  }
  function typeKey(r) { return r.t === 'fed' ? (r.branch === 'exec' ? 'fed-exec' : 'fed-cong') : r.t; }
  function weekStart(s) { var d = pd(s); return iso(addDays(d, -d.getDay())); }
  var TOPICS = [
    [/chatbot|companion/, 'Chatbots'], [/\b(kids?|child|children|minors?|teens?|students?|youth)\b/, 'Kids and teens'], [/deepfake|nonconsensual|explicit image|nudif/, 'Deepfakes'],
    [/\bchips?\b|semiconductor|export control|h20|h200|blackwell/, 'Chips and exports'], [/data cent(er|re)/, 'Data centers'], [/energy|electric|power grid|utilit/, 'Energy'],
    [/copyright|lawsuit|sued|\bsues?\b|litigation/, 'Lawsuits'], [/\bjobs?\b|layoff|workers?|employment|workforce/, 'Jobs'], [/privacy|personal data|surveillance|facial recognition/, 'Privacy and surveillance'],
    [/election|ballot|campaign|super pac|political ad/, 'Elections'], [/cyber|hack|ransomware|breach|malware|vulnerab/, 'Cybersecurity'], [/preempt|moratorium/, 'Preemption'],
    [/executive order/, 'Executive orders'], [/frontier|catastrophic|superintelligen|\bagi\b/, 'Frontier AI risk'], [/\bagents?\b|agentic/, 'AI agents'],
    [/safety (test|eval|framework|report|standard)|evaluat|audit/, 'Safety testing'], [/whistleblow/, 'Whistleblowers'], [/mental health|suicid|self-harm/, 'Mental health'],
    [/health ?care|medical|patients?|insurer/, 'Health care'], [/bio(weapon|logical|security)|pathogen/, 'Biosecurity'], [/military|pentagon|defense department|department of war|weapons?/, 'Military'],
    [/china|chinese|beijing/, 'China'], [/robotaxi|self-driving|autonomous vehicle|waymo/, 'Self-driving cars'], [/\bpolls?\b|survey/, 'Polling'],
    [/investigat|subpoena|probe|attorney general/, 'Investigations'], [/disclos|transparen/, 'Transparency']
  ];
  var CO = ['OpenAI', 'Anthropic', 'Google', 'Meta', 'Microsoft', 'Nvidia', 'xAI', 'Apple', 'Amazon', 'Character.AI', 'Tesla', 'DeepSeek', 'TikTok', 'Perplexity', 'Mistral', 'Palantir', 'Grok', 'ChatGPT', 'Gemini', 'Claude', 'Roblox', 'Snap'];
  var CO_ALIAS = { Grok: 'xAI', ChatGPT: 'OpenAI', Gemini: 'Google', Claude: 'Anthropic', Snap: 'Snapchat' };
  var CO_RE = CO.map(function (c) { return [new RegExp('(^|[^A-Za-z])' + c.replace('.', '\\.') + '(?![A-Za-z])'), CO_ALIAS[c] || c]; });
  function themesOf(r) {
    if (r._th) return r._th;
    var out = [], seen = {}, txt = r.h + ' ' + r.s, low = txt.toLowerCase();
    function add(k, kind) { var n = k.toLowerCase(); if (!k || seen[n]) return; seen[n] = 1; out.push(k); THEME_KIND[k] = THEME_KIND[k] || kind; }
    r.companies.forEach(function (c) { if (!/^(unattributed|unknown|multiple|various|n\/a|none|other)\b/i.test(c)) add(CO_ALIAS[c] || c, 'co'); });
    CO_RE.forEach(function (p) { if (p[0].test(txt)) add(p[1], 'co'); });
    TOPICS.forEach(function (p) { if (p[0].test(low)) add(p[1], 'topic'); });
    r.issues.forEach(function (i) { var t = String(i).trim(); if (t && t.length < 40) add(t.charAt(0).toUpperCase() + t.slice(1), 'topic'); });
    return (r._th = out);
  }
  var THEME_KIND = {};
  function keysOf(r, g) {
    switch (g) {
      case 'theme': return themesOf(r);
      case 'state': return r.states; case 'type': return [typeKey(r)]; case 'issue': return r.issues;
      case 'party': return r.party ? [r.party] : []; case 'branch': return r.branch ? [r.branch] : [];
      case 'who': return r.who ? [r.who] : []; case 'company': return r.companies; case 'outlet': return r.outlets; case 'subtype': return r.sub ? [r.sub] : [];
      case 'month': return [r.date.slice(0, 7)]; case 'week': return [weekStart(r.date)];
    }
    return [];
  }
  function label(k, g) {
    if (g === 'month') { var p = k.split('-'); return MONTHS[+p[1] - 1] + ' ' + p[0]; }
    if (g === 'week') return nice(k);
    if (g === 'type') return GROUP_LABEL[k] || (TYPES[k] ? TYPES[k].label : k);
    return GROUP_LABEL[k] || k;
  }
  function colorFor(k, split) {
    if (split === 'type') return k === 'fed-exec' || k === 'fed-cong' ? SPLIT_COLOR[k] : (TYPES[k] ? TYPES[k].color : 'var(--muted)');
    return SPLIT_COLOR[k] || 'var(--accent)';
  }
  function aggregate(spec) {
    var recs = applyFilter(spec.filter), g = spec.groupBy, sp = spec.splitBy, groups = {};
    recs.forEach(function (r) {
      var parts = sp ? keysOf(r, sp === 'type' ? 'type' : sp) : ['all'];
      if (!parts.length) parts = ['other'];
      keysOf(r, g).forEach(function (k) {
        if (!k) return;
        var G = groups[k] || (groups[k] = { key: k, total: 0, parts: {}, recs: [] });
        G.total++; G.recs.push(r); parts.forEach(function (p) { G.parts[p] = (G.parts[p] || 0) + 1; });
      });
    });
    var list;
    if (g === 'week' || g === 'month') {
      var ks = Object.keys(groups).sort();
      if (ks.length) {
        var cur = pd(ks[0] + (g === 'month' ? '-01' : '')), end = pd(ks[ks.length - 1] + (g === 'month' ? '-01' : '')); list = [];
        while (cur <= end && list.length < 120) {
          var k = g === 'month' ? iso(cur).slice(0, 7) : iso(cur);
          list.push(groups[k] || { key: k, total: 0, parts: {}, recs: [] });
          cur = g === 'month' ? new Date(cur.getFullYear(), cur.getMonth() + 1, 1) : addDays(cur, 7);
        }
      } else list = [];
    } else {
      list = Object.keys(groups).map(function (k) { return groups[k]; }).sort(function (a, b) { return b.total - a.total; }).slice(0, spec.top);
    }
    var splits = {}; list.forEach(function (G) { Object.keys(G.parts).forEach(function (p) { splits[p] = (splits[p] || 0) + G.parts[p]; }); });
    return { list: list, recs: recs, splits: Object.keys(splits).sort(function (a, b) { return splits[b] - splits[a]; }) };
  }

  /* ---------- drawing ---------- */
  function legend(keys, split) {
    var lg = el('div', 'ask-legend');
    keys.forEach(function (k) { var i = el('span'); var sw = el('i'); sw.style.background = colorFor(k, split); i.appendChild(sw); i.appendChild(document.createTextNode(label(k, split === 'type' ? 'type' : split))); lg.appendChild(i); });
    return lg;
  }
  function drawBar(box, A, spec, onPick) {
    if (!A.list.length) { box.appendChild(el('p', 'ask-empty', 'No items match this chart.')); return; }
    var max = Math.max.apply(null, A.list.map(function (G) { return G.total; })) || 1;
    if (spec.splitBy && A.splits.length > 1) box.appendChild(legend(A.splits, spec.splitBy));
    var rows = el('div', 'ask-bars');
    A.list.forEach(function (G) {
      var row = el('button', 'ask-bar'); row.type = 'button';
      row.appendChild(el('span', 'ask-bar-l', label(G.key, spec.groupBy)));
      var tr = el('span', 'ask-bar-t');
      var keys = spec.splitBy ? A.splits : ['all'];
      keys.forEach(function (p) { var n = spec.splitBy ? (G.parts[p] || 0) : G.total; if (!n) return; var seg = el('i'); seg.style.width = (n / max * 100) + '%'; seg.style.background = spec.splitBy ? colorFor(p, spec.splitBy) : 'var(--accent)'; seg.title = (spec.splitBy ? label(p, spec.splitBy === 'type' ? 'type' : spec.splitBy) + ': ' : '') + n; tr.appendChild(seg); });
      row.appendChild(tr); row.appendChild(el('span', 'ask-bar-v', String(G.total)));
      row.setAttribute('aria-label', label(G.key, spec.groupBy) + ': ' + G.total + ' items. Show them.');
      row.addEventListener('click', function () { onPick(G.recs, label(G.key, spec.groupBy)); });
      rows.appendChild(row);
    });
    box.appendChild(rows);
  }
  function drawLine(box, A, spec, onPick) {
    if (A.list.length < 2) { drawBar(box, A, spec, onPick); return; }
    var series = spec.splitBy && A.splits.length > 1 ? A.splits.slice(0, 6) : ['all'];
    if (series.length > 1) box.appendChild(legend(series, spec.splitBy));
    var wrap = el('div', 'ask-line'); box.appendChild(wrap);
    function draw() {
      wrap.textContent = '';
      var W = Math.max(280, wrap.clientWidth || 600), H = 230, L = 34, R = 10, T = 10, B = 28;
      var max = 1; A.list.forEach(function (G) { series.forEach(function (s) { var v = s === 'all' ? G.total : (G.parts[s] || 0); if (v > max) max = v; }); });
      var n = A.list.length, x = function (i) { return L + (W - L - R) * (n === 1 ? 0.5 : i / (n - 1)); }, y = function (v) { return T + (H - T - B) * (1 - v / max); };
      var svg = sv('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, role: 'img' });
      var t = document.createElementNS(SVGNS, 'title'); t.textContent = spec.title || 'Chart'; svg.appendChild(t);
      [0, Math.round(max / 2), max].forEach(function (v) {
        svg.appendChild(sv('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'ask-grid' }));
        var tx = sv('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end', class: 'ask-ax' }); tx.textContent = String(v); svg.appendChild(tx);
      });
      var every = Math.ceil(n / Math.max(2, Math.floor((W - L) / 70)));
      A.list.forEach(function (G, i) { if (i % every && i !== n - 1) return; if (i !== n - 1 && n - 1 - i < every && (n - 1) % every) return; var tx = sv('text', { x: x(i), y: H - 8, 'text-anchor': 'middle', class: 'ask-ax' }); tx.textContent = label(G.key, spec.groupBy); svg.appendChild(tx); });
      series.forEach(function (s) {
        var pts = A.list.map(function (G, i) { return x(i) + ',' + y(s === 'all' ? G.total : (G.parts[s] || 0)); }).join(' ');
        svg.appendChild(sv('polyline', { points: pts, fill: 'none', stroke: s === 'all' ? 'var(--accent)' : colorFor(s, spec.splitBy), 'stroke-width': 2.5, 'stroke-linejoin': 'round' }));
      });
      A.list.forEach(function (G, i) {
        var hit = sv('rect', { x: x(i) - (W - L) / n / 2, y: T, width: Math.max(8, (W - L) / n), height: H - T - B, fill: 'transparent', class: 'ask-hit' });
        var tt = document.createElementNS(SVGNS, 'title'); tt.textContent = label(G.key, spec.groupBy) + ': ' + G.total; hit.appendChild(tt);
        hit.addEventListener('click', function () { onPick(G.recs, label(G.key, spec.groupBy)); });
        svg.appendChild(hit);
        if (G.total) svg.appendChild(sv('circle', { cx: x(i), cy: y(series.length > 1 ? 0 : G.total), r: series.length > 1 ? 0 : 3, fill: 'var(--accent)' }));
      });
      wrap.appendChild(svg);
    }
    draw();
    if (window.ResizeObserver) { var ro = new ResizeObserver(function () { draw(); }); ro.observe(wrap); }
  }
  function drawMap(box, A, spec, onPick) {
    if (!MAP) { drawBar(box, A, spec, onPick); return; }
    var counts = {}, recsBy = {}; A.recs.forEach(function (r) { r.states.forEach(function (s) { counts[s] = (counts[s] || 0) + 1; (recsBy[s] = recsBy[s] || []).push(r); }); });
    var max = Math.max.apply(null, [1].concat(Object.keys(counts).map(function (k) { return counts[k]; })));
    var bk = function (n) { return !n ? 0 : Math.min(5, Math.max(1, Math.ceil(n / max * 5))); };
    var svg = sv('svg', { viewBox: '0 0 ' + MAP.w + ' ' + MAP.h, class: 'ask-map', role: 'img' });
    var t = document.createElementNS(SVGNS, 'title'); t.textContent = spec.title || 'Map'; svg.appendChild(t);
    MAP.s.forEach(function (st) {
      var n = counts[st.n] || 0, p = sv('path', { d: st.d, fill: 'var(--m' + bk(n) + ')', class: 'ask-st' + (n ? ' on' : '') });
      var tt = document.createElementNS(SVGNS, 'title'); tt.textContent = st.n + ': ' + n + (n === 1 ? ' item' : ' items'); p.appendChild(tt);
      if (n) { p.setAttribute('tabindex', '0'); p.addEventListener('click', function () { onPick(recsBy[st.n], st.n); }); p.addEventListener('keydown', function (e) { if (e.key === 'Enter') onPick(recsBy[st.n], st.n); }); }
      svg.appendChild(p);
    });
    box.appendChild(svg);
    var lg = el('div', 'ask-legend');
    [1, 2, 3, 4, 5].forEach(function (b) { var lo = Math.floor((b - 1) / 5 * max) + 1, hi = Math.floor(b / 5 * max); if (hi < lo) return; var i = el('span'); var sw = el('i'); sw.style.background = 'var(--m' + b + ')'; i.appendChild(sw); i.appendChild(document.createTextNode(lo === hi ? String(lo) : lo + '–' + hi)); lg.appendChild(i); });
    box.appendChild(lg);
    var topSt = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; }).slice(0, 5);
    if (topSt.length) box.appendChild(el('p', 'ask-note', 'Most active: ' + topSt.map(function (s) { return s + ' (' + counts[s] + ')'; }).join(', ') + '.'));
  }
  function drawBubbles(box, A, spec, onPick) {
    var L = A.list.filter(function (G) { return G.total > 0; });
    if (L.filter(function (G) { return G.total > 1; }).length >= 6) L = L.filter(function (G) { return G.total > 1; });
    if (!L.length) { box.appendChild(el('p', 'ask-empty', 'No items match this chart.')); return; }
    var max = L[0].total, min = L[L.length - 1].total, R = L.length > 14 ? 62 : 74, r0 = 24, placed = [];
    L.forEach(function (G, i) {
      var r = max === min ? (R + r0) / 2 : r0 + (R - r0) * Math.sqrt((G.total - min) / (max - min));
      var x = 0, y = 0;
      if (i) for (var a = 0, ok = false; !ok && a < 4000; a++) {
        var ang = a * 0.35, d = 6 + a * 1.1; x = Math.cos(ang) * d * 1.5; y = Math.sin(ang) * d * 0.8; ok = true;
        for (var j = 0; j < placed.length; j++) { var P = placed[j]; if (Math.hypot(P.x - x, P.y - y) < P.r + r + 4) { ok = false; break; } }
      }
      placed.push({ x: x, y: y, r: r, G: G });
    });
    var x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    placed.forEach(function (P) { x0 = Math.min(x0, P.x - P.r); x1 = Math.max(x1, P.x + P.r); y0 = Math.min(y0, P.y - P.r); y1 = Math.max(y1, P.y + P.r); });
    var pad = 4, svg = sv('svg', { viewBox: (x0 - pad) + ' ' + (y0 - pad) + ' ' + (x1 - x0 + 2 * pad) + ' ' + (y1 - y0 + 2 * pad), role: 'group', 'aria-label': spec.title || 'Topic bubbles', class: 'ask-bub' });
    var kinds = {};
    placed.forEach(function (P) {
      var G = P.G, name = label(G.key, spec.groupBy), kind = spec.groupBy === 'theme' ? (THEME_KIND[G.key] || 'topic') : spec.groupBy === 'company' ? 'co' : 'topic';
      kinds[kind] = 1;
      var g = sv('g', { class: 'ask-bub-g', tabindex: '0', role: 'button', 'aria-label': name + ': ' + G.total + ' items. Show them.' });
      var c = sv('circle', { cx: P.x, cy: P.y, r: P.r, class: 'ask-bub-c ' + kind }); g.appendChild(c);
      var t = sv('title', {}); t.textContent = name + ': ' + G.total; g.appendChild(t);
      var fs, maxCh, lines, words = name.split(' ');
      function wrap() { var out = [], cur = ''; words.forEach(function (w) { if ((cur + ' ' + w).trim().length <= maxCh) cur = (cur + ' ' + w).trim(); else { if (cur) out.push(cur); cur = w; } }); if (cur) out.push(cur); return out; }
      for (fs = Math.max(10, Math.min(16, P.r / 3.4)); ; fs -= 0.5) {
        maxCh = Math.max(3, Math.floor(P.r * 1.7 / (fs * 0.57))); lines = wrap();
        if ((lines.length <= 2 && lines.every(function (l) { return l.length <= maxCh; })) || fs <= 9) break;
      }
      if (lines.length > 2) { lines = lines.slice(0, 2); lines[1] = lines[1].slice(0, maxCh - 1) + '\u2026'; }
      lines = lines.map(function (l) { return l.length > maxCh ? l.slice(0, maxCh - 1) + '\u2026' : l; });
      var top = P.y - (lines.length * fs * 1.1 + fs * 0.95) / 2 + fs * 0.85;
      lines.forEach(function (l, k) { var tx = sv('text', { x: P.x, y: top + k * fs * 1.1, 'text-anchor': 'middle', class: 'ask-bub-t', 'font-size': fs }); tx.textContent = l; g.appendChild(tx); });
      var n = sv('text', { x: P.x, y: top + lines.length * fs * 1.1 + 1, 'text-anchor': 'middle', class: 'ask-bub-n', 'font-size': Math.max(10, fs * 0.82) }); n.textContent = String(G.total); g.appendChild(n);
      function go() { onPick(G.recs, name); }
      g.addEventListener('click', go); g.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
      svg.appendChild(g);
    });
    if (kinds.co && kinds.topic) { var lg = el('div', 'ask-legend'); [['co', 'Companies and products'], ['topic', 'Topics']].forEach(function (k) { var s = el('span'); var i = el('i', 'ask-bub-key ' + k[0]); s.appendChild(i); s.appendChild(document.createTextNode(k[1])); lg.appendChild(s); }); box.appendChild(lg); }
    box.appendChild(svg);
  }
  /* Always show a visual: if Claude chose none, or its chart matches nothing, build one from the question and the items it read. */
  function spanGroup(recs) { if (!recs.length) return 'week'; var d = recs.map(function (r) { return r.date; }).sort(); return (pd(d[d.length - 1]) - pd(d[0])) / 864e5 > 100 ? 'month' : 'week'; }
  function noFilter() { return { types: [], since: '', until: '', states: [], issues: [], keywords: [], outlets: [], branch: '', party: '', ids: [] }; }
  function hasData(c) {
    if (!c || KINDS.indexOf(c.kind) < 0) return false;
    if (c.kind === 'timeline') return c.ids.length >= 2;
    var A = aggregate(c); return c.kind === 'list' ? A.recs.length > 0 : A.list.some(function (G) { return G.total > 0; });
  }
  function ensureVisual(res, q, items) {
    if (hasData(res.chart)) return res;
    var QQ = readQuestion(q), t = ' ' + q.toLowerCase() + ' ', ids = (items || []).map(function (r) { return r.id; });
    var f = noFilter(); f.types = QQ.types.slice(); f.states = QQ.states.slice(); f.outlets = QQ.outlets.slice(); f.since = QQ.win.since || ''; f.until = QQ.win.until || '';
    var narrowed = f.types.length || f.states.length || f.outlets.length || f.since || f.until;
    if ((!narrowed || applyFilter(f).length < 5) && ids.length) { f = noFilter(); f.ids = ids; }
    var tl = res.chart && res.chart.ids && res.chart.ids.length ? res.chart.ids : [];
    var want = /\b(where|which states?|states|map|geograph|regions?|nationwide|across the country)\b/.test(t) ? 'map'
      : /(over time|trend|pace|since |per month|by month|each month|monthly|weekly|by week|growing|rising|increas|accelerat|slow(ing|ed)? down|changed?)/.test(t) ? 'line'
      : /\b(how did|unfold|unfolded|sequence|chronolog|timeline|what happened|history of)\b/.test(t) && ids.length >= 3 ? 'timeline' : 'bubbles';
    var tries = [want, 'bubbles', 'bar'];
    for (var i = 0; i < tries.length; i++) {
      var k = tries[i], c = { kind: k, title: '', groupBy: k === 'map' ? 'state' : k === 'line' ? spanGroup(applyFilter(f)) : k === 'bar' ? 'type' : 'theme', splitBy: k === 'line' ? 'type' : null, filter: f, ids: [], top: k === 'bubbles' ? 16 : 10 };
      if (k === 'timeline') c.ids = (tl.length >= 2 ? tl : ids).slice(0, 10);
      c.title = k === 'map' ? 'Where these items are' : k === 'line' ? 'Items over time' : k === 'timeline' ? 'How it unfolded' : k === 'bubbles' ? 'What these items are about' : 'What kinds of items these are';
      if (hasData(c) && (k !== 'line' || aggregate(c).list.length >= 3)) { res.chart = c; res.autoChart = true; return res; }
    }
    var all = noFilter(); res.chart = { kind: 'bubbles', title: 'What Statehouse covers', groupBy: 'theme', splitBy: null, filter: all, ids: [], top: 16 }; res.autoChart = true;
    return res;
  }
  function drawTimeline(box, spec) {
    var items = spec.ids.map(function (i) { return BYID[i]; }).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    var ol = el('ol', 'ask-tl');
    items.forEach(function (r) {
      var li = el('li'); var dot = el('i'); dot.style.background = TYPES[r.t].color; li.appendChild(dot);
      li.appendChild(el('span', 'ask-tl-d', nice(r.date)));
      var b = el('button', 'ask-link', r.h); b.type = 'button'; b.addEventListener('click', function () { openItem(r); }); li.appendChild(b);
      li.appendChild(el('span', 'ask-tl-t', TYPES[r.t].label));
      ol.appendChild(li);
    });
    box.appendChild(ol);
  }
  function drawList(box, A, spec) {
    var recs = A.recs.slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
    if (!recs.length) { box.appendChild(el('p', 'ask-empty', 'No items match.')); return; }
    var want = spec.filter.outlets, ol = el('ol', 'ask-list'), shown = 0;
    var moreBtn = el('button', 'chip'); moreBtn.type = 'button';
    function more(n) {
      recs.slice(shown, shown + n).forEach(function (r) {
        var li = el('li');
        li.appendChild(el('span', 'ask-item-d', nice(r.date) + ', ' + r.date.slice(0, 4)));
        var tag = el('span', 'ask-tag', TYPES[r.t].label); tag.style.color = TYPES[r.t].color; li.appendChild(tag);
        var b = el('button', 'ask-link', r.h); b.type = 'button'; b.addEventListener('click', function () { openItem(r); }); li.appendChild(b);
        var ls = r.links.filter(function (L) { return !want.length || want.indexOf(L.o) >= 0; }).slice(0, 3);
        if (ls.length) {
          var sp = el('span', 'ask-out-links');
          ls.forEach(function (L) { var a = el('a', null, (L.title ? L.title : L.label) + ' \u2197'); a.href = L.url; a.target = '_blank'; a.rel = 'noopener'; a.title = L.label; sp.appendChild(a); });
          li.appendChild(sp);
        }
        ol.appendChild(li);
      });
      shown = Math.min(recs.length, shown + n);
      moreBtn.hidden = shown >= recs.length; moreBtn.textContent = 'Show all ' + recs.length;
    }
    moreBtn.addEventListener('click', function () { more(recs.length); });
    box.appendChild(ol); box.appendChild(moreBtn); more(40);
  }
  function openItem(r) { if (window.statehouseGo) window.statehouseGo(TYPES[r.t].view, r.id); }
  function itemRow(r) {
    var li = el('li', 'ask-item');
    var tag = el('span', 'ask-tag', TYPES[r.t].label); tag.style.color = TYPES[r.t].color; li.appendChild(tag);
    li.appendChild(el('span', 'ask-item-d', nice(r.date)));
    var b = el('button', 'ask-link', r.h); b.type = 'button'; b.addEventListener('click', function () { openItem(r); }); li.appendChild(b);
    return li;
  }

  /* ---------- the answer card ---------- */
  var current = null, ctrl = null;
  function status(card, text) { var s = card.querySelector('.ask-status'); if (s) s.textContent = text; }
  function shell(q) {
    out.textContent = '';
    var card = el('article', 'ask-card');
    card.appendChild(el('p', 'ask-q-echo', q));
    card.appendChild(el('p', 'ask-status', 'Reading the site…'));
    var h = el('h2', 'ask-title'); card.appendChild(h);
    card.appendChild(el('p', 'ask-answer'));
    out.appendChild(card);
    return card;
  }
  function render(card, q, res, opts) {
    opts = opts || {};
    card.querySelector('.ask-status').remove();
    card.querySelector('.ask-title').textContent = res.title;
    card.querySelector('.ask-answer').textContent = res.answer;
    if (res.points.length) {
      var ul = el('ul', 'ask-points');
      res.points.forEach(function (p) {
        var li = el('li'); li.appendChild(el('span', null, p.text + ' '));
        p.ids.forEach(function (id) { var r = BYID[id]; var b = el('button', 'ask-cite', TYPES[r.t].label + ' · ' + nice(r.date)); b.type = 'button'; b.title = r.h; b.addEventListener('click', function () { openItem(r); }); li.appendChild(b); });
        ul.appendChild(li);
      });
      card.appendChild(ul);
    }
    var spec = res.chart;
    {
      var fig = el('figure', 'ask-fig');
      fig.appendChild(el('figcaption', 'ask-fig-h', spec.title || 'Chart'));
      var box = el('div', 'ask-chart'); fig.appendChild(box);
      var ev = el('div', 'ask-ev');
      function pickList(recs, what) {
        ev.textContent = '';
        var head = el('p', 'ask-ev-h'); head.appendChild(el('b', null, recs.length + (recs.length === 1 ? ' item' : ' items')));
        head.appendChild(document.createTextNode(what ? ' · ' + what : ' behind this chart')); ev.appendChild(head);
        var ol = el('ul', 'ask-items'); recs.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }).slice(0, 10).forEach(function (r) { ol.appendChild(itemRow(r)); }); ev.appendChild(ol);
        if (recs.length > 10) { var all = el('button', 'chip', 'Show all ' + recs.length); all.type = 'button'; all.addEventListener('click', function () { ol.textContent = ''; recs.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }).forEach(function (r) { ol.appendChild(itemRow(r)); }); all.remove(); }); ev.appendChild(all); }
      }
      if (spec.kind === 'timeline') drawTimeline(box, spec);
      else {
        var A = aggregate(spec);
        if (spec.kind === 'line' && spec.groupBy === 'week' && A.list.length) { var lastW = A.list[A.list.length - 1].key; if (addDays(pd(lastW), 6) > TODAY) A.partial = true; }
        if (spec.kind === 'list') {
          if (A.recs.length >= 3) {
            var TA = aggregate({ kind: 'bubbles', groupBy: 'theme', splitBy: null, filter: Object.assign({}, spec.filter), top: 12 });
            if (TA.list.length >= 2) { var tb = el('div', 'ask-sub'); tb.appendChild(el('p', 'ask-sub-h', 'What these articles are about')); drawBubbles(tb, TA, { groupBy: 'theme', title: 'Topics in these articles' }, function (r, w) { pickList(r, w); ev.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }); box.appendChild(tb); }
          }
          drawList(box, A, spec);
        }
        else if (spec.kind === 'bubbles') drawBubbles(box, A, spec, pickList);
        else if (spec.kind === 'map') drawMap(box, A, spec, pickList);
        else if (spec.kind === 'line') drawLine(box, A, spec, pickList);
        else drawBar(box, A, spec, pickList);
        if (spec.kind === 'list') fig.appendChild(el('p', 'ask-note', A.recs.length + (A.recs.length === 1 ? ' item' : ' items') + ' on Statehouse' + (spec.filter.outlets.length ? ' cite ' + spec.filter.outlets.join(' or ') : ' match') + (spec.filter.since ? ' since ' + nice(spec.filter.since) : '') + '. Headlines open the item on Statehouse; the \u2197 links go to the article.'));
        else { fig.appendChild(el('p', 'ask-note', (A.partial ? 'The last week is still in progress. ' : '') + 'Counted from ' + A.recs.length + ' items on Statehouse' + (spec.filter.since ? ' since ' + nice(spec.filter.since) : '') + '. Click ' + (spec.kind === 'map' ? 'a state' : spec.kind === 'bubbles' ? 'a bubble' : 'a bar or point') + ' to see the items.' + (res.autoChart ? ' Chart picked automatically from the question.' : '')));
        pickList(A.recs, ''); }
      }
      fig.appendChild(ev);
      card.appendChild(fig);
    }
    if (res.caveat) card.appendChild(el('p', 'ask-caveat', res.caveat));
    var tools = el('div', 'ask-tools');
    var sb = el('button', 'chip', 'Save a link'); sb.type = 'button'; sb.addEventListener('click', function () { saveLink(q, res, tools); });
    var db = el('button', 'chip', 'Download report'); db.type = 'button'; db.addEventListener('click', function () { download(q, res, card, tools); });
    tools.appendChild(sb); tools.appendChild(db);
    card.appendChild(tools);
    if (res.followups.length) {
      var fu = el('div', 'ask-starters'); fu.appendChild(el('span', 'flabel', 'Ask next'));
      res.followups.forEach(function (f) { var b = el('button', 'ask-chip', f); b.type = 'button'; b.addEventListener('click', function () { input.value = f; ask(f); }); fu.appendChild(b); });
      card.appendChild(fu);
    }
    card.appendChild(el('p', 'ask-fine', opts.saved ? 'Saved answer from ' + opts.saved + '. The chart is recounted from today\u2019s data.' : 'AI-generated from Statehouse data. Check the linked items before relying on a detail.'));
    current = { q: q, res: res };
  }

  var Q = null;
  function ask(q) {
    q = String(q || '').trim().slice(0, 400);
    if (!q) return;
    if (ctrl) ctrl.abort();
    ctrl = new AbortController(); var my = ctrl;
    var card = shell(q); goBtn.disabled = true;
    try { history.replaceState(null, '', '#ask'); } catch (e) {}
    out.scrollIntoView({ block: 'start', behavior: 'smooth' });
    Promise.all([load(), getSample()]).then(function (v) {
      var sample = v[1];
      if (!sample) { status(card, 'Ask Statehouse isn\u2019t available right now. Please check back soon.'); goBtn.disabled = false; return; }
      Q = readQuestion(q); var P = pick(Q), C = context(P, Q);
      status(card, 'Read ' + P.items.length + ' matching items' + (Q.outlets.length ? ' (including everything citing ' + Q.outlets.join(' or ') + ')' : '') + '. Writing the answer…');
      return sample(prompt(q, C), {
        modelTier: 'default', signal: my.signal, cache: true,
        onText: function (o) {
          if (my !== ctrl) return;
          var t = partialField(o.text, 'title'), a = partialField(o.text, 'answer');
          if (t) card.querySelector('.ask-title').textContent = t;
          if (a) card.querySelector('.ask-answer').textContent = a;
        }
      }).then(function (r) {
        if (my !== ctrl) return;
        var res; try { res = clean(extractJSON(r.text)); } catch (e) { status(card, 'The answer came back in an unexpected shape. Please try again.'); return; }
        if (Q.outlets.length && !res.chart.filter.outlets.length && /\b(all|list|pull|show|every|articles?|stories|pieces|coverage)\b/i.test(q))
          res.chart = { kind: 'list', title: 'Everything citing ' + Q.outlets.join(' or '), groupBy: 'state', splitBy: null, ids: [], top: 10,
            filter: { types: [], since: Q.win.since || '', until: Q.win.until || '', states: [], issues: [], keywords: [], outlets: Q.outlets, branch: '', party: '' } };
        render(card, q, ensureVisual(res, q, P.items));
      });
    }).catch(function (e) {
      if (my !== ctrl || (e && e.name === 'AbortError')) return;
      var code = e && e.code;
      status(card, code === 'rate_limited' ? 'Too many questions just now. Wait a minute and try again.' : code === 'budget' ? 'Ask has reached its daily limit. Please try again tomorrow.' : code === 'not_granted' ? 'Asking Claude was not allowed. Approve it to try the feature.' : 'Something went wrong getting an answer. Please try again.');
    }).then(function () { if (my === ctrl) goBtn.disabled = false; });
  }

  form.addEventListener('submit', function (e) { e.preventDefault(); ask(input.value); });
  input.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(input.value); } });

  /* ---------- saving: a link (stored answer) and a downloadable report ---------- */
  function note(tools, text) { var n = tools.querySelector('.ask-saved') || tools.appendChild(el('span', 'ask-saved')); n.textContent = text; }
  function rid() { var a = 'abcdefghijkmnpqrstuvwxyz23456789', s = ''; var b = new Uint8Array(10); crypto.getRandomValues(b); b.forEach(function (x) { s += a[x % a.length]; }); return s; }
  function saveLink(q, res, tools) {
    var useDb = window.claude && window.claude.use ? window.claude.use('db') : Promise.resolve(null);
    useDb.then(function (db) {
      if (!db) { note(tools, 'Saving links isn\u2019t available in this view.'); return; }
      var id = rid();
      return db.doc('reports/' + id).set({ q: q, res: res, created: new Date().toISOString() }).then(function () {
        try { history.replaceState(null, '', '#r-' + id); } catch (e) {}
        note(tools, 'Saved. This page\u2019s link now opens this answer: use Share \u2192 Copy link.');
      });
    }).catch(function () { note(tools, 'Couldn\u2019t save the link. Please try again.'); });
  }
  function openSaved(id) {
    var card = shell('Saved answer'); status(card, 'Opening the saved answer…');
    Promise.all([load(), window.claude && window.claude.use ? window.claude.use('db') : null]).then(function (v) {
      var db = v[1]; if (!db) { status(card, 'Saved answers can\u2019t be opened in this view.'); return; }
      var timer = setTimeout(function () { status(card, 'This is taking a while. Check your connection and reload.'); }, 10000);
      return db.doc('reports/' + id).get().then(function (snap) {
        clearTimeout(timer);
        if (!snap.exists) { status(card, 'That saved answer wasn\u2019t found.'); return; }
        var d = snap.data(); var q = str(d.q, 400) || 'Saved answer';
        card.querySelector('.ask-q-echo').textContent = q; input.value = q;
        render(card, q, ensureVisual(clean(d.res), q, null), { saved: d.created ? nice(String(d.created).slice(0, 10)) : 'earlier' });
      });
    }).catch(function () { status(card, 'Couldn\u2019t open the saved answer.'); });
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function inlineChart(node) {
    if (!node) return '';
    var clone = node.cloneNode(true), a = node.querySelectorAll('*'), b = clone.querySelectorAll('*');
    for (var i = 0; i < a.length; i++) {
      var cs = getComputedStyle(a[i]), t = b[i];
      ['fill', 'stroke', 'background-color', 'color'].forEach(function (p) { var v = cs.getPropertyValue(p); if (v) t.style.setProperty(p, v); });
      t.removeAttribute('tabindex');
      if (t.tagName === 'BUTTON') { var sp = document.createElement('div'); sp.className = t.className; sp.setAttribute('style', t.getAttribute('style') || ''); while (t.firstChild) sp.appendChild(t.firstChild); t.parentNode.replaceChild(sp, t); }
    }
    return clone.outerHTML;
  }
  function download(q, res, card, tools) {
    var useDl = window.claude && window.claude.use ? window.claude.use('downloads') : Promise.resolve(null);
    var cited = []; res.points.forEach(function (p) { p.ids.forEach(function (i) { if (cited.indexOf(i) < 0) cited.push(i); }); });
    var srcHtml = cited.map(function (i) {
      var r = BYID[i]; return '<li><b>' + esc(nice(r.date)) + ' · ' + esc(TYPES[r.t].label) + ':</b> ' + esc(r.h) +
        (r.src.length ? ' <span class="s">' + r.src.map(function (s) { return '<a href="' + esc(s.url) + '">' + esc(s.outlet || 'Source') + '</a>'; }).join(' · ') + '</span>' : '') + '</li>';
    }).join('');
    var html = '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(res.title) + ' | Statehouse</title><style>' +
      'body{font:16px/1.6 Georgia,serif;color:#121212;background:#fff;max-width:760px;margin:40px auto;padding:0 20px}h1{font-size:30px;line-height:1.15;margin:6px 0 12px}' +
      '.k{font:700 12px/1.4 system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#174E73}.q{font:italic 17px/1.5 Georgia,serif;color:#555B61}' +
      'ul{padding-left:20px}li{margin:6px 0}.s,.n{font:13px/1.5 system-ui,sans-serif;color:#555B61}a{color:#174E73}figure{margin:24px 0;border:1px solid #ddd;padding:16px}' +
      'figcaption{font:700 15px system-ui,sans-serif;margin-bottom:10px}.ask-bars{display:grid;gap:6px}.ask-bar{display:grid;grid-template-columns:minmax(0,180px) 1fr 40px;gap:10px;align-items:center;font:13px system-ui,sans-serif}' +
      '.ask-bar-t{display:flex;height:16px;background:#f1f2f3}.ask-bar-t i{display:block;height:100%}.ask-bar-v{text-align:right;font-weight:700}' +
      '.ask-legend{display:flex;flex-wrap:wrap;gap:12px;font:12px system-ui,sans-serif;margin-bottom:8px}.ask-legend i{display:inline-block;width:10px;height:10px;margin-right:5px}' +
      '.ask-tl{list-style:none;padding:0}.ask-tl li{display:flex;gap:10px;align-items:baseline;font:14px system-ui,sans-serif}.ask-tl i{width:9px;height:9px;border-radius:50%;flex:none}.ask-tl-t{color:#555B61;font-size:12px}' +
      'svg{max-width:100%;height:auto}.ask-ax{font:11px system-ui,sans-serif}.ask-grid{stroke:#ddd}.ask-note{font:12px system-ui,sans-serif;color:#555B61}</style></head><body>' +
      '<p class="k">Statehouse · AI-generated report · ' + esc(nice(iso(new Date()))) + ', ' + new Date().getFullYear() + '</p>' +
      '<p class="q">Question: ' + esc(q) + '</p><h1>' + esc(res.title) + '</h1><p>' + esc(res.answer) + '</p>' +
      (res.points.length ? '<ul>' + res.points.map(function (p) { return '<li>' + esc(p.text) + '</li>'; }).join('') + '</ul>' : '') +
      (res.chart && KINDS.indexOf(res.chart.kind) >= 0 ? '<figure><figcaption>' + esc(res.chart.title || 'Chart') + '</figcaption>' + inlineChart(card.querySelector('.ask-chart')) + '</figure>' : '') +
      (res.caveat ? '<p class="n">' + esc(res.caveat) + '</p>' : '') +
      (srcHtml ? '<h2 style="font-size:18px">Items cited</h2><ul>' + srcHtml + '</ul>' : '') +
      '<p class="n">Generated by an AI model from data on statehouse.news; figures in the chart were counted directly from that data. Check the linked reporting before relying on a detail.</p></body></html>';
    var slug = res.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'report';
    useDl.then(function (dl) {
      if (!dl) { note(tools, 'Downloads aren\u2019t available in this view.'); return; }
      return dl.save({ filename: 'statehouse-' + slug + '.html', data: html }).then(function () { note(tools, 'Report saved.'); });
    }).catch(function (e) { note(tools, e && e.code === 'declined' ? 'Download cancelled.' : 'Couldn\u2019t save the report.'); });
  }

  /* ---------- opening a saved link ---------- */
  function fromHash() { var m = location.hash.match(/^#r-([a-z0-9]{6,20})$/); if (m) { if (window.statehouseShow) window.statehouseShow('ask'); openSaved(m[1]); } }
  window.addEventListener('hashchange', fromHash);
  fromHash();
})();
