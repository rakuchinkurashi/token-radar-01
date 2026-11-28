// Token Launch Radar — valuation model.
// Everything in this file is a pure function of the snapshot: the peer table,
// the three adjustments (momentum, reach, track record), the farm-plan
// generator and the board gate check. No I/O happens here; main.ts owns the
// filesystem, which keeps the model re-runnable from the dashboard verbatim.
//
// Token Launch Radar: the valuation model.
//
// One sealed DefiLlama snapshot in, one ranked board of pre-token protocols out. The board covers
// every slug on the snapshot's watchlist (the floor, never a ceiling) and adds every other protocol
// that records no token and is rankable, so the radar also catches the early names below the floor.
//
// The implied value is a peer-multiple estimate, not a guess at a date or a promise of a launch:
//
//   1. Peer multiple. Protocols whose token already trades give the market's own answer to "what is
//      a dollar of TVL worth as market cap?" For each category, take the median mcap/TVL of its
//      token-bearing protocols and shrink it toward the global median by the peer count, so a
//      category priced by two thin peers cannot swing a ranking on its own:
//          multiple(cat) = (n * median(cat) + 5 * median(all)) / (n + 5), clamped to [0.02, 2.50].
//      A category with fewer than three peers may not price above 1.00x however loud its loudest
//      peer is, and a category with no token peer at all is priced at the global median.
//
// The board also draws the watchlist's own line against products of a token that already trades:
// bridges, canonical bridges, liquid staking and restaking categories, and any name carrying a
// whole word wrapped, staked or staking or an exchange's name at its head, are not ranked. WBTC
// is Bitcoin on Ethereum and a staked-ETH product is ETH in a wrapper: neither is a launch that
// has not happened yet, whatever the record's token fields say.
//   2. Momentum. TVL change over 7 days, clamped to [-50, +100] percent, moves the estimate by
//      0.6 of the change: a protocol adding TVL is worth more than one bleeding it.
//   3. Reach. Each chain beyond the first adds 4 percent, up to 8 extra chains: a protocol live on
//      nine chains has nine communities a launch can land in, not one.
//   4. Track record. Days live with no token, up to four years, raise the estimate from 0.70 to
//      1.00 of the base: a protocol that has run for years at scale without a token has more to
//      launch into than a three-week-old pool. An unknown listing date scores a flat 0.80.
//
//   implied = round(TVL x multiple x momentum x reach x track record), at least $1.
//
// Every figure comes from the snapshot itself; no protocol name is special-cased anywhere. Each row
// also carries an evidence grade (A/B/C) that counts how much of the model rests on direct data:
// the peer count behind its multiple, and whether its age and 7-day change are recorded at all.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, stated on the dashboard so a reader can re-run the arithmetic. */
export interface ModelConstants {
  shrink_peers: number;
  multiple_min: number;
  multiple_max: number;
  thin_peer_threshold: number;
  thin_peer_cap: number;
  growth_weight: number;
  growth_floor_pct: number;
  growth_cap_pct: number;
  reach_per_chain: number;
  reach_max_extra_chains: number;
  track_floor: number;
  track_range: number;
  track_days: number;
  unknown_age_track: number;
}

export const MODEL: ModelConstants = {
  shrink_peers: 5,
  multiple_min: 0.02,
  multiple_max: 2.5,
  thin_peer_threshold: 3,
  thin_peer_cap: 1.0,
  growth_weight: 0.6,
  growth_floor_pct: -50,
  growth_cap_pct: 100,
  reach_per_chain: 0.04,
  reach_max_extra_chains: 8,
  track_floor: 0.7,
  track_range: 0.3,
  track_days: 1460,
  unknown_age_track: 0.8,
};

/** The model's version label: the dashboard names it and the board's rows carry it. */
export const MODEL_VERSION = 'peer-multiple-1';

/** How many live-token protocols the comparison view carries, by market cap. */
export const LIVE_ROWS = 24;

/** One category's peer evidence: how many token peers priced it, and the multiple the model used. */
export interface CategoryMultiple {
  category: string;
  peers: number;
  median_multiple: number | null;
  used_multiple: number;
}

