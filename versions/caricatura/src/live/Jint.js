// Modo JINT.live.
//
// Cuando el juego se abre desde jint.live/play/<juego>/, el servidor de JINT inyecta
// window.__JINT_GAME y los eventos del directo llegan por su SDK (/sdk/jint.js), no por
// nuestro puente (server/bridge.js). Cada acción de JINT (con el regalo que eligió el
// streamer en su configurador) se traduce a una regla del juego y entra por el mismo
// EventRouter que los regalos reales, así que valida, cuenta y alimenta las clasificaciones igual.
//
// Las acciones que ve JINT están en oficiales/<juego>/juego.json del repositorio de JINT.live:
// sus ids deben coincidir con las claves de JINT_RULES.

export const inJint = () => typeof window !== 'undefined' && !!window.__JINT_GAME;

/** id de la acción en JINT → regla del juego (mismo formato que public/config/gifts.json). */
export const JINT_RULES = {
  lavar_200: { action: 'wash', amount: 200, label: 'Lava 200 prendas' },
  lavar_500: { action: 'wash', amount: 500, label: 'Lava 500 prendas' },
  robot: { action: 'spawn_robot', count: 1, seconds: 60, label: 'Robot recogedor (60 s)' },
  turbo: { action: 'boost_washers', multiplier: 2, seconds: 30, label: 'Lavadoras turbo x2 (30 s)' },
  robots_3: { action: 'spawn_robot', count: 3, seconds: 120, label: '3 robots (2 min)' },
  terminar_lavados: { action: 'activate_washers', label: '¡Todas las lavadoras terminan ya!' },
  lavar_25000: { action: 'wash', amount: 25000, label: 'Lava 25.000 prendas' },
  lavar_500000: { action: 'wash', amount: 500000, label: '¡Lava MEDIO MILLÓN!' },
  cinta_1500: { action: 'conveyor_drop', amount: 1500, label: '+1.500 prendas en la cinta' },
  cinta_3000: { action: 'conveyor_drop', amount: 3000, label: '+3.000 prendas en la cinta' },
  montana_8000: { action: 'add_clothes', amount: 8000, label: '¡Nueva montaña de 8.000 prendas!' },
  espuma: { action: 'foam_explosion', amount: 5000, seconds: 30, label: '💥 EXPLOSIÓN DE ESPUMA' },
  camion_25000: { action: 'truck_underwear', amount: 25000, label: '🚛 CAMIÓN DE CALZONCILLOS (+25.000)' },
  camion_50000: { action: 'truck_underwear', amount: 50000, label: '🚛 CAMIÓN GIGANTE (+50.000)' },
  cinta_100000: { action: 'conveyor_drop', amount: 100000, label: '¡100.000 prendas en la cinta!' },
  camion_250000: { action: 'truck_underwear', amount: 250000, label: '🚛 MEGA CAMIÓN (+250.000)' },
};

const KEY = (id) => 'jint:' + id;

/** Configuración del router en JINT: las acciones de JINT primero; el resto se conserva para el simulador F2. */
export function jintGiftConfig(base) {
  const own = Object.entries(JINT_RULES).map(([id, r]) => ({ match: [KEY(id)], ...r }));
  return { ...base, gifts: [...own, ...(base.gifts || [])] };
}

const OTHER = { like: 'Likes', follow: 'Follow', share: 'Compartir', subscribe: 'Suscripción', chat: 'Chat' };

/** Carga el SDK de JINT y conecta sus acciones con el juego. */
export function startJint(game) {
  let n = 0;
  const s = document.createElement('script');
  s.src = '/sdk/jint.js';
  s.onload = () => {
    if (!window.JINT) return;
    window.JINT.init({
      ocultarEstado: true, // el juego ya muestra el estado del directo en su HUD
      onStatus: ({ connected, info, user }) =>
        game._onLiveStatus({ socket: 'jint', tiktok: !!connected, username: user || '', error: connected ? '' : info || '' }),
      onAction: (id, ev = {}) => {
        if (!JINT_RULES[id]) return;
        const a = ev.accion || {};
        const name = ev.type === 'gift' ? ev.giftName : OTHER[ev.type] || a.regalo || a.texto || id;
        const nick = ev.user || ev.uniqueId || 'Espectador';
        game.audio.init();
        game.router.ingest({
          id: `jint-${Date.now()}-${n++}`,
          type: 'gift',
          source: ev.source || 'jint',
          user: { uniqueId: ev.uniqueId || nick, nickname: nick, avatar: ev.avatar || '' },
          gift: { id: KEY(id), name: name || id, diamonds: ev.type === 'gift' ? Number(ev.diamonds || ev.diamondCount) || 1 : 0 },
          count: ev.count || 1,
        });
      },
    });
  };
  s.onerror = () => console.warn('[JINT] No se pudo cargar /sdk/jint.js');
  document.head.appendChild(s);
}
