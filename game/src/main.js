// Entry point for Emberfall Vale: mounts canvas, wires input, parses ?shot/&seed, runs loop.

import { Renderer } from './renderer.js';
import { Game } from './game.js';
import { UIController } from './ui.js';
import { DEFAULT_SEED } from './constants.js';

const params = new URLSearchParams(window.location.search);
const shotParam = params.get('shot');
const seedParam = params.get('seed');
const seed = seedParam !== null && seedParam.trim() !== '' ? seedParam.trim() : DEFAULT_SEED;

const canvas = document.getElementById('game-canvas');
const renderer = new Renderer(canvas);
const game = new Game(renderer, { shot: shotParam, seed });
const ui = new UIController(game);

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.width = w;
  canvas.height = h;
  game.resize(w, h);
}
resize();
if (shotParam) {
  // Re-run shot framing after exact canvas dimensions are known
  game._setupShot(shotParam);
}
window.addEventListener('resize', resize);

// Pointer listeners
canvas.addEventListener('mousemove', (e) => {
  const rect = canvas.getBoundingClientRect();
  game.mouse.x = e.clientX - rect.left;
  game.mouse.y = e.clientY - rect.top;
});

canvas.addEventListener('mousedown', (e) => {
  if (e.button === 2) {
    game.cancelBuild();
    return;
  }
  if (e.button === 0) {
    game.mouse.down = true;
    game.handlePrimaryClick();
  }
});

window.addEventListener('mouseup', (e) => {
  if (e.button === 0) game.mouse.down = false;
});

canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  game.cancelBuild();
});

// Keyboard listeners
window.addEventListener('keydown', (e) => {
  game.keys.add(e.code);

  if (game.state === 'title') {
    if (e.code === 'Enter' || e.code === 'Space') {
      e.preventDefault();
      game.startNewGame();
    }
    return;
  }

  if (game.state === 'gameover') {
    if (e.code === 'KeyR' || e.code === 'Enter') {
      e.preventDefault();
      game.restart();
    }
    return;
  }

  if (e.code === 'KeyP' || e.code === 'Escape') {
    e.preventDefault();
    game.togglePause();
    return;
  }

  if (game.state !== 'playing') return;

  if (e.code === 'KeyE') {
    e.preventDefault();
    game.handleInteractKey();
  } else if (e.code === 'KeyF') {
    e.preventDefault();
    game.sound.unlock();
    game.eatBerry();
  } else if (e.code === 'KeyB') {
    e.preventDefault();
    game.toggleCraftPanel();
  } else if (e.code === 'Digit1') {
    game.selectRecipe('axe');
  } else if (e.code === 'Digit2') {
    game.selectRecipe('campfire');
  } else if (e.code === 'Digit3') {
    game.selectRecipe('wall');
  } else if (e.code === 'Digit4') {
    game.selectRecipe('torch');
  }
});

window.addEventListener('keyup', (e) => {
  game.keys.delete(e.code);
});

window.addEventListener('blur', () => {
  game.keys.clear();
  game.mouse.down = false;
});

// Main loop
let lastTime = performance.now();
function frame(now) {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;
  game.update(dt);
  renderer.render(game);
  ui.sync();
  requestAnimationFrame(frame);
}

// Initial immediate sync & paint
renderer.render(game);
ui.sync();
requestAnimationFrame(frame);
