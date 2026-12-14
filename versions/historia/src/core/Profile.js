// MODO HISTORIA · Perfil persistente (localStorage): la partida de la historia
// (capítulo, monedas, mejoras permanentes), récords, logros y ajustes.
// Clave propia: no comparte datos con las otras versiones del juego.
import { CHAPTERS } from '../story/chapters.js';

const KEY = 'megalavanderia3d-historia:profile:v1';

export const DEFAULT_SETTINGS = {
  quality: 'high',
  sensitivity: 1,
  invertY: false,
  volMaster: 0.8, volSfx: 0.9, volAmbient: 0.5, volMusic: 0.3,
  cinematics: 'short', // full | short | off (la 1.ª entrega de cada capítulo; las demás, sin cámara)
  showPerf: false,
  streamerMode: false, // oculta pistas de teclado para pantalla limpia
  dialogSpeed: 1, // velocidad del texto de los diálogos
};

export const ACHIEVEMENTS = [
  { id: 'first_wash', icon: '🫧', name: 'Primer lavado', desc: 'Completa tu primer ciclo de lavado.', test: (p, s) => s.washCycles >= 1 },
  { id: 'ch1', icon: '⭐', name: 'El barrio respira', desc: 'Completa el capítulo 1.', test: (p) => p.story.chapter >= 1 },
  { id: 'k100', icon: '🧺', name: 'Cien mil', desc: 'Lleva 100.000 prendas lavadas en la historia.', test: (p, s, g) => g.total >= 100000 },
  { id: 'half', icon: '🥈', name: 'Medio millón', desc: 'Lleva 500.000 prendas lavadas en la historia.', test: (p, s, g) => g.total >= 500000 },
  { id: 'million', icon: '👑', name: '¡EL MILLÓN!', desc: 'Termina la historia: un millón de prendas lavadas.', test: (p) => !!p.story.finished },
  { id: 'repair1', icon: '🔧', name: 'Manitas', desc: 'Repara tu primera lavadora averiada.', test: (p) => p.totals.repairs >= 1 },
  { id: 'repair25', icon: '🧰', name: 'Mecánico de guardia', desc: 'Repara 25 lavadoras.', test: (p) => p.totals.repairs >= 25 },
  { id: 'rush1', icon: '⏱️', name: 'A contrarreloj', desc: 'Cumple tu primer encargo urgente.', test: (p) => p.totals.rushDone >= 1 },
  { id: 'rush10', icon: '💎', name: 'Cliente satisfecho', desc: 'Cumple 10 encargos urgentes.', test: (p) => p.totals.rushDone >= 10 },
  { id: 'robot5', icon: '🤖', name: 'Mano de obra robótica', desc: 'Ten 5 robots trabajando a la vez.', test: (p, s, g) => g.robotsNow >= 5 },
  { id: 'vehicle', icon: '🚜', name: 'Conductor profesional', desc: 'Desbloquea el vehículo de carga.', test: (p, s, g) => g.transport >= 4 },
  { id: 'mountain', icon: '🏔️', name: 'Escalador de montañas', desc: 'Despeja 10 montones de ropa en un capítulo.', test: (p, s) => s.pilesCleared >= 10 },
  { id: 'hard', icon: '🔥', name: 'Sin piedad', desc: 'Termina la historia en Difícil.', test: (p) => !!p.story.finished && p.story.difficulty === 'dificil' },
  { id: 'marathon', icon: '⏳', name: 'Una hora de colada', desc: 'Juega 1 hora en el Modo Historia.', test: (p) => p.totals.playTime >= 3600 },
];

/** Partida nueva de la historia. */
export function freshStory(difficulty = 'normal') {
  return {
    difficulty,
    chapter: 0, // capítulo actual (0-9)
    coins: 0, // monedas al empezar el capítulo actual
    owned: {}, // mejoras permanentes compradas antes del capítulo actual
    before: 0, // prendas lavadas en capítulos terminados
    times: [], // segundos que costó cada capítulo
    state: null, // estado guardado del capítulo en curso (LaundrySim.toJSON)
    seenIntro: false, // ¿ya se vio el diálogo inicial del capítulo en curso?
    started: false,
    finished: false,
  };
}

function fresh() {
  return {
    v: 1,
    story: freshStory(),
    best: {}, // mejor tiempo total por dificultad
    totals: { washed: 0, repairs: 0, rushDone: 0, rushFailed: 0, deliveries: 0, playTime: 0, sessions: 0, finishes: 0 },
    achievements: {},
    settings: { ...DEFAULT_SETTINGS },
    seenHelp: false,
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
      this.data = { ...f, ...d, story: { ...f.story, ...d.story }, totals: { ...f.totals, ...d.totals }, settings: { ...f.settings, ...d.settings } };
      const s = this.data.story;
      s.chapter = Math.max(0, Math.min(CHAPTERS.length - 1, Math.floor(s.chapter || 0)));
    } catch (e) { console.warn('Perfil corrupto, se reinicia', e); }
  }

  save() {
    try { this.storage?.setItem(KEY, JSON.stringify(this.data)); }
    catch (e) { console.warn('No se pudo guardar', e); }
  }

  get settings() { return this.data.settings; }
  get story() { return this.data.story; }

  /** Empieza una historia nueva (se pierde la anterior). */
  newStory(difficulty) {
    this.data.story = freshStory(difficulty);
    this.data.story.started = true;
    this.save();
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
