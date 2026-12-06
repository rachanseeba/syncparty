// Turns live show state + shared clock into renderFrame() inputs. Used by grid
// phones, the host preview and the simulator, so they all compute the same frame.
import { segmentAt, scaleAt, revealAt } from './timeline.js';

export function frameInputs(state, sharedNow) {
  const now = sharedNow - (state.nudge || 0);
  const test = state.test ? (state.test.kind === 'sync' ? { kind: 'sync', now } : state.test) : null;
  let finale = null;
  if (state.finaleAt != null && now >= state.finaleAt) {
    finale = {
      beatT: now - state.finaleAt,
      beat: 60000 / (state.finaleBpm || 100),
      celebrateT: state.celebrateAt != null && now >= state.celebrateAt ? now - state.celebrateAt : null,
    };
  }
  const t = state.startAt != null ? now - state.startAt : -Infinity;
  return {
    t, finale, test,
    opts: { style: state.style, intensity: state.intensity, flashOnCut: state.flashOnCut, finaleText: state.finaleText },
  };
}

// Identifies what a frame shows at the level of hard cuts (segment, scale
// layout, reveal stage), so the simulator can check that cuts land together.
export function frameKey(c, inp) {
  if (inp.test) return 'test:' + inp.test.kind;
  if (inp.finale) return inp.finale.celebrateT != null ? 'finale:celebrate' : 'finale';
  if (!c || !(inp.t >= 0)) return 'idle';
  const seg = segmentAt(c, inp.t);
  if (!seg) return 'none';
  if (seg.type === 'figure') {
    const { scale } = scaleAt(seg, inp.t);
    return `${seg.id}|${scale.mode}|${scale.preset || ''}|${scale.variation || ''}`;
  }
  if (seg.type === 'transition') {
    const rv = revealAt(seg, inp.t, c.beat);
    return `${seg.id}|${rv.shoes > 0 ? 'shoes' : rv.gloves > 0 ? 'gloves' : rv.hat > 0 ? 'hat' : 'black'}`;
  }
  return seg.id || seg.type;
}