/** The peer table the model derived from the snapshot, plus the global median it shrinks toward. */
export interface PeerTable {
  global_median: number;
  global_peers: number;
  by_category: Map<string, CategoryMultiple>;
}

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  on_watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  evidence_grade: 'A' | 'B' | 'C';
  model: {
    peer_multiple: number;
    peer_count: number;
    momentum_multiplier: number;
    reach_multiplier: number;
    track_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's view of one board row: the figures, the model breakdown and the farm plan. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  on_watchlist: boolean;
  implied_value_usd: number;
  evidence_grade: 'A' | 'B' | 'C';
  peer_multiple: number;
  peer_count: number;
  momentum_multiplier: number;
  reach_multiplier: number;
  track_multiplier: number;
  why: string;
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  multiple: number | null;
}

/** Everything the dashboard needs: the board, the live set, the peer table and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  global_median_multiple: number;
  global_peer_count: number;
  categories: CategoryMultiple[];
  protocol_count: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  total_implied_usd: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The median of a non-empty list of numbers. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/**
 * The peer table: for every category, the median mcap/TVL of its token-bearing protocols, shrunk
 * toward the global median by the peer count and clamped to the model's sane band. Token-bearing
 * means the record carries a market cap; a protocol with a token but no recorded cap prices nothing.
 */
export function peerTable(snapshot: Snapshot, model: ModelConstants = MODEL): PeerTable {
  const ratiosByCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    all.push(ratio);
    const key = p.category ?? '(uncategorised)';
    const list = ratiosByCategory.get(key);
    if (list === undefined) ratiosByCategory.set(key, [ratio]);
    else list.push(ratio);
  }
  const globalMedian = all.length > 0 ? median(all) : 0;
  const byCategory = new Map<string, CategoryMultiple>();
  for (const [category, ratios] of ratiosByCategory) {
    const med = median(ratios);
    const ceiling = ratios.length < model.thin_peer_threshold ? Math.min(model.multiple_max, model.thin_peer_cap) : model.multiple_max;
    const used = clamp((ratios.length * med + model.shrink_peers * globalMedian) / (ratios.length + model.shrink_peers), model.multiple_min, ceiling);
    byCategory.set(category, { category, peers: ratios.length, median_multiple: round4(med), used_multiple: round4(used) });
  }
  return { global_median: round4(globalMedian), global_peers: all.length, by_category: byCategory };
}

/** The multiple one protocol is priced at, and how many peers stand behind that price. */
function multipleFor(p: SnapshotProtocol, peers: PeerTable, model: ModelConstants): { multiple: number; peerCount: number } {
  const entry = peers.by_category.get(p.category ?? '(uncategorised)');
  if (entry === undefined) return { multiple: clamp(peers.global_median, model.multiple_min, model.multiple_max), peerCount: 0 };
  return { multiple: entry.used_multiple, peerCount: entry.peers };
}

/** The three adjustments and the implied value one protocol gets under `model`. */
export function impliedValue(
  p: SnapshotProtocol,
  asOf: string,
  peers: PeerTable,
  model: ModelConstants = MODEL,
): { implied: number; multiple: number; peerCount: number; momentum: number; reach: number; track: number; age: number | null } {
  const age = ageDays(asOf, p.listed_at);
  const { multiple, peerCount } = multipleFor(p, peers, model);
  const growthPct = clamp(p.change_7d ?? 0, model.growth_floor_pct, model.growth_cap_pct);
  const momentum = 1 + (growthPct / 100) * model.growth_weight;
  const reach = 1 + model.reach_per_chain * Math.min(Math.max(p.chains.length - 1, 0), model.reach_max_extra_chains);
  const track = age === null ? model.unknown_age_track : model.track_floor + (Math.min(age, model.track_days) / model.track_days) * model.track_range;
  const implied = Math.max(1, Math.round(p.tvl_usd * multiple * momentum * reach * track));
  return { implied, multiple, peerCount, momentum, reach, track, age };
}

