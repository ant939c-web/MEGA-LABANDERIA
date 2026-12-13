// Normalización de eventos de TikTok LIVE. Se usa tanto en el puente Node
// (server/bridge.js) como en el juego. Sin dependencias.
//
// Evento normalizado:
// { id, type: 'gift'|'like'|'follow'|'share'|'chat'|'subscribe'|'member',
//   user: { id, uniqueId, nickname, avatar }, gift?: { id, name, diamonds, image },
//   count, ts, comment?, source }

const CTRL = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g;

export function cleanText(s, max = 40) {
  if (s == null) return '';
  let t = String(s).replace(CTRL, '').replace(/[<>]/g, '').trim();
  if (t.length > max) t = t.slice(0, max - 1) + '…';
  return t;
}

export function normalizeUser(u = {}) {
  const uniqueId = cleanText(u.uniqueId || u.displayId || u.username || u.id || 'anonimo', 32);
  const nickname = cleanText(u.nickname || u.nickName || uniqueId, 32) || uniqueId;
  const avatar = u.profilePictureUrl || u.avatarThumb?.url?.[0] || u.avatarThumb?.urlList?.[0] || u.avatar || '';
  return { id: String(u.userId || u.id || uniqueId), uniqueId, nickname, avatar: typeof avatar === 'string' ? avatar : '' };
}

export function makeId(prefix = 'ev') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Valida un evento ya normalizado (p. ej. recibido por WebSocket). Devuelve null si no es válido. */
export function sanitizeEvent(e) {
  if (!e || typeof e !== 'object') return null;
  const types = ['gift', 'like', 'follow', 'share', 'chat', 'subscribe', 'member'];
  if (!types.includes(e.type)) return null;
  const out = {
    id: cleanText(e.id || makeId(e.type), 96),
    type: e.type,
    user: normalizeUser(e.user || {}),
    count: Math.max(1, Math.min(100000, Math.floor(Number(e.count) || 1))),
    ts: Number(e.ts) || Date.now(),
    source: cleanText(e.source || 'tiktok', 16),
  };
  if (e.type === 'gift') {
    const g = e.gift || {};
    out.gift = {
      id: String(g.id ?? ''),
      name: cleanText(g.name || 'Regalo', 32),
      diamonds: Math.max(0, Math.floor(Number(g.diamonds) || 0)),
      image: typeof g.image === 'string' ? g.image : '',
    };
  }
  if (e.type === 'chat') out.comment = cleanText(e.comment, 120);
  return out;
}

/**
 * Gestor de rachas (combos) de regalos de TikTok. Los regalos "combo" llegan
 * repetidamente con repeatCount creciente y repeatEnd=1 al final. Para reaccionar
 * en tiempo real SIN duplicar, se procesa sólo el incremento (delta).
 */
export class StreakTracker {
  constructor(ttlMs = 5 * 60 * 1000) {
    this.map = new Map();
    this.ttl = ttlMs;
  }
  /** Devuelve cuántos regalos NUEVOS representa este mensaje (0 = nada nuevo). */
  delta({ key, repeatCount, repeatEnd, comboable }) {
    const rc = Math.max(1, Math.floor(repeatCount || 1));
    if (!comboable) return rc;
    const now = Date.now();
    const prev = this.map.get(key);
    const seen = prev ? prev.count : 0;
    const d = Math.max(0, rc - seen);
    if (repeatEnd) this.map.delete(key);
    else this.map.set(key, { count: Math.max(seen, rc), t: now });
    if (this.map.size > 2000) this.gc(now);
    return d;
  }
  gc(now = Date.now()) {
    for (const [k, v] of this.map) if (now - v.t > this.ttl) this.map.delete(k);
  }
}

/** Convierte un mensaje crudo de tiktok-live-connector (v1/v2) en eventos normalizados. */
export function fromConnector(type, data, streaks) {
  const user = normalizeUser(data.user || data);
  const msgId = data.common?.msgId || data.msgId || data.logId || '';
  const ts = Number(data.common?.createTime) || Date.now();
  if (type === 'gift') {
    const g = data.gift || {};
    const giftId = String(data.giftId ?? g.id ?? '');
    const name = data.giftDetails?.giftName || g.name || data.extendedGiftInfo?.name || data.giftName || `Regalo ${giftId}`;
    const diamonds = data.giftDetails?.diamondCount ?? g.diamondCount ?? data.extendedGiftInfo?.diamond_count ?? data.diamondCount ?? 0;
    const giftType = data.giftDetails?.giftType ?? g.type ?? data.giftType;
    const comboable = giftType === 1 || g.combo === true;
    const repeatCount = Number(data.repeatCount) || 1;
    const repeatEnd = !!Number(data.repeatEnd);
    const key = `${user.id}:${giftId}:${data.groupId || ''}`;
    const n = streaks ? streaks.delta({ key, repeatCount, repeatEnd, comboable }) : repeatCount;
    if (n <= 0) return [];
    return [{
      id: `${msgId || makeId('g')}:${repeatCount}`, type: 'gift', user, count: n, ts, source: 'tiktok',
      gift: { id: giftId, name: cleanText(name, 32), diamonds: Number(diamonds) || 0, image: g.image?.url?.[0] || g.icon?.url?.[0] || '' },
    }];
  }
  if (type === 'like') return [{ id: `${msgId || makeId('l')}`, type: 'like', user, count: Number(data.likeCount ?? data.count) || 1, ts, source: 'tiktok' }];
  if (type === 'follow') return [{ id: `${msgId || makeId('f')}`, type: 'follow', user, count: 1, ts, source: 'tiktok' }];
  if (type === 'share') return [{ id: `${msgId || makeId('s')}`, type: 'share', user, count: 1, ts, source: 'tiktok' }];
  if (type === 'subscribe') return [{ id: `${msgId || makeId('u')}`, type: 'subscribe', user, count: 1, ts, source: 'tiktok' }];
  if (type === 'chat') return [{ id: `${msgId || makeId('c')}`, type: 'chat', user, count: 1, ts, source: 'tiktok', comment: cleanText(data.comment, 120) }];
  return [];
}
