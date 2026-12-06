// NTP-style clock sync against the Supabase server clock (rpc sp_now).
// Every phone and the host sync to the same reference, so a show_start the
// host stamps in shared time means the same instant everywhere. This runs
// over HTTP rather than the realtime channel: on the Free plan every
// broadcast delivery counts toward a 100 events/s project cap, and per-phone
// ping/pong fan-out would get the grid disconnected.

const BURST = 10; // samples at start
const BURST_GAP = 70; // ms between samples in a burst
const RESYNC_EVERY = 12000; // ms
const RESYNC_SAMPLES = 3;
const KEEP = 40; // samples kept
const DRIFT_PENALTY = 0.0001; // ms of score per ms of age (~100 ppm crystal drift)
const BEST = 3; // offsets averaged from the lowest-RTT samples
const SLEW_PER_FRAME = 1.5; // ms the applied offset may move per frame
const JUMP_OVER = 120; // ms difference that is applied instantly

export class ClockSync {
  constructor(supabase, { skewMs = 0 } = {}) {
    this.sb = supabase;
    this.skew = skewMs; // test hook: pretend the local clock is wrong by this much
    this.samples = [];
    this.target = null; // best estimate of server - local
    this.applied = null; // slewed value actually used by now()
    this.lastTick = 0;
    this.timer = null;
    this.ready = null;
  }

  local() {
    return performance.timeOrigin + performance.now() + this.skew;
  }

  // Shared (server) time in ms.
  now() {
    const l = this.local();
    if (this.target == null) return l;
    if (this.applied == null || Math.abs(this.target - this.applied) > JUMP_OVER) this.applied = this.target;
    else if (l - this.lastTick > 4) {
      const d = this.target - this.applied;
      this.applied += Math.max(-SLEW_PER_FRAME, Math.min(SLEW_PER_FRAME, d));
    }
    this.lastTick = l;
    return l + this.applied;
  }

  stats() {
    const best = this._best();
    return {
      offset: this.target == null ? null : Math.round(this.target),
      rtt: best.length ? Math.round(best[0].rtt) : null,
      samples: this.samples.length,
    };
  }

  async _sample() {
    const t0 = this.local();
    const { data, error } = await this.sb.rpc('sp_now');
    const t1 = this.local();
    if (error || typeof data !== 'number') return null;
    const s = { rtt: t1 - t0, offset: data - (t0 + t1) / 2, at: t1 };
    this.samples.push(s);
    if (this.samples.length > KEEP) this.samples.shift();
    return s;
  }

  // Lowest-RTT samples, with older samples penalised for possible drift. A
  // burst that only got congested (slow, asymmetric) samples can't displace
  // a good older estimate.
  _best() {
    const now = this.local();
    const score = (s) => s.rtt + (now - s.at) * DRIFT_PENALTY;
    return this.samples.slice().sort((a, b) => score(a) - score(b)).slice(0, BEST);
  }

  _recompute() {
    const best = this._best();
    if (!best.length) return;
    this.target = best.reduce((a, s) => a + s.offset, 0) / best.length;
  }

  async _burst(n) {
    for (let i = 0; i < n; i++) {
      try { await this._sample(); } catch (e) { /* network blip: keep going */ }
      if (i < n - 1) await new Promise((r) => setTimeout(r, BURST_GAP));
    }
    this._recompute();
  }

  start() {
    if (this.ready) return this.ready;
    this.ready = (async () => {
      await new Promise((r) => setTimeout(r, Math.random() * 600)); // spread a room full of phones
      try { await this.sb.rpc('sp_now'); } catch (e) {} // warm the connection; this sample is discarded
      await this._burst(BURST);
      // two early follow-ups: if the first burst hit join-time congestion
      // (queued, biased samples), cleaner samples replace it within seconds
      const next = (n) => {
        const wait = n < 2 ? 3000 : RESYNC_EVERY + Math.random() * 2000;
        this.timer = setTimeout(() => this._burst(RESYNC_SAMPLES).finally(() => next(n + 1)), wait);
      };
      next(0);
    })();
    return this.ready;
  }

  stop() {
    if (this.timer) clearTimeout(this.timer);
  }
}
