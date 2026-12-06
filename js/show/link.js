// Show session data layer, mirroring the existing rooms/devices pattern:
// - rooms.show_state (small, live toggles) and rooms.timeline (show JSON)
// - show_joins: one row per device per role ('grid' | 'crowd') per room,
//   also carrying slot and sync health. This is where the finale metric lives.
// Realtime broadcast (channel show:CODE) is only a fast path for state
// changes; every client also polls show_state, and crowd phones only poll,
// to stay inside the Free plan's realtime event and connection caps.
import { supabase, getDeviceId, generateRoomCode } from '../supabase.js';
import { DEFAULT_GRID } from './layout.js';

export const DEFAULT_STATE = {
  rev: 0,
  grid: { ...DEFAULT_GRID },
  startAt: null, // shared-clock ms when show time 0 happens (null = stopped)
  flipV: false,
  mirrorH: false,
  style: 'suit', // 'suit' (the film's invisible man) | 'neon' stick figure | 'invisible' (hat, gloves, shoes)
  look: 3, // rooms saved before the suit look switch to it once
  intensity: 0.8,
  nudge: 0, // ms; positive delays the visuals (speaker latency)
  flashOnCut: false,
  test: null, // null | {kind:'readability', scale} | {kind:'sync'}
  identify: false,
  finaleAt: null, // shared-clock ms
  celebrateAt: null, // shared-clock ms: fireworks + finale text
  finaleBpm: 100,
  finaleText: '', // lines split by '/'; empty = HAPPY / NEW YEAR / <year>
  timelineRev: 0,
};

const BROADCAST_EVERY = 1200; // ms; each broadcast costs 1 + (subscribers) events

export class ShowLink {
  constructor({ deviceId } = {}) {
    this.sb = supabase;
    this.deviceId = deviceId || getDeviceId();
    this.room = null;
    this.channel = null;
    this.state = { ...DEFAULT_STATE };
    this.onState = null;
    this.onTimeline = null;
    this._pollTimer = null;
    this._bcTimer = null;
    this._bcLast = 0;
    this._saveTimer = null;
    this._role = null;
  }

  // With `fixed`, claim that exact code (a permanent stage code like VIBE).
  async createRoom(fixed) {
    if (fixed && !/^[A-Z0-9]{4}$/.test(fixed)) throw new Error('A room code is 4 letters or digits.');
    for (let i = 0; i < (fixed ? 1 : 12); i++) {
      const code = fixed || generateRoomCode();
      const { data, error } = await this.sb
        .from('rooms')
        .insert({ code, host_device_id: this.deviceId, show_state: DEFAULT_STATE })
        .select('id, code, show_state')
        .single();
      if (!error) { this._setRoom(data); return data.code; }
      if (error.code !== '23505') throw error;
      if (fixed) throw new Error('Room ' + fixed + ' already exists.');
    }
    throw new Error('Could not allocate a room code, please try again');
  }

  async openRoom(code) {
    const { data, error } = await this.sb
      .from('rooms')
      .select('id, code, show_state')
      .eq('code', code.toUpperCase())
      .eq('is_active', true)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new Error('Room not found');
    this._setRoom(data);
    return data;
  }

  _setRoom(row) {
    this.room = { id: row.id, code: row.code };
    this.state = { ...DEFAULT_STATE, ...(row.show_state || {}) };
  }

  _apply(s) {
    if (!s || (s.rev ?? 0) <= this.state.rev) return false;
    const prevTl = this.state.timelineRev;
    this.state = { ...DEFAULT_STATE, ...s };
    if (!s.look || s.look < DEFAULT_STATE.look) Object.assign(this.state, { style: 'suit', look: DEFAULT_STATE.look });
    this.onState?.(this.state);
    if (this.state.timelineRev !== prevTl) this.onTimeline?.();
    return true;
  }

  async fetchState() {
    const { data } = await this.sb.from('rooms').select('show_state').eq('id', this.room.id).maybeSingle();
    if (data?.show_state) this._apply(data.show_state);
    return this.state;
  }