/** How much of the model's evidence for one row is direct data rather than a fallback. */
function evidenceGrade(peerCount: number, age: number | null, change: number | null): 'A' | 'B' | 'C' {
  let points = 0;
  if (peerCount >= 8) points += 2;
  else if (peerCount >= 3) points += 1;
  if (age !== null) points += 1;
  if (change !== null) points += 1;
  if (points >= 4) return 'A';
  if (points >= 2) return 'B';
  return 'C';
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Categories that are conduits or wrappers for an asset that already trades, never a launch. */
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** A whole word wrapped, staked or staking anywhere in the name marks a product, not a protocol. */
const PRODUCT_WORD = /\b(wrapped|staked|staking)\b/i;

/** An exchange's name at the head of the name marks that exchange's own product. */
const EXCHANGE_HEAD = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

/** Whether a protocol is one the board may rank: pre-token, and not a product of a trading token. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p)
    && !(p.category !== null && PRODUCT_CATEGORIES.has(p.category))
    && !VERSIONED.test(p.name)
    && !PRODUCT_WORD.test(p.name)
    && !EXCHANGE_HEAD.test(p.name);
}

/**
 * The protocols the board ranks, strongest first, with ranks 1..n.
 * Ranking rule: implied value descending, with the slug as a deterministic
 * tie-break, so two runs over the same snapshot order the board identically.
 */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const peers = peerTable(snapshot, model);
  const onWatchlist = new Set(snapshot.watchlist);
  const chosen = snapshot.protocols.filter((p) => onWatchlist.has(p.slug) || isRankable(p));
  const scored = chosen.map((p) => ({ p, v: impliedValue(p, snapshot.as_of, peers, model) }));
  scored.sort((a, b) => b.v.implied - a.v.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token' as const,
    on_watchlist: onWatchlist.has(s.p.slug),
    age_days: s.v.age,
    implied_value_usd: s.v.implied,
    evidence_grade: evidenceGrade(s.v.peerCount, s.v.age, s.p.change_7d),
    model: {
      peer_multiple: s.v.multiple,
      peer_count: s.v.peerCount,
      momentum_multiplier: round4(s.v.momentum),
      reach_multiplier: round4(s.v.reach),
      track_multiplier: round4(s.v.track),
      age_days: s.v.age,
    },
    farm_steps: farmSteps(s.p, s.v.age).map(stepText),
  }));
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's core action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} of USDC into one of ${name}'s curated vaults on ${chain}, choosing the vault whose strategy you can explain in one sentence.`;
  if (c.includes('lend') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} as lending collateral and leave the supply in place.`;
  if (c.includes('cdp')) return `Deposit $${capital} of collateral in ${name} on ${chain} and mint a small amount of its stablecoin against it, keeping the health factor above 2.`;
  if (c.includes('dex') || c.includes('derivative') || c.includes('perpetual')) return `Provide $${capital} of liquidity to ${name}'s main market on ${chain} and make two small swaps so the wallet shows both sides of the product.`;
  if (c.includes('yield')) return `Deposit $${capital} into ${name}'s main yield vault on ${chain} and keep the vault shares in the same wallet.`;
  if (c.includes('rwa')) return `Complete the platform's onboarding, then mint $${capital} of ${name}'s yield asset on ${chain} and hold it past one full payout cycle.`;
  if (c.includes('basis')) return `Open the protocol's basis position with $${capital} of USDC on ${chain} through ${name}'s own interface and leave it open.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name}, then use the bridged funds in one app on the far side.`;
  if (c.includes('staking') || c.includes('restak') || c.includes('pool')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the staking receipt in the wallet.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} for a position you actually hold, and keep the policy to expiry.`;
  if (c.includes('payment')) return `Route one real payment of about $${capital} through ${name} and keep the receiving wallet active afterwards.`;
  if (c.includes('chain')) return `Hold $${capital} of assets on ${name}, make one transfer and one app transaction a week, and keep the address active.`;
  if (c.includes('stablecoin') || c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold it in the farming wallet.`;
  if (c.includes('governance') || c.includes('incentive')) return `Deposit $${capital} into ${name}'s incentivised market on ${chain} and vote in one governance proposal when it opens.`;
  if (c.includes('privacy')) return `Deposit $${capital} through ${name}'s compliant pool on ${chain} and keep the deposit note the app issues.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** The category's weekly qualifying action: what to repeat so the activity reads as real use. */
function weeklyFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('curator') || c.includes('allocator')) return `Check the vault's allocation page once a week and move nothing unless the curator changes strategy; a steady balance is the signal.`;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Repay and re-borrow a small amount once a week on ${name} so the wallet shows both supplying and borrowing history.`;
  if (c.includes('dex') || c.includes('derivative') || c.includes('perpetual')) return `Make one small swap or trade a week on ${name}, sized under $25, so the wallet reads as a user and not a one-off.`;
  if (c.includes('rwa')) return `Check ${name}'s payout and reporting page once a week and keep every statement it issues for the position.`;
  if (c.includes('bridge')) return `Bridge a small amount back or onward once a week through ${name} rather than leaving a single one-way trip.`;
  return `Make one qualifying action each week on ${name}, such as a deposit, a withdrawal and re-deposit, a swap or a vote.`;
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time. The plan is derived
 * from the protocol's own record (category, chains, TVL, age), never from a hand-written list.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = capital >= 150 ? 8 : 4;
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm with, and keep its seed phrase offline on paper.`,
      cost: 'under $3 of gas for the first funding transaction',
      time: '5 minutes',
    },
    {
      text: actionFor(p, capital, chain),
      cost: `$${capital} of capital and about $${gas} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: weeklyFor(p),
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity appears in more than one weekly snapshot of the protocol.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Open the protocol's own points, rewards or governance page from inside its app and note what it counts: volume, balance-days or votes.`,
      cost: 'no fee to check, and never pay anyone to claim for you',
      time: '10 minutes',
    },
    {
      text: p.chains.length > 1
        ? `Repeat the core action on a second chain ${p.name} runs on, such as ${p.chains[1]}, with half the capital, so the wallet is visible in more than one of its markets.`
        : `Raise the position once, by about a quarter, after the first month rather than opening a second wallet.`,
      cost: `about $${Math.round(capital / 2)} more capital and $${gas} of gas`,
      time: '15 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction hash in a farm log so the position can be repeated, proven or unwound later.`,
      cost: 'nothing but the log itself',
      time: '5 minutes',
    },
  ];
}

