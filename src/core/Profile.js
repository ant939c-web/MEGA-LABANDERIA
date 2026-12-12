// Perfil persistente (localStorage): progreso por nivel, récords, logros y ajustes.
const KEY = 'megalavanderia3d:profile:v1';

export const DEFAULT_SETTINGS = {
  quality: 'high',
  sensitivity: 1,
  invertY: false,
  volMaster: 0.8, volSfx: 0.9, volAmbient: 0.5, volMusic: 0.3,
  cinematics: 'full', // full | short | off
  boards: true,
  wsUrl: 'ws://localhost:8787',
  autoConnect: true,
  unlockAll: false,
  showPerf: false,
  streamerMode: false, // oculta pistas de teclado para pantalla limpia
};

export const ACHIEVEMENTS = [
  { id: 'first_wash', icon: '🫧', name: 'Primer lavado', desc: 'Completa tu primer ciclo de lavado.', test: (p, s) => s.washCycles >= 1 },
  { id: 'k10', icon: '🧺', name: 'Diez mil limpias', desc: 'Almacena 10.000 prendas en total.', test: (p) => p.totals.stored >= 10000 },
  { id: 'k100', icon: '🏆', name: 'Cien mil limpias', desc: 'Almacena 100.000 prendas en total.', test: (p) => p.totals.stored >= 100000 },
  { id: 'million', icon: '👑', name: '¡EL MILLÓN!', desc: 'Lava un millón de prendas en total.', test: (p) => p.totals.stored >= 1000000 },
  { id: 'truck1', icon: '🚛', name: 'Llegó el camión', desc: 'Recibe tu primer cargamento de calzoncillos.', test: (p) => p.totals.trucks >= 1 },
  { id: 'truck10', icon: '🩲', name: 'Rey de los calzoncillos', desc: 'Recibe 10 camiones de calzoncillos.', test: (p) => p.totals.trucks >= 10 },
  { id: 'robot1', icon: '🤖', name: 'Mano de obra robótica', desc: 'Ten 5 robots trabajando a la vez.', test: (p, s, g) => g.robotsNow >= 5 },
  { id: 'gift100', icon: '🎁', name: 'Comunidad generosa', desc: 'Recibe 100 regalos de seguidores.', test: (p) => p.totals.gifts >= 100 },
  { id: 'gift1000', icon: '💎', name: 'Lluvia de regalos', desc: 'Recibe 1.000 regalos de seguidores.', test: (p) => p.totals.gifts >= 1000 },
  { id: 'fold10k', icon: '👕', name: 'Doblador profesional', desc: 'Dobla 10.000 prendas en un nivel.', test: (p, s) => s.folded >= 10000 },
  { id: 'sort10k', icon: '🎨', name: 'Ojo para el color', desc: 'Clasifica 10.000 prendas en un nivel.', test: (p, s) => s.sorted >= 10000 },
  { id: 'level1', icon: '⭐', name: 'Barrio impecable', desc: 'Completa el nivel 1 (toda la ropa lavada).', test: (p) => !!p.levels[0]?.cleared },
  { id: 'unlock5', icon: '🧭', name: 'Explorador', desc: 'Desbloquea el nivel 5.', test: (p) => p.unlocked >= 4 },
  { id: 'unlock10', icon: '🌋', name: 'Rumbo al volcán', desc: 'Desbloquea el nivel 10.', test: (p) => p.unlocked >= 9 },
  { id: 'rich', icon: '💰', name: 'Empresario', desc: 'Gana 100.000 monedas en total.', test: (p) => p.totals.coins >= 100000 },
  { id: 'marathon', icon: '⏱️', name: 'Directo maratoniano', desc: 'Juega 2 horas en total.', test: (p) => p.totals.playTime >= 7200 },
];

function fresh() {
  return {
    v: 1,
    unlocked: 0,
    levels: {},
    totals: { stored: 0, washed: 0, trucks: 0, truckClothes: 0, gifts: 0, diamonds: 0, coins: 0, playTime: 0, sessions: 0, likes: 0, follows: 0 },
    records: { biggestTruck: 0, biggestTruckBy: '', mostGiftsSession: 0, fastestClear: {}, topGifters: {} },
    achievements: {},
    settings: { ...DEFAULT_SETTINGS },
    lastLevel: 0,
  };
}

export class Profile {
  constructor(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
    this.storage = storage;
    this.data = fresh();
    this.load();
  }

  load() {
    try {
      const raw = this.storage?.getItem(KEY);
      if (!raw) return;
      const d = JSON.parse(raw);
      if (d.v !== 1) return;
      const f = fresh();
      this.data = { ...f, ...d, totals: { ...f.totals, ...d.totals }, records: { ...f.records, ...d.records }, settings: { ...f.settings, ...d.settings } };
    } catch (e) { console.warn('Perfil corrupto, se reinicia', e); }
  }

  save() {
    try { this.storage?.setItem(KEY, JSON.stringify(this.data)); }
    catch (e) { console.warn('No se pudo guardar', e); }
  }

  get settings() { return this.data.settings; }
  levelData(i) { return (this.data.levels[i] ||= { state: null, cleared: false, bestTime: null, objectives: 0, bestStored: 0 }); }
  isUnlocked(i) { return this.data.settings.unlockAll || i <= this.data.unlocked; }

  /** Registra un donador en el ranking histórico (acotado). */
  creditGifter(user, diamonds, gifts) {
    const t = this.data.records.topGifters;
    const g = (t[user.uniqueId] ||= { nickname: user.nickname, diamonds: 0, gifts: 0 });
    g.nickname = user.nickname; g.diamonds += diamonds; g.gifts += gifts;
    const keys = Object.keys(t);
    if (keys.length > 500) {
      const keep = keys.sort((a, b) => t[b].diamonds - t[a].diamonds).slice(0, 300);
      this.data.records.topGifters = Object.fromEntries(keep.map((k) => [k, t[k]]));
    }
  }

  topGiftersAllTime(n = 10) {
    return Object.entries(this.data.records.topGifters).map(([k, v]) => ({ uniqueId: k, ...v })).sort((a, b) => b.diamonds - a.diamonds || b.gifts - a.gifts).slice(0, n);
  }

  /** Comprueba logros; devuelve los nuevos. */
  checkAchievements(levelStats, game) {
    const out = [];
    for (const a of ACHIEVEMENTS) {
      if (this.data.achievements[a.id]) continue;
      try {
        if (a.test(this.data, levelStats, game)) { this.data.achievements[a.id] = Date.now(); out.push(a); }
      } catch { /* condición no evaluable aún */ }
    }
    return out;
  }

  reset() { const s = this.data.settings; this.data = fresh(); this.data.settings = s; this.save(); }
}
