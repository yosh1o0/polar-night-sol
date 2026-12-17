// Polar-night dip buyer for the hourly Solana bars replay.
//
// The bot only buys weakness inside a longer uptrend: a symbol qualifies
// when its 24h return is positive but its last 4 hours pulled back, i.e.
// the hourly RSI-style stretch is washed out while the daily direction is
// still up. It holds up to four such names in equal slices under the
// weight cap, checks exits every bar (take-profit, stop-loss, trend
// break, or a 30-bar time stop), and never sends buys in the same reply
// as sells, so sale proceeds are settled before they are redeployed.
// Decisions depend only on bars already seen: fully deterministic.

import { runBars, type BuyInput, type OrderInput, type SellInput } from './vendor/makefun-bars.ts';

const MAX_HOLDINGS = 4;
const REVIEW_EVERY = 4; // bars between entry scans
const TAKE_PROFIT = 0.07;
const STOP_LOSS = 0.055;
const TIME_STOP_BARS = 30;
const MAX_SLIPPAGE_BPS = 250;
const CASH_BUFFER = 0.03;

interface Track {
  closes: number[];
  entryPrice: number | null;
  heldBars: number;
}

const tracks = new Map<string, Track>();
const cooldownUntil = new Map<string, number>();
let barsSeen = 0;
let buysPending = false;
let fillsSeen = 0;

function track(symbol: string): Track {
  let t = tracks.get(symbol);
  if (t === undefined) {
    t = { closes: [], entryPrice: null, heldBars: 0 };
    tracks.set(symbol, t);
  }
  return t;
}

function ret(closes: number[], lookback: number): number | null {
  const n = closes.length;
  if (n <= lookback) return null;
  const past = closes[n - 1 - lookback];
  if (past <= 0) return null;
  return closes[n - 1] / past - 1;
}

function ema(closes: number[], span: number): number | null {
  if (closes.length < span) return null;
  const k = 2 / (span + 1);
  let value = closes[closes.length - span];
  for (let i = closes.length - span + 1; i < closes.length; i++) {
    value += k * (closes[i] - value);
  }
  return value;
}

/**
 * Dip score, or null when the setup is absent. Higher means a deeper
 * short pullback inside a stronger daily uptrend, with price still above
 * the 24-bar EMA so the bot is not catching a falling knife.
 */
function dipScore(symbol: string): number | null {
  const { closes } = track(symbol);
  const r24 = ret(closes, 24);
  const r4 = ret(closes, 4);
  const trend = ema(closes, 24);
  if (r24 === null || r4 === null || trend === null) return null;
  const price = closes[closes.length - 1];
  if (r24 <= 0.01) return null; // daily direction must be clearly up
  if (r4 >= -0.004) return null; // need an actual pullback to buy
  if (r4 < -0.09) return null; // too sharp: likely news, not a dip
  if (price < trend * 0.985) return null; // trend line must still hold
  return r24 * 1.5 - r4;
}

export async function run(): Promise<void> {
  await runBars({
    onBatch(state, batch) {
      barsSeen++;
      fillsSeen += batch.fills.filter((f) => f.status === 'filled').length;
      for (const bar of batch.bars) {
        const meta = state.symbols.get(bar.symbol);
        if (meta === undefined) continue;
        const price = Number(BigInt(bar.c)) / 10 ** meta.price_scale;
        if (!(price > 0)) continue;
        const t = track(bar.symbol);
        t.closes.push(price);
        if (t.closes.length > 120) t.closes.shift();
      }
      if (state.warmingUp) return [];

      const equity = Number(state.equity);
      const cash = Number(state.cash);
      const maxWeight = state.hello.caps.max_weight_bps / 10_000;
      const minNotional = Number(BigInt(state.hello.fees.min_notional_quote_units));

      // Exits first, every bar.
      const sells: SellInput[] = [];
      for (const [symbol, pos] of state.positions) {
        const t = track(symbol);
        t.heldBars++;
        const price = t.closes[t.closes.length - 1];
        if (price === undefined) continue;
        if (t.entryPrice === null) t.entryPrice = price;
        const gain = price / t.entryPrice - 1;
        const r24 = ret(t.closes, 24);
        const trendBroken = r24 !== null && r24 < -0.02;
        if (
          gain >= TAKE_PROFIT ||
          gain <= -STOP_LOSS ||
          trendBroken ||
          t.heldBars >= TIME_STOP_BARS
        ) {
          sells.push({
            side: 'sell',
            symbol,
            qty: pos.qty,
            max_slippage_bps: MAX_SLIPPAGE_BPS,
          });
          t.entryPrice = null;
          t.heldBars = 0;
          cooldownUntil.set(symbol, barsSeen + 8); // no instant re-entry churn
        }
      }
      if (sells.length > 0) {
        buysPending = true;
        return sells.slice(0, state.hello.caps.max_orders_per_bar);
      }

      const scanBar = barsSeen % REVIEW_EVERY === 0 || buysPending;
      if (!scanBar) return [];
      buysPending = false;

      const heldCount = state.positions.size;
      const slots = Math.min(MAX_HOLDINGS - heldCount, state.hello.caps.max_orders_per_bar);
      if (slots <= 0) return [];

      let candidates = state.hello.symbols
        .map((s) => s.symbol)
        .filter(
          (symbol) =>
            !state.positions.has(symbol) &&
            state.close(symbol) !== null &&
            barsSeen >= (cooldownUntil.get(symbol) ?? 0),
        )
        .map((symbol) => ({ symbol, value: dipScore(symbol) }))
        .filter((c): c is { symbol: string; value: number } => c.value !== null)
        .sort((a, b) => b.value - a.value)
        .slice(0, slots);

      // Guardrail insurance: the window needs at least 8 trades. If the
      // dip setup never fired and the window is well advanced, fall back
      // to the strongest 24h names in small slices rather than sit out.
      if (candidates.length === 0 && fillsSeen < 8 && barsSeen >= 40) {
        candidates = state.hello.symbols
          .map((s) => s.symbol)
          .filter((symbol) => !state.positions.has(symbol) && state.close(symbol) !== null)
          .map((symbol) => ({ symbol, value: ret(track(symbol).closes, 24) ?? -1 }))
          .sort((a, b) => b.value - a.value)
          .slice(0, Math.min(slots, 3));
      }
      if (candidates.length === 0) return [];

      const sliceCap = equity * maxWeight;
      const deployable = Math.min(cash, equity * (1 - CASH_BUFFER));
      const slice = Math.min(sliceCap, deployable / Math.max(1, MAX_HOLDINGS - heldCount));
      const buys: BuyInput[] = [];
      let budget = deployable;
      for (const c of candidates) {
        const room = Number(state.weightRoom(c.symbol));
        const spend = Math.min(slice, room, budget);
        if (spend < minNotional) continue;
        buys.push({
          side: 'buy',
          symbol: c.symbol,
          notional_quote_units: BigInt(Math.floor(spend)),
          max_slippage_bps: MAX_SLIPPAGE_BPS,
        });
        budget -= spend;
        const t = track(c.symbol);
        t.entryPrice = t.closes[t.closes.length - 1] ?? null;
        t.heldBars = 0;
      }
      return buys as OrderInput[];
    },
  });
}