/** A one-sentence account of why a row ranks where it does, from its own figures. */
export function whyLine(row: BoardRow): string {
  const tvl = `$${Math.round(row.tvl_usd / 1_000_000)}M`;
  const peers = row.model.peer_count > 0
    ? `the ${row.category ?? 'uncategorised'} peer multiple of ${row.model.peer_multiple.toFixed(2)}x from ${row.model.peer_count} token-bearing peers`
    : `the global peer multiple of ${row.model.peer_multiple.toFixed(2)}x, because its category has no token-bearing peer in the snapshot`;
  const age = row.age_days === null ? 'an unrecorded listing date' : `${row.age_days} days live with no token`;
  const growth = row.change_7d === null ? 'no recorded 7-day change' : `a ${row.change_7d >= 0 ? '+' : ''}${row.change_7d.toFixed(1)}% seven-day TVL move`;
  return `${row.name} ranks #${row.rank} on ${tvl} of TVL priced at ${peers}, with ${growth} and ${age}.`;
}

/** The live-token protocols, by market cap, for the dashboard's comparison view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      multiple: p.mcap_usd !== null && p.tvl_usd > 0 ? round4(p.mcap_usd / p.tvl_usd) : null,
    }));
}

/** A board row's dashboard form: the figures, the model breakdown, the why-line and the farm plan. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    listed_at: row.listed_at,
    age_days: row.age_days,
    on_watchlist: row.on_watchlist,
    implied_value_usd: row.implied_value_usd,
    evidence_grade: row.evidence_grade,
    peer_multiple: row.model.peer_multiple,
    peer_count: row.model.peer_count,
    momentum_multiplier: row.model.momentum_multiplier,
    reach_multiplier: row.model.reach_multiplier,
    track_multiplier: row.model.track_multiplier,
    why: whyLine(row),
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const peers = peerTable(snapshot, model);
  const early = board.filter((r) => !r.on_watchlist).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    global_median_multiple: peers.global_median,
    global_peer_count: peers.global_peers,
    categories: [...peers.by_category.values()].sort((a, b) => b.peers - a.peers || (a.category < b.category ? -1 : 1)),
    protocol_count: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    total_implied_usd: board.reduce((sum, r) => sum + r.implied_value_usd, 0),
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100) return `the board holds ${board.length} rows: the gate wants at least 100`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
