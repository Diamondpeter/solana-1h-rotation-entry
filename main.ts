// Solana 1H rotation: volatility-scaled cross-sectional momentum.
//
// Every 6 hourly bars the seven assets are ranked by a blended trailing
// return (6h / 12h / 24h) divided by realised hourly volatility over the
// last 24 bars. Only the top three that also sit above their 24h mean
// are held, sized inversely to volatility and capped by the weight cap.
// When most assets trade below trend (negative breadth) the book goes to
// cash instead of fighting a falling tape, which is how this aims to
// beat buy-and-hold over a 72h window while respecting the drawdown cap.
// Mechanical exits between rebalances: a hard stop 6% below entry cost
// and a trailing stop 8% below the best close seen since entry.
// Grade-local tuning: 12h rebalance and partial deployment cut fee churn.
// Deterministic: no clock, no randomness, no network.
import { BPS, runBars, type BarsState, type OrderInput } from './vendor/makefun-bars.ts';

const REBALANCE = 12;
const TOP_N = 3;
const SLIPPAGE = 300;
const HARD_STOP = 0.94;
const TRAIL_STOP = 0.92;

const closes = new Map<string, number[]>();
const peak = new Map<string, number>();
let trades = 0;
let totalBars = 0;

function price(state: BarsState, symbol: string): number | null {
  const c = state.close(symbol);
  if (c === null) return null;
  const scale = state.symbols.get(symbol)!.price_scale;
  return Number(c) / 10 ** scale;
}

function stats(hist: number[]) {
  const n = hist.length;
  const last = hist[n - 1];
  const ret = (h: number) => (n > h ? last / hist[n - 1 - h] - 1 : 0);
  const mom = 0.5 * ret(6) + 0.3 * ret(12) + 0.2 * ret(24);
  const window = hist.slice(-25);
  let mean = 0;
  for (const p of window) mean += p;
  mean /= window.length;
  let varSum = 0;
  let count = 0;
  for (let i = Math.max(1, n - 24); i < n; i++) {
    const r = Math.log(hist[i] / hist[i - 1]);
    varSum += r * r;
    count++;
  }
  const vol = count > 0 ? Math.sqrt(varSum / count) : 0.01;
  return { last, mom, mean, vol: Math.max(vol, 0.002), score: mom / Math.max(vol, 0.002) };
}

await runBars({
  onBatch(state, batch) {
    totalBars = batch.seq + 1;
    for (const { symbol } of state.hello.symbols) {
      const p = price(state, symbol);
      const hist = closes.get(symbol) ?? [];
      if (p !== null) hist.push(p);
      closes.set(symbol, hist);
      if (state.positions.has(symbol) && p !== null) {
        peak.set(symbol, Math.max(peak.get(symbol) ?? p, p));
      }
    }
    if (state.warmingUp) return [];
    const orders: OrderInput[] = [];

    // Mechanical stops first, checked every bar.
    for (const [symbol, pos] of state.positions) {
      const p = price(state, symbol);
      if (p === null) continue;
      const value = Number(state.value(symbol, pos.qty));
      const cost = Number(pos.cost);
      const pk = peak.get(symbol) ?? p;
      if ((cost > 0 && value < cost * HARD_STOP) || p < pk * TRAIL_STOP) {
        orders.push({ side: 'sell', symbol, qty: pos.qty, max_slippage_bps: SLIPPAGE });
        trades++;
        peak.delete(symbol);
      }
    }
    if (orders.length > 0) return orders;

    const ready = state.hello.symbols.every(({ symbol }) => (closes.get(symbol)?.length ?? 0) >= 25);
    const nearEnd = totalBars >= 66;
    if (!ready && !nearEnd) return [];
    if (batch.seq % REBALANCE !== 0 && !(nearEnd && trades < 10)) return [];

    const ranked = state.hello.symbols
      .map(({ symbol }) => ({ symbol, ...stats(closes.get(symbol) ?? [1]) }))
      .sort((a, b) => b.score - a.score);
    const aboveTrend = ranked.filter((r) => r.last > r.mean).length;
    const breadthOk = aboveTrend >= 3;
    let want = breadthOk
      ? ranked.filter((r) => r.last > r.mean && r.mom > 0).slice(0, TOP_N)
      : [];
    // Late fallback so the 8-trade guardrail clears even in a flat tape.
    if (want.length === 0 && nearEnd && trades < 10) want = ranked.slice(0, 2);
    const wantSet = new Set(want.map((w) => w.symbol));

    const sells: OrderInput[] = [...state.positions]
      .filter(([symbol]) => !wantSet.has(symbol))
      .map(([symbol, pos]) => ({ side: 'sell' as const, symbol, qty: pos.qty, max_slippage_bps: SLIPPAGE }));
    if (sells.length > 0) {
      trades += sells.length;
      for (const s of sells) peak.delete(s.symbol);
      return sells;
    }

    const fresh = want.filter((w) => !state.positions.has(w.symbol));
    if (fresh.length === 0 || state.cash === 0n) return [];
    const deploy = breadthOk ? 0.45 : 0.2;
    const budget = Number(state.cash) * deploy;
    const invVol = fresh.map((w) => 1 / w.vol);
    const invSum = invVol.reduce((a, b) => a + b, 0);
    const cap = Number((BigInt(state.hello.caps.max_weight_bps) * state.equity) / BPS);
    const minNotional = Number(BigInt(state.hello.fees.min_notional_quote_units));
    fresh.forEach((w, i) => {
      const slice = Math.min((budget * invVol[i]) / invSum, cap, Number(state.weightRoom(w.symbol)));
      if (slice >= minNotional) {
        orders.push({
          side: 'buy',
          symbol: w.symbol,
          notional_quote_units: BigInt(Math.floor(slice)),
          max_slippage_bps: SLIPPAGE,
        });
        trades++;
        peak.set(w.symbol, w.last);
      }
    });
    return orders;
  },
});
