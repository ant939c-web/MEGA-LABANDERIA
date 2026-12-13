// Cliente WebSocket que recibe eventos normalizados desde server/bridge.js.
// Protocolo (JSON):
//   servidor → juego: {type:'event', event} | {type:'events', events:[...]} | {type:'status', connected, room, error}
//   juego → servidor: {type:'hello', client:'game'} | {type:'connect', username} | {type:'ping'}
export class LiveClient {
  constructor({ url, onEvent, onStatus }) {
    this.url = url;
    this.onEvent = onEvent;
    this.onStatus = onStatus;
    this.ws = null;
    this.retry = 0;
    this.wanted = false;
    this.state = { socket: 'off', tiktok: false, room: '', username: '', error: '' };
    this.received = 0;
  }

  connect(url = this.url) {
    this.url = url;
    this.wanted = true;
    this._open();
  }

  disconnect() {
    this.wanted = false;
    clearTimeout(this.timer);
    clearInterval(this.ping);
    if (this.ws) { this.ws.onclose = null; this.ws.close(); this.ws = null; }
    this._status({ socket: 'off', tiktok: false });
  }

  _status(patch) {
    Object.assign(this.state, patch);
    this.onStatus?.({ ...this.state });
  }

  _open() {
    if (!this.wanted) return;
    try { this.ws = new WebSocket(this.url); }
    catch (e) { this._status({ socket: 'error', error: String(e.message || e) }); this._schedule(); return; }
    this._status({ socket: 'connecting' });
    this.ws.onopen = () => {
      this.retry = 0;
      this._status({ socket: 'open', error: '' });
      this.send({ type: 'hello', client: 'game' });
      clearInterval(this.ping);
      this.ping = setInterval(() => this.send({ type: 'ping' }), 15000);
    };
    this.ws.onmessage = (m) => {
      let msg;
      try { msg = JSON.parse(m.data); } catch { return; }
      if (msg.type === 'event' && msg.event) { this.received++; this.onEvent?.(msg.event); }
      else if (msg.type === 'events' && Array.isArray(msg.events)) for (const e of msg.events) { this.received++; this.onEvent?.(e); }
      else if (msg.type === 'status') this._status({ tiktok: !!msg.connected, room: msg.room || '', username: msg.username || '', error: msg.error || '' });
    };
    this.ws.onerror = () => {};
    this.ws.onclose = () => {
      clearInterval(this.ping);
      this._status({ socket: 'closed', tiktok: false });
      this._schedule();
    };
  }

  _schedule() {
    if (!this.wanted) return;
    clearTimeout(this.timer);
    const delay = Math.min(15000, 800 * Math.pow(1.7, this.retry++));
    this.timer = setTimeout(() => this._open(), delay);
  }

  send(obj) {
    if (this.ws && this.ws.readyState === 1) { this.ws.send(JSON.stringify(obj)); return true; }
    return false;
  }

  /** Pide al puente que se conecte al directo de un usuario de TikTok. */
  connectTikTok(username) { return this.send({ type: 'connect', username }); }
}
