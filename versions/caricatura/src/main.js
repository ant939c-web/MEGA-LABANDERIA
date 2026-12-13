import './ui/styles.css';
import './ui/cartoon.css'; // edición caricatura
import { Game } from './core/Game.js';

function fail(e) {
  console.error(e);
  const b = document.getElementById('boot');
  if (b) b.querySelector('.b-txt').textContent = 'Error al iniciar: ' + (e?.message || e) + ' · ¿Tu navegador soporta WebGL2?';
}

function start() {
  const app = document.getElementById('app');
  try {
    const c = document.createElement('canvas');
    if (!c.getContext('webgl2')) throw new Error('WebGL2 no disponible');
    // deja pintar la pantalla de carga antes de generar texturas y geometría
    requestAnimationFrame(() => setTimeout(() => {
      try {
        new Game(app);
        document.getElementById('boot')?.remove();
      } catch (e) { fail(e); }
    }, 30));
  } catch (e) { fail(e); }
}

start();
