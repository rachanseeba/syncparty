// Screen Wake Lock with re-acquire on visibilitychange (the lock is released
// whenever the page is hidden). status: 'on' | 'off' | 'unsupported' | 'denied'
export class WakeLock {
  constructor(onChange) {
    this.sentinel = null;
    this.wanted = false;
    this.status = 'wakeLock' in navigator ? 'off' : 'unsupported';
    this.onChange = onChange;
    document.addEventListener('visibilitychange', () => {
      if (this.wanted && document.visibilityState === 'visible') this.acquire();
    });
  }

  _set(s) {
    this.status = s;
    this.onChange?.(s);
  }

  // Call from a user gesture the first time (some browsers require it).
  async acquire() {
    this.wanted = true;
    if (!('wakeLock' in navigator)) return this._set('unsupported');
    try {
      this.sentinel = await navigator.wakeLock.request('screen');
      this.sentinel.addEventListener('release', () => this._set('off'));
      this._set('on');
    } catch (e) {
      this._set('denied');
    }
  }
}
