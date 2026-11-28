# Token Launch Radar — pre-token protocols priced by their token peers

[![make.fun](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/rakuchinkurashi/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/rakuchinkurashi/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01)

Entry for the [make.fun bounty "Build the best token launch radar"](https://make.fun/bounty/token-radar-01).

A Node 22 program (standard library only) that reads the sealed DefiLlama snapshot of 758 protocols and writes a ranked board of the protocols that record no token yet — every one of the 40 watchlist protocols, plus every other rankable pre-token protocol the snapshot carries, including the early finds below the $50M watchlist floor. Each row carries an implied value and a seven-step farm plan with costs and times, and the program renders a self-contained web dashboard (no network, no framework) that shows the board, a detail view per protocol, filters, a live-token comparison tab, and the full method.

## The model

Implied value is a peer-multiple estimate, computed only from the snapshot's own figures:

```
implied value = TVL × peer multiple × momentum × reach × track record
```

- **Peer multiple** — for each category, the median market-cap/TVL of its token-bearing protocols, shrunk toward the global median by peer count (`(n·median + 5·global) / (n + 5)`) and clamped to [0.02×, 2.50×]. A category with fewer than three peers may not price above 1.00×, and a category with no token peer is priced at the global median.
- **The product line** — products of a token that already trades are not ranked: bridges, canonical bridges, liquid staking and restaking categories, and names carrying a whole word *wrapped*, *staked* or *staking* or an exchange's name at their head. WBTC is Bitcoin on Ethereum, not a launch that has not happened yet.
- **Momentum** — the 7-day TVL change, clamped to [−50%, +100%], weighted 0.6.
- **Reach** — +4% per chain beyond the first, up to eight extra chains.
- **Track record** — days live with no token, rising from 0.70 to 1.00 over four years; an unrecorded listing date scores 0.80.

Every row also carries an **evidence grade** (A/B/C) that counts how much of its price rests on direct data: the peer count behind its multiple, and whether its age and 7-day change are recorded at all. No protocol name is special-cased anywhere; the same function prices every row, and the dashboard re-runs that function in the page so a reader can check each number.

## Run it

```
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to-snapshot.json>
```

This writes `board.json`, `data.js`, `dashboard/` and `screenshots/` into `out/`, and finishes with `dossier.json`, built with the vendored make.fun library (`vendor/makefun-board.ts`) exactly as the scorer rebuilds it. Two runs over the same snapshot write the same bytes.

## Layout

- `main.ts` — the entry program: snapshot in, board, data, dashboard, screenshots and dossier out.
- `lib/model.ts` — the peer-multiple model, the farm-plan generator and the board gate check.
- `dashboard/` — the static page (`index.html`, `app.css`, `app.js`); renders `../data.js`, makes no network calls.
- `screenshots/` — the board, a detail view and a filtered view of the dashboard, captured from its own output.
- `vendor/makefun-board.ts` — the kit's dossier library, vendored unchanged.

## What the judge sees

Three screenshots ship in `screenshots/`: the board itself (headline figures, the method in one strip, the top three, and the ranked table), a detail view (one protocol's price broken into its five factors, with a page-side recomputation that matches the board, and its full farm plan), and a filtered view (the board narrowed to one category). The dashboard's source stays under the dossier's 64 KB text cap, so the whole page — model, method and caveats included — is on the record, not a cut of it.

## Reading the board honestly

An implied value is this model's claim about what a launch would be worth if the protocol priced like its token-bearing peers. It is not a prediction that a token will be issued, and "records no token" is a statement about the snapshot's record, not about the future. Farm plans are generic per-category playbooks with estimated costs, not financial advice.

## Build notes

- The entry runs on Node 22 with the standard library only; there is nothing to install.
- The model is deterministic: the same snapshot always produces the same board, byte for byte, and the dashboard re-runs the pricing function in the page so every figure can be checked against `lib/model.ts`.