  async fetchTimeline() {
    const { data, error } = await this.sb.from('rooms').select('timeline').eq('id', this.room.id).maybeSingle();
    if (error) throw error;
    return data?.timeline || null;
  }

  subscribe() {
    this.channel = this.sb.channel(`show:${this.room.code}`, { config: { broadcast: { self: false } } });
    this.channel.on('broadcast', { event: 'state' }, ({ payload }) => this._apply(payload));
    return new Promise((resolve) => this.channel.subscribe((status) => { if (status === 'SUBSCRIBED') resolve(); }));
  }

  startPolling(ms) {
    clearInterval(this._pollTimer);
    this._pollTimer = setInterval(() => this.fetchState().catch(() => {}), ms);
  }

  // ── host side ─────────────────────────────────────────────────────────
  // Merge a patch into the live state, persist it, and broadcast (coalesced).
  setState(patch) {
    this.state = { ...this.state, ...patch, rev: this.state.rev + 1 };
    this.onState?.(this.state);
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => this._persist(), 150);
    this._scheduleBroadcast();
    return this.state;
  }

  async _persist() {
    const { error } = await this.sb.from('rooms').update({ show_state: this.state }).eq('id', this.room.id);
    if (error) console.error('state save failed', error);
  }

  _scheduleBroadcast() {
    if (!this.channel || this._bcTimer) return;
    const wait = Math.max(0, BROADCAST_EVERY - (Date.now() - this._bcLast));
    this._bcTimer = setTimeout(() => {
      this._bcTimer = null;
      this._bcLast = Date.now();
      this.channel.send({ type: 'broadcast', event: 'state', payload: this.state });
    }, wait);
  }

  async saveTimeline(tl) {
    const { error } = await this.sb.from('rooms').update({ timeline: tl }).eq('id', this.room.id);
    if (error) throw error;
    this.setState({ timelineRev: this.state.timelineRev + 1, grid: tl.grid || this.state.grid });
  }

  async listJoins() {
    const { data, error } = await this.sb
      .from('show_joins')
      .select('*')
      .eq('room_id', this.room.id)
      .order('role')
      .order('slot', { ascending: true, nullsFirst: false });
    if (error) throw error;
    return data || [];
  }

  async metrics() {
    const { data } = await this.sb.from('show_metrics').select('*').eq('room_id', this.room.id).maybeSingle();
    return data;
  }

  // ── phone side ────────────────────────────────────────────────────────
  async join(role, slot = null) {
    this._role = role;
    const row = {
      room_id: this.room.id,
      device_id: this.deviceId,
      role,
      slot,
      user_agent: navigator.userAgent.slice(0, 300),
      last_seen: new Date().toISOString(),
    };
    const { error } = await this.sb.from('show_joins').upsert(row, { onConflict: 'room_id,device_id,role' });
    if (error) throw error;
  }

  async takenSlots() {
    const since = new Date(Date.now() - 60000).toISOString();
    const { data } = await this.sb
      .from('show_joins')
      .select('slot, device_id')
      .eq('room_id', this.room.id)
      .eq('role', 'grid')
      .gte('last_seen', since);
    return (data || []).filter((r) => r.slot != null && r.device_id !== this.deviceId).map((r) => r.slot);
  }

  async reportHealth(h) {
    if (!this._role) return;
    await this.sb
      .from('show_joins')
      .update({
        clock_offset_ms: h.offset, rtt_ms: h.rtt, battery: h.battery, wake_lock: h.wake,
        last_seen: new Date().toISOString(),
      })
      .eq('room_id', this.room.id)
      .eq('device_id', this.deviceId)
      .eq('role', this._role);
  }
}

export async function batteryLevel() {
  try {
    const b = await navigator.getBattery?.();
    return b ? Math.round(b.level * 100) : null;
  } catch (e) {
    return null;
  }
}
