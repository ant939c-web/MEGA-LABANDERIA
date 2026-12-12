// Clasificaciones de seguidores durante el directo (lógica pura, sin DOM).
//   sent   → quién ha enviado más ropa sucia (montañas, cinta, camiones, espuma)
//   helped → quién ha ayudado a lavar más prendas (lavado mágico, robots, turbo)
// Devuelve información de cambios de posición para animarlos en pantalla.

const BOARDS = ['sent', 'helped'];
const MAX_ENTRIES = 5000;

export class Rankings {
  constructor(data = null) {
    this.boards = { sent: new Map(), helped: new Map() };
    if (data) this.load(data);
  }

  /** Suma `amount` al seguidor en la tabla `board`. */
  credit(board, user, amount) {
    if (!BOARDS.includes(board) || !user || !user.uniqueId) return null;
    amount = Math.max(0, Math.floor(amount));
    if (!amount) return null;
    const m = this.boards[board];
    const before = this.rankOf(board, user.uniqueId);
    const leaderBefore = this.top(board, 1)[0]?.uniqueId || null;
    let e = m.get(user.uniqueId);
    if (!e) { e = { uniqueId: user.uniqueId, nickname: user.nickname || user.uniqueId, avatar: user.avatar || '', total: 0, events: 0 }; m.set(user.uniqueId, e); }
    e.nickname = user.nickname || e.nickname;
    e.total += amount;
    e.events++;
    e.last = Date.now();
    if (m.size > MAX_ENTRIES) this._prune(board);
    const after = this.rankOf(board, user.uniqueId);
    const leaderAfter = this.top(board, 1)[0]?.uniqueId || null;
    return {
      board, entry: e, before, after,
      climbed: before === 0 ? after <= 5 : after < before,
      newLeader: leaderAfter === user.uniqueId && leaderBefore !== user.uniqueId,
    };
  }

  /** Posición (1 = primero; 0 = no aparece). */
  rankOf(board, id) {
    const m = this.boards[board];
    const me = m.get(id);
    if (!me) return 0;
    let r = 1;
    for (const e of m.values()) if (e !== me && (e.total > me.total || (e.total === me.total && e.last < me.last))) r++;
    return r;
  }

  top(board, n = 5) {
    return [...this.boards[board].values()].sort((a, b) => b.total - a.total || a.last - b.last).slice(0, n);
  }

  _prune(board) {
    const keep = this.top(board, Math.floor(MAX_ENTRIES * 0.8));
    this.boards[board] = new Map(keep.map((e) => [e.uniqueId, e]));
  }

  reset() { this.boards = { sent: new Map(), helped: new Map() }; }

  toJSON() {
    return { sent: this.top('sent', 300), helped: this.top('helped', 300) };
  }

  load(d) {
    for (const b of BOARDS) {
      const m = new Map();
      for (const e of d?.[b] || []) if (e && e.uniqueId) m.set(e.uniqueId, { ...e, total: Math.floor(e.total) || 0 });
      this.boards[b] = m;
    }
  }
}
