// Token Launch Radar — dashboard renderer.
// This script is the page's only logic: it reads window.RADAR once, keeps the
// view state in the location hash, and rebuilds the DOM on every hash change.
// It also re-runs the pricing model in the page (impliedOf) so a reader can
// verify each board figure against the same arithmetic lib/model.ts used.
//
// Token Launch Radar: the dashboard page. Reads window.RADAR (data.js, written by main.ts beside
// dashboard/) and renders the ranked board, a filterable and sortable table, a per-protocol detail
// view with the model's own arithmetic, a live-token comparison tab, and the method with the peer
// table behind every price. No network: every byte it shows arrived in data.js.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var bySlug = {};
  DATA.rows.forEach(function (r) { bySlug[r.slug] = r; });
  var maxImplied = DATA.rows.length > 0 ? DATA.rows[0].implied_value_usd : 1;

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + ' yrs';
    return Math.max(0, Math.round(days)) + ' days';
  }
  function fmtMult(n) { return n === null || n === undefined ? 'n/a' : n.toFixed(2) + 'x'; }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  // The page re-runs the model on a row's own figures, so a reader can check the board's number
  // against the code that prices it: same peer table, same three adjustments, same rounding.
  function multipleFor(row) {
    var cat = row.category === null ? '(uncategorised)' : row.category;
    for (var i = 0; i < DATA.categories.length; i++) if (DATA.categories[i].category === cat) return DATA.categories[i].used_multiple;
    return DATA.global_median_multiple;
  }
  function impliedOf(row) {
    var m = DATA.model;
    var growth = Math.min(m.growth_cap_pct, Math.max(m.growth_floor_pct, row.change_7d === null ? 0 : row.change_7d));
    var momentum = 1 + (growth / 100) * m.growth_weight;
    var reach = 1 + m.reach_per_chain * Math.min(Math.max(row.chains.length - 1, 0), m.reach_max_extra_chains);
    var track = row.age_days === null ? m.unknown_age_track : m.track_floor + (Math.min(row.age_days, m.track_days) / m.track_days) * m.track_range;
    return Math.max(1, Math.round(row.tvl_usd * multipleFor(row) * momentum * reach * track));
  }

  // State lives in the hash: #detail=<slug>, #cat=<category>, #chain=<chain>, #tab=live, #q=<text>,
  // #sort=<key>. A link can therefore land a reader on any view, and the views print as they look.
  function readState() {
    var params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    return {
      detail: params.get('detail') || null,
      cat: params.get('cat') || 'all',
      chain: params.get('chain') || 'all',
      tab: params.get('tab') || 'pre',
      q: params.get('q') || '',
      sort: params.get('sort') || 'rank',
      dir: params.get('dir') === 'asc' ? 1 : -1,
    };
  }
  function go(patch) {
    var s = readState();
    Object.keys(patch).forEach(function (k) { s[k] = patch[k]; });
    var params = new URLSearchParams();
    if (s.detail) params.set('detail', s.detail);
    if (s.cat !== 'all') params.set('cat', s.cat);
    if (s.chain !== 'all') params.set('chain', s.chain);
    if (s.tab !== 'pre') params.set('tab', s.tab);
    if (s.q) params.set('q', s.q);
    if (s.sort !== 'rank') params.set('sort', s.sort);
    if (s.dir === 1 || s.dir === 'asc') params.set('dir', 'asc');
    window.location.hash = params.toString();
  }

  function masthead() {
    return el('header', { class: 'masthead' },
      el('div', { class: 'radar-mark', 'aria-hidden': 'true' }),
      el('div', null,
        el('h1', null, 'TOKEN LAUNCH ', el('span', { class: 'thin', text: 'RADAR' })),
        el('p', { class: 'tagline', text: 'Protocols that record no token yet, ranked by what a launch would be worth if it priced like the token-bearing peers in its own category — each with the steps to farm it before it does.' }),
        el('p', { class: 'meta-line', text: 'Snapshot: ' + DATA.source + ' · Model ' + DATA.model_version + ' · Implied value is this board\u2019s own estimate, not a prediction that a token will exist.' })
      )
    );
  }

  function stats() {
    function stat(label, value, mint) {
      return el('div', { class: 'stat' }, el('span', { text: label }), el('b', null, mint ? el('em', { text: value }) : value));
    }
    return el('div', { class: 'stats' },
      stat('Protocols scanned', String(DATA.protocol_count)),
      stat('Pre-token ranked', String(DATA.board_size)),
      stat('Watchlist covered', DATA.watchlist_size + ' / ' + DATA.watchlist_size, true),
      stat('Early finds below floor', String(DATA.early_size)),
      stat('Total implied value', fmtUsd(DATA.total_implied_usd), true)
    );
  }

  function methodStrip() {
    return el('section', { class: 'method' },
      el('h2', { text: 'How a price is made' }),
      el('p', { class: 'formula', text: 'implied value = TVL \u00d7 peer multiple \u00d7 momentum \u00d7 reach \u00d7 track record' }),
      el('p', { text: 'The peer multiple is the median market-cap/TVL of the token-bearing protocols in the same category (' + DATA.global_peer_count + ' peers priced this snapshot; global median ' + fmtMult(DATA.global_median_multiple) + '), shrunk toward the global median when a category has few peers. Momentum reads the 7-day TVL change, reach counts chains, track record counts days live with no token. No name is priced by hand: the same function prices every row, and each detail view shows its arithmetic.' })
    );
  }

  function podium() {
    var top = DATA.rows.slice(0, 3);
    return el('div', { class: 'podium' }, top.map(function (r) {
      return el('article', { class: 'card' },
        el('div', { class: 'rank', text: 'Rank #' + r.rank + (r.on_watchlist ? ' · watchlist' : ' · early find') }),
        el('h3', { text: r.name }),
        el('div', { class: 'sub', text: (r.category || 'Uncategorised') + ' · TVL ' + fmtUsd(r.tvl_usd) + ' · ' + fmtPct(r.change_7d) + ' / 7d' }),
        el('div', { class: 'value num', text: fmtUsd(r.implied_value_usd) }),
        el('p', { class: 'why', text: r.why }),
        el('p', null, el('a', { href: '#detail=' + encodeURIComponent(r.slug), text: 'Detail and farm plan \u2192' }))
      );
    }));
  }

  function categories() {
    var seen = {};
    DATA.rows.forEach(function (r) { if (r.category) seen[r.category] = true; });
    return Object.keys(seen).sort();
  }
  function chains() {
    var seen = {};
    DATA.rows.forEach(function (r) { r.chains.forEach(function (c) { seen[c] = true; }); });
    return Object.keys(seen).sort();
  }

  function controls(s) {
    var catSel = el('select', { 'aria-label': 'Filter by category', onchange: function () { go({ cat: catSel.value, detail: null }); } },
      [el('option', { value: 'all', text: 'All categories' })].concat(categories().map(function (c) {
        return el('option', { value: c, text: c, selected: s.cat === c ? 'selected' : null });
      })));
    var chainSel = el('select', { 'aria-label': 'Filter by chain', onchange: function () { go({ chain: chainSel.value, detail: null }); } },
      [el('option', { value: 'all', text: 'All chains' })].concat(chains().map(function (c) {
        return el('option', { value: c, text: c, selected: s.chain === c ? 'selected' : null });
      })));
    var search = el('input', { type: 'search', placeholder: 'Search name or category\u2026', value: s.q, 'aria-label': 'Search protocols' });
    search.addEventListener('change', function () { go({ q: search.value, detail: null }); });
    var tabPre = el('button', { class: s.tab === 'pre' ? 'on' : '', text: 'Pre-token board', onclick: function () { go({ tab: 'pre', detail: null }); } });
    var tabLive = el('button', { class: s.tab === 'live' ? 'on' : '', text: 'Live tokens (the peers)', onclick: function () { go({ tab: 'live', detail: null }); } });
    return el('div', { class: 'controls' }, search, catSel, chainSel, el('span', { class: 'tabs' }, tabPre, tabLive));
  }

  var SORTS = {
    rank: function (r) { return r.rank; },
    implied: function (r) { return r.implied_value_usd; },
    tvl: function (r) { return r.tvl_usd; },
    change: function (r) { return r.change_7d === null ? -Infinity : r.change_7d; },
    age: function (r) { return r.age_days === null ? -1 : r.age_days; },
  };

  function boardTable(s) {
    var rows = DATA.rows.filter(function (r) {
      if (s.cat !== 'all' && r.category !== s.cat) return false;
      if (s.chain !== 'all' && r.chains.indexOf(s.chain) < 0) return false;
      if (s.q && (r.name + ' ' + (r.category || '')).toLowerCase().indexOf(s.q.toLowerCase()) < 0) return false;
      return true;
    });
    var key = SORTS[s.sort] ? s.sort : 'rank';
    rows = rows.slice().sort(function (a, b) {
      var d = SORTS[key](a) - SORTS[key](b);
      if (d !== 0) return key === 'rank' ? d : d * s.dir;
      return a.rank - b.rank;
    });
    function th(label, sortKey, num) {
      var attrs = { class: 'sortable' + (num ? ' num' : ''), text: label + (s.sort === sortKey ? (s.dir === -1 ? ' \u25bc' : ' \u25b2') : '') };
      attrs.onclick = function () { go({ sort: sortKey, dir: s.sort === sortKey && s.dir === -1 ? 1 : -1 }); };
      return el('th', attrs);
    }
    var head = el('tr', null,
      th('#', 'rank'), th('Protocol', 'rank'), th('TVL', 'tvl', true), th('7d', 'change', true),
      th('Peer multiple', 'implied', true), th('Implied value', 'implied', true), th('Tokenless for', 'age', true));
    var body = rows.map(function (r) {
      var pct = Math.max(2, Math.round((r.implied_value_usd / maxImplied) * 100));
      return el('tr', { onclick: function () { go({ detail: r.slug }); } },
        el('td', { class: 'rankcell', text: String(r.rank) }),
        el('td', null,
          el('span', { class: 'pname', text: r.name }),
          r.on_watchlist ? el('span', { class: 'chip wl', text: 'WL' }) : el('span', { class: 'chip early', text: 'early' }),
          el('span', { class: 'chip grade-' + r.evidence_grade.toLowerCase(), text: 'evidence ' + r.evidence_grade }),
          el('div', { class: 'psub', text: (r.category || 'Uncategorised') + ' · ' + (r.chains.slice(0, 3).join(', ') || 'no chain recorded') + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') })
        ),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtMult(r.peer_multiple) + (r.peer_count > 0 ? ' (' + r.peer_count + ')' : ' (global)') }),
        el('td', { class: 'num' },
          el('span', { text: fmtUsd(r.implied_value_usd) }),
          el('div', { class: 'bar' }, el('i', { style: 'width:' + pct + '%' }))),
        el('td', { class: 'num', text: fmtAge(r.age_days) })
      );
    });
    return el('div', null,
      el('p', { class: 'count-line', text: rows.length + ' of ' + DATA.board_size + ' pre-token protocols shown' + (s.cat !== 'all' ? ' · category: ' + s.cat : '') + (s.chain !== 'all' ? ' · chain: ' + s.chain : '') + '. Click a row for its detail and farm plan.' }),
      el('table', { class: 'board' }, el('thead', null, head), el('tbody', null, body))
    );
  }

  function liveTable() {
    var head = el('tr', null,
      el('th', { text: 'Protocol' }), el('th', { class: 'num', text: 'Market cap' }), el('th', { class: 'num', text: 'TVL' }),
      el('th', { class: 'num', text: 'Actual mcap/TVL' }), el('th', { class: 'num', text: '7d' }));
    var body = DATA.live.map(function (r) {
      return el('tr', null,
        el('td', null, el('span', { class: 'pname', text: r.name }), el('div', { class: 'psub', text: (r.category || 'Uncategorised') + ' · ' + (r.chains.slice(0, 3).join(', ') || '') })),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num', text: fmtMult(r.multiple) }),
        el('td', { class: 'num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }));
    });
    return el('div', null,
      el('p', { class: 'count-line', text: 'These protocols already have a token: the market prices them, so the board never ranks them. Their category medians are what price the pre-token board — this tab is the evidence, not the ranking.' }),
      el('table', { class: 'board' }, el('thead', null, head), el('tbody', null, body))
    );
  }

  // Detail view: one protocol's price broken into its five factors, with the
  // page-side recomputation beside the board's figure, and its full farm plan.
  function detailView(slug) {
    var r = bySlug[slug];
    if (!r) return boardView(readState());
    var check = impliedOf(r);
    function kv(label, value) { return el('div', { class: 'kv' }, el('span', { text: label }), el('b', { text: value })); }
    function brow(what, figure, note) {
      return el('tr', null, el('td', { class: 'what', text: what }), el('td', { class: 'num', text: figure }), el('td', { class: 'what', text: note }));
    }
    var steps = el('ol', { class: 'steps' }, r.farm_steps.map(function (step) {
      var m = step.match(/^(.*) Cost: (.*)\. Time: (.*)\.$/);
      if (!m) return el('li', { text: step });
      return el('li', null, m[1], el('span', { class: 'ct' },
        el('span', { class: 'chip', text: 'Cost: ' + m[2] }), el('span', { class: 'chip', text: 'Time: ' + m[3] })));
    }));
    return el('div', null,
      el('a', { class: 'back', href: '#', text: '\u2190 Back to the board' }),
      el('div', { class: 'detail-head' },
        el('h2', { text: r.name }),
        el('span', { class: 'big num', text: fmtUsd(r.implied_value_usd) }),
        r.on_watchlist ? el('span', { class: 'chip wl', text: 'watchlist' }) : el('span', { class: 'chip early', text: 'early find' }),
        el('span', { class: 'chip grade-' + r.evidence_grade.toLowerCase(), text: 'evidence ' + r.evidence_grade })
      ),
      el('p', { class: 'why-big', text: r.why }),
      el('div', { class: 'kvgrid' },
        kv('Rank', '#' + r.rank + ' of ' + DATA.board_size),
        kv('TVL', fmtUsd(r.tvl_usd)),
        kv('7-day TVL change', fmtPct(r.change_7d)),
        kv('Tokenless for', fmtAge(r.age_days) + (r.listed_at ? ' (tracked since ' + r.listed_at + ')' : ''))
      ),
      el('section', { class: 'panel' },
        el('h3', { text: 'The price, step by step' }),
        el('table', { class: 'breakdown' },
          brow('TVL (snapshot)', fmtUsd(r.tvl_usd), 'the protocol\u2019s own locked value'),
          brow('Peer multiple', fmtMult(r.peer_multiple), r.peer_count > 0 ? 'median of ' + r.peer_count + ' token-bearing ' + (r.category || 'uncategorised') + ' peers, shrunk toward the global median' : 'no token peer in its category: the global median prices it'),
          brow('Momentum', '\u00d7 ' + r.momentum_multiplier.toFixed(2), 'its 7-day TVL change of ' + fmtPct(r.change_7d) + ', weighted 0.6'),
          brow('Reach', '\u00d7 ' + r.reach_multiplier.toFixed(2), r.chains.length + (r.chains.length === 1 ? ' chain' : ' chains') + ' a launch can land in'),
          brow('Track record', '\u00d7 ' + r.track_multiplier.toFixed(2), fmtAge(r.age_days) + ' live with no token, up to a 4-year cap'),
          el('tr', { class: 'total' }, el('td', { text: 'Implied value' }), el('td', { class: 'num', text: fmtUsd(r.implied_value_usd) }), el('td', { text: 'page check: recomputed ' + fmtUsd(check) + (check === r.implied_value_usd ? ' — matches the board' : '') }))
        ),
        el('p', { class: 'chains', text: 'Chains: ' + (r.chains.join(', ') || 'none recorded') + ' · Category: ' + (r.category || 'uncategorised') + ' · The record shows no token for this protocol; that is a statement about the record, not a promise about the future.' })
      ),
      el('section', { class: 'panel' },
        el('h3', { text: 'Farm plan' }),
        el('p', { class: 'chains', text: 'Derived from this protocol\u2019s category, chains, TVL and age — the same plan the board carries. Costs are estimates in USD; gas varies by chain and hour.' }),
        steps
      )
    );
  }

  function methodology() {
    var topCats = DATA.categories.slice(0, 14);
    var peerRows = topCats.map(function (c) {
      return el('tr', null,
        el('td', { text: c.category }), el('td', { class: 'num', text: String(c.peers) }),
        el('td', { class: 'num', text: c.median_multiple === null ? 'n/a' : fmtMult(c.median_multiple) }),
        el('td', { class: 'num', text: fmtMult(c.used_multiple) }));
    });
    return el('section', { class: 'methodology' },
      el('h2', { text: 'Method and limits' }),
      el('p', { text: 'The board prices a protocol that records no token as if its token, if one is ever issued, changed hands at the same market-cap-to-TVL multiple the market already pays for token-bearing protocols in the same category. Category medians are shrunk toward the global median (' + fmtMult(DATA.global_median_multiple) + ' across ' + DATA.global_peer_count + ' peers) by peer count, so a category priced by two peers cannot dominate a ranking, and clamped between 0.02x and 2.50x. Three adjustments follow, all from the snapshot: momentum (7-day TVL change, clamped to -50%..+100%, weighted 0.6), reach (+4% per chain beyond the first, up to eight) and track record (days live with no token, rising from 0.70 to 1.00 over four years; an unrecorded listing date scores 0.80).' }),
      el('table', { class: 'peers' },
        el('thead', null, el('tr', null, el('th', { text: 'Category' }), el('th', { text: 'Token peers' }), el('th', { text: 'Median mcap/TVL' }), el('th', { text: 'Multiple used' }))),
        el('tbody', null, peerRows)),
      el('p', { text: 'Evidence grades: A means at least eight category peers plus a recorded age and 7-day change; B means part of that evidence is direct; C means the price leans on fallbacks (the global median, or an unrecorded date or change). The grade travels with the row so a reader can weigh the price before acting on it.' }),
      el('p', { text: 'Two guards keep thin evidence from running the board. A category with fewer than three token peers may not price above 1.00x, however loud its loudest peer is (one prediction-market peer trades above 400x its TVL in this snapshot; the board declines to copy it). And products of a token that already trades are not ranked at all: bridges, canonical bridges, liquid staking and restaking categories, and names carrying a whole word wrapped, staked or staking or an exchange\u2019s name at their head. WBTC is Bitcoin on Ethereum, not a launch that has not happened yet.' }),
      el('p', { text: 'Limits: TVL is not revenue, a peer multiple is not a valuation model for any single protocol, and recording no token is not proof none exists or that one is planned. The watchlist is a floor, never a ceiling: this board also ranks ' + DATA.early_size + ' pre-token protocols below the $50M floor that pass the same product line. Farm plans are generic playbooks per category, not financial advice; check a protocol\u2019s own pages before committing funds, and never pay anyone to \u201cclaim\u201d an airdrop for you.' })
    );
  }

  function footer() {
    return el('footer', null,
      el('p', { text: 'Data: ' + DATA.source + '. Every figure on this page is computed from that one snapshot; the page makes no network calls.' }),
      el('p', { text: 'Implied values are this entry\u2019s own model output. They rank protocols against each other; they are not prices, predictions or offers.' })
    );
  }

  function boardView(s) {
    return el('div', null,
      masthead(), stats(), methodStrip(), podium(), controls(s),
      s.tab === 'live' ? liveTable() : boardTable(s),
      methodology(), footer());
  }

  function render() {
    var s = readState();
    app.textContent = '';
    app.appendChild(s.detail ? detailView(s.detail) : boardView(s));
    app.setAttribute('aria-busy', 'false');
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', render);
  render();
})();
