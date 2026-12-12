// Router de eventos en vivo → acciones del juego.
// - Valida y sanea cada evento.
// - Evita duplicados (por id, con memoria LRU acotada para sesiones largas).
// - Traduce regalo/like/follow/share/chat a acciones configurables.
// - Lleva estadísticas de la sesión (top donadores, totales).
// Lógica pura: sin DOM ni Three.js.

import { sanitizeEvent } from './normalize.js';

export const ACTION_TYPES = [
  'wash', 'add_clothes', 'conveyor_drop', 'truck_underwear', 'foam_explosion',
  'spawn_robot', 'boost_washers', 'activate_washers', 'coins', 'celebrate', 'none',
];

export const ACTION_LABELS = {
  wash: 'Ayudar a lavar (retira ropa)',
  add_clothes: 'Nueva montaña de ropa',
  conveyor_drop: 'Ropa en la cinta transportadora',
  truck_underwear: 'Camión de calzoncillos',
  foam_explosion: 'Explosión de espuma',
  spawn_robot: 'Robots recogedores',
  boost_washers: 'Lavadoras turbo',
  activate_washers: 'Terminar todos los lavados',
  coins: 'Monedas',
  celebrate: 'Celebración',
  none: 'Ninguna',
};

/** Acciones que AÑADEN ropa (clasificación "más ropa enviada") y que AYUDAN (clasificación "más ha ayudado"). */
export const SENDER_ACTIONS = new Set(['add_clothes', 'conveyor_drop', 'truck_underwear', 'foam_explosion']);
export const HELPER_ACTIONS = new Set(['wash', 'spawn_robot', 'boost_washers', 'activate_washers']);

// Nombres de acciones del diseño anterior → acciones actuales (configs antiguas siguen funcionando)
const LEGACY = { boost_dryers: 'boost_washers', auto_fold: 'wash', complete_tasks: 'activate_washers' };

export class DedupCache {
  constructor(capacity = 20000) {
    this.capacity = capacity;
    this.set = new Set();
    this.queue = [];
    this.head = 0;
  }
  has(id) { return this.set.has(id); }
  add(id) {
    if (this.set.has(id)) return false;
    this.set.add(id);
    this.queue.push(id);
    if (this.queue.length - this.head > this.capacity) {
      this.set.delete(this.queue[this.head]);
      this.queue[this.head] = undefined;
      this.head++;
      if (this.head > 4096) { this.queue = this.queue.slice(this.head); this.head = 0; }
    }
    return true;
  }
  get size() { return this.set.size; }
}

export class EventRouter {
  constructor(config, { onAction = () => {}, onEvent = () => {}, now = () => Date.now() } = {}) {
    this.onAction = onAction;
    this.onEvent = onEvent;
    this.now = now;
    this.dedup = new DedupCache();
    this.setConfig(config);
    this.likesAcc = 0;
    this.chatCooldown = new Map();
    this.resetStats();
  }

  resetStats() {
    this.stats = { events: 0, duplicates: 0, rejected: 0, gifts: 0, diamonds: 0, likes: 0, follows: 0, shares: 0, actions: 0 };
    this.gifters = new Map();
  }

  setConfig(cfg) {
    this.config = cfg || { gifts: [] };
    this.giftIndex = new Map();
    for (const g of this.config.gifts || []) {
      const keys = Array.isArray(g.match) ? g.match : [g.match];
      for (const k of keys) if (k != null && k !== '') this.giftIndex.set(String(k).toLowerCase(), g);
    }
  }

  resolveGift(gift) {
    return this.giftIndex.get(String(gift.id).toLowerCase())
      || this.giftIndex.get(String(gift.name).toLowerCase())
      || null;
  }

  /** ¿Está activado este tipo de evento en el panel de administración? */
  enabled(action) { return !(this.config.events && this.config.events[action] === false); }

  _mk(rule, ev, mult, extra = {}) {
    if (!rule || !rule.action || rule.action === 'none') return null;
    if (LEGACY[rule.action]) rule = { ...rule, action: LEGACY[rule.action] };
    if (!this.enabled(rule.action)) { this.stats.disabled = (this.stats.disabled || 0) + 1; return null; }
    const a = {
      type: rule.action,
      amount: Math.floor((rule.amount || 0) * mult),
      count: Math.min(24, Math.max(1, Math.floor((rule.count || 1) * (rule.action === 'spawn_robot' ? Math.min(mult, 6) : 1)))),
      seconds: (rule.seconds || 0) * (rule.action === 'spawn_robot' ? 1 : Math.min(mult, 10)),
      multiplier: rule.multiplier || 2,
      times: mult,
      label: (rule.label || ACTION_LABELS[rule.action] || rule.action).replace('{n}', ''),
      user: ev.user,
      gift: ev.gift || null,
      giftCount: ev.count,
      eventType: ev.type,
      eventId: ev.id,
      ...extra,
    };
    if (rule.action === 'spawn_robot' && !rule.seconds) a.seconds = 60;
    return a;
  }

  /** Procesa un evento. Devuelve { ok, reason?, actions } */
  ingest(raw) {
    const ev = sanitizeEvent(raw);
    if (!ev) { this.stats.rejected++; return { ok: false, reason: 'invalid', actions: [] }; }
    if (!this.dedup.add(ev.id)) { this.stats.duplicates++; return { ok: false, reason: 'duplicate', actions: [] }; }
    this.stats.events++;
    const actions = [];
    const c = this.config;
    switch (ev.type) {
      case 'gift': {
        this.stats.gifts += ev.count;
        const dia = ev.gift.diamonds * ev.count;
        this.stats.diamonds += dia;
        this._credit(ev.user, dia, ev.count);
        const rule = this.resolveGift(ev.gift);
        if (rule) actions.push(this._mk(rule, ev, ev.count));
        else if (c.default_gift) {
          const per = c.default_gift.amountPerDiamond || 50;
          const amount = Math.max(1, ev.gift.diamonds) * per * ev.count;
          actions.push(this._mk({ ...c.default_gift, amount: 1 }, ev, 1, { amount, label: (c.default_gift.label || 'Lava {n} prendas').replace('{n}', amount.toLocaleString('es-ES')) }));
        }
        break;
      }
      case 'like': {
        this.stats.likes += ev.count;
        const r = c.likes;
        if (r && r.every > 0) {
          this.likesAcc += ev.count;
          let times = 0;
          while (this.likesAcc >= r.every && times < 50) { this.likesAcc -= r.every; times++; }
          if (times) actions.push(this._mk(r, ev, times));
        }
        break;
      }
      case 'follow': this.stats.follows++; actions.push(this._mk(c.follow, ev, 1)); break;
      case 'share': this.stats.shares++; actions.push(this._mk(c.share, ev, 1)); break;
      case 'subscribe': actions.push(this._mk(c.subscribe, ev, 1)); break;
      case 'chat': {
        const cc = c.chat_commands;
        if (cc && cc.enabled && ev.comment) {
          const cmd = ev.comment.split(/\s+/)[0].toLowerCase();
          const rule = cc.commands?.[cmd];
          if (rule) {
            const key = ev.user.uniqueId + cmd;
            const last = this.chatCooldown.get(key) || 0;
            if (this.now() - last >= (cc.cooldownSeconds || 30) * 1000) {
              this.chatCooldown.set(key, this.now());
              if (this.chatCooldown.size > 5000) this.chatCooldown.clear();
              actions.push(this._mk(rule, ev, 1));
            }
          }
        }
        break;
      }
      default: break;
    }
    const valid = actions.filter(Boolean);
    this.stats.actions += valid.length;
    this.onEvent(ev);
    for (const a of valid) this.onAction(a);
    return { ok: true, event: ev, actions: valid };
  }

  _credit(user, diamonds, gifts) {
    const k = user.uniqueId;
    let g = this.gifters.get(k);
    if (!g) {
      g = { uniqueId: k, nickname: user.nickname, avatar: user.avatar, diamonds: 0, gifts: 0 };
      this.gifters.set(k, g);
      if (this.gifters.size > 20000) {
        // Poda: conserva sólo a los mejores para no crecer sin límite en sesiones largas
        const keep = this.top(5000);
        this.gifters = new Map(keep.map((x) => [x.uniqueId, x]));
        this.gifters.set(k, g);
      }
    }
    g.nickname = user.nickname;
    g.diamonds += diamonds;
    g.gifts += gifts;
  }

  top(n = 5) {
    return [...this.gifters.values()].sort((a, b) => b.diamonds - a.diamonds || b.gifts - a.gifts).slice(0, n);
  }
}
