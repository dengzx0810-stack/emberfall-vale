// 2D Canvas renderer for Emberfall Vale: cached terrain, depth-sorted entities,
// dynamic day/night lighting cutouts, stars/fireflies, minimap, and dawn banner.

import {
  WORLD_COLS,
  WORLD_ROWS,
  TILE_SIZE,
  WORLD_W,
  WORLD_H,
  TILE,
  RESOURCE,
  STRUCTURE,
  CAMPFIRE_CFG,
} from './constants.js';
import { RNG } from './rng.js';

export function getDaylightProfile(tod) {
  // tod in [0, 1): 0 = midnight, 0.25 = 06:00 dawn, 0.5 = noon, 0.75 = 18:00 dusk
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => t * t * (3 - 2 * t);

  let darkness = 0;
  let tint = { r: 255, g: 245, b: 225, a: 0 };
  let phase = 'Day';
  let shadowX = 6;
  let shadowY = 5;

  if (tod < 0.19 || tod >= 0.87) {
    phase = 'Night';
    darkness = 0.82;
    tint = { r: 10, g: 16, b: 42, a: 0.28 };
  } else if (tod < 0.30) {
    const t = smooth((tod - 0.19) / 0.11);
    phase = tod < 0.27 ? 'Dawn' : 'Morning';
    darkness = lerp(0.82, 0.0, t);
    const dawnPeak = Math.sin(t * Math.PI);
    tint = { r: 245, g: 148, b: 102, a: dawnPeak * 0.22 };
    shadowX = lerp(-12, -5, t);
    shadowY = lerp(8, 5, t);
  } else if (tod < 0.69) {
    phase = 'Day';
    darkness = 0.0;
    const noonT = (tod - 0.30) / 0.39;
    shadowX = lerp(-5, 9, noonT);
    shadowY = 5;
    tint = { r: 255, g: 248, b: 214, a: 0.03 };
  } else {
    const t = smooth((tod - 0.69) / 0.18);
    phase = tod < 0.80 ? 'Dusk' : 'Nightfall';
    darkness = lerp(0.0, 0.82, t);
    const duskPeak = Math.sin(t * Math.PI);
    tint = { r: 220, g: 112, b: 74, a: duskPeak * 0.28 };
    shadowX = lerp(9, 15, t);
    shadowY = lerp(5, 9, t);
  }

  const starAlpha = clamp((darkness - 0.35) / 0.45, 0, 1);
  return { darkness, tint, phase, starAlpha, shadowX, shadowY };
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.terrainCanvas = null;
    this.minimapTerrain = null;
    this.lightCanvas = document.createElement('canvas');
    this.lightCtx = this.lightCanvas.getContext('2d');
    this.stars = [];
    this.fireflies = [];
    this._initAtmosphere();
  }

  _initAtmosphere() {
    const rng = new RNG(90210);
    for (let i = 0; i < 85; i++) {
      this.stars.push({
        u: rng.next(),
        v: rng.next(),
        r: rng.range(0.8, 2.0),
        phase: rng.range(0, Math.PI * 2),
        speed: rng.range(1.2, 3.2),
      });
    }
    for (let i = 0; i < 55; i++) {
      this.fireflies.push({
        x: rng.range(120, WORLD_W - 120),
        y: rng.range(120, WORLD_H - 120),
        phase: rng.range(0, Math.PI * 2),
        orbit: rng.range(16, 42),
        speed: rng.range(0.5, 1.3),
      });
    }
  }

  bakeWorld(world) {
    const tc = document.createElement('canvas');
    tc.width = WORLD_W;
    tc.height = WORLD_H;
    const ctx = tc.getContext('2d');

    // Pass 1: Continuous shaded woodland grass base
    for (let r = 0; r < WORLD_ROWS; r++) {
      for (let c = 0; c < WORLD_COLS; c++) {
        const idx = r * WORLD_COLS + c;
        const tile = world.tiles[idx];
        const shade = (world.tileShade[idx] - 0.5) * 16;
        const x = c * TILE_SIZE;
        const y = r * TILE_SIZE;
        ctx.fillStyle = tile === TILE.DARK_GRASS
          ? this._rgb(50 + shade * 0.6, 88 + shade * 0.85, 50 + shade * 0.5)
          : this._rgb(64 + shade * 0.7, 108 + shade, 60 + shade * 0.6);
        ctx.fillRect(x, y, TILE_SIZE + 0.5, TILE_SIZE + 0.5);
      }
    }

    // Pass 2: Soft organic dirt patches (radius > 0.707*TILE_SIZE closes interior seams cleanly)
    for (let r = 0; r < WORLD_ROWS; r++) {
      for (let c = 0; c < WORLD_COLS; c++) {
        const idx = r * WORLD_COLS + c;
        if (world.tiles[idx] !== TILE.DIRT) continue;
        const shade = (world.tileShade[idx] - 0.5) * 10;
        const cx = (c + 0.5) * TILE_SIZE;
        const cy = (r + 0.5) * TILE_SIZE;
        ctx.fillStyle = this._rgb(108 + shade * 0.6, 92 + shade * 0.6, 64 + shade * 0.4);
        ctx.beginPath();
        ctx.arc(cx, cy, TILE_SIZE * 0.84, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    for (let r = 0; r < WORLD_ROWS; r++) {
      for (let c = 0; c < WORLD_COLS; c++) {
        const idx = r * WORLD_COLS + c;
        if (world.tiles[idx] !== TILE.DIRT) continue;
        const shade = (world.tileShade[idx] - 0.5) * 10;
        const cx = (c + 0.5) * TILE_SIZE;
        const cy = (r + 0.5) * TILE_SIZE;
        ctx.fillStyle = this._rgb(124 + shade * 0.6, 99 + shade * 0.55, 70 + shade * 0.45);
        ctx.beginPath();
        ctx.arc(cx, cy, TILE_SIZE * 0.73, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Pass 3: Organic sandy pond banks & silky layered teal-indigo water
    for (let r = 0; r < WORLD_ROWS; r++) {
      for (let c = 0; c < WORLD_COLS; c++) {
        const idx = r * WORLD_COLS + c;
        const tile = world.tiles[idx];
        if (tile !== TILE.SAND && tile !== TILE.WATER) continue;
        const shade = (world.tileShade[idx] - 0.5) * 10;
        const cx = (c + 0.5) * TILE_SIZE;
        const cy = (r + 0.5) * TILE_SIZE;
        ctx.fillStyle = this._rgb(168 + shade * 0.6, 146 + shade * 0.5, 102 + shade * 0.4);
        ctx.beginPath();
        ctx.arc(cx, cy, TILE_SIZE * 0.86, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    for (let r = 0; r < WORLD_ROWS; r++) {
      for (let c = 0; c < WORLD_COLS; c++) {
        const idx = r * WORLD_COLS + c;
        if (world.tiles[idx] !== TILE.WATER) continue;
        const cx = (c + 0.5) * TILE_SIZE;
        const cy = (r + 0.5) * TILE_SIZE;
        ctx.fillStyle = '#4e9aa8';
        ctx.beginPath();
        ctx.arc(cx, cy, TILE_SIZE * 0.82, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    for (let r = 0; r < WORLD_ROWS; r++) {
      for (let c = 0; c < WORLD_COLS; c++) {
        const idx = r * WORLD_COLS + c;
        if (world.tiles[idx] !== TILE.WATER) continue;
        const shade = (world.tileShade[idx] - 0.5) * 8;
        const cx = (c + 0.5) * TILE_SIZE;
        const cy = (r + 0.5) * TILE_SIZE;
        ctx.fillStyle = this._rgb(33 + shade * 0.4, 87 + shade * 0.5, 109 + shade * 0.6);
        ctx.beginPath();
        ctx.arc(cx, cy, TILE_SIZE * 0.72, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Grass tufts, wildflowers, pebbles
    for (const d of world.grassTufts) {
      if (d.kind === 'blade') {
        ctx.strokeStyle = d.hue > 0.5 ? 'rgba(95, 146, 78, 0.52)' : 'rgba(38, 72, 38, 0.45)';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x - 2.2, d.y - d.size);
        ctx.moveTo(d.x + 1.5, d.y);
        ctx.lineTo(d.x + 3.1, d.y - d.size * 0.85);
        ctx.stroke();
      } else if (d.kind === 'flower') {
        ctx.fillStyle = d.hue > 0.5 ? 'rgba(246, 224, 130, 0.75)' : 'rgba(240, 240, 245, 0.72)';
        ctx.beginPath();
        ctx.arc(d.x, d.y, 1.8, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(78, 62, 46, 0.36)';
        ctx.beginPath();
        ctx.ellipse(d.x, d.y, d.size * 0.65, d.size * 0.42, 0.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    this.terrainCanvas = tc;

    // Pre-bake compact minimap terrain image
    const mc = document.createElement('canvas');
    mc.width = WORLD_COLS * 2;
    mc.height = WORLD_ROWS * 2;
    const mctx = mc.getContext('2d');
    for (let r = 0; r < WORLD_ROWS; r++) {
      for (let c = 0; c < WORLD_COLS; c++) {
        const t = world.tiles[r * WORLD_COLS + c];
        if (t === TILE.WATER) mctx.fillStyle = '#2d7a94';
        else if (t === TILE.SAND) mctx.fillStyle = '#b19a6e';
        else if (t === TILE.DIRT) mctx.fillStyle = '#7e654a';
        else if (t === TILE.DARK_GRASS) mctx.fillStyle = '#2d5030';
        else mctx.fillStyle = '#3d693d';
        mctx.fillRect(c * 2, r * 2, 2, 2);
      }
    }
    this.minimapTerrain = mc;
  }

  _rgb(r, g, b) {
    const c = (v) => Math.max(0, Math.min(255, Math.round(v)));
    return `rgb(${c(r)},${c(g)},${c(b)})`;
  }

  render(game) {
    const ctx = this.ctx;
    const vw = this.canvas.width;
    const vh = this.canvas.height;
    if (!this.terrainCanvas) this.bakeWorld(game.world);

    const profile = getDaylightProfile(game.timeOfDay);
    const camX = game.camera.x + game.shakeOffset.x;
    const camY = game.camera.y + game.shakeOffset.y;

    ctx.save();
    ctx.fillStyle = '#182419';
    ctx.fillRect(0, 0, vw, vh);

    // Camera transform
    ctx.save();
    ctx.translate(-Math.round(camX), -Math.round(camY));

    // 1. Visible terrain slice
    const sx = Math.max(0, Math.floor(camX));
    const sy = Math.max(0, Math.floor(camY));
    const sw = Math.min(WORLD_W - sx, vw + 2);
    const sh = Math.min(WORLD_H - sy, vh + 2);
    if (sw > 0 && sh > 0) {
      ctx.drawImage(this.terrainCanvas, sx, sy, sw, sh, sx, sy, sw, sh);
    }

    // 2. Animated pond ripples & lily pads
    this._drawPondDetails(ctx, game.world, game.elapsed, camX, camY, vw, vh);

    // 3. Placement ghost preview (under actors)
    if (game.buildMode && game.state === 'playing') {
      this._drawBuildPreview(ctx, game);
    }

    // 4. Subtle warm ground pools around lit campfires
    for (const st of game.structures) {
      if (st.type === STRUCTURE.CAMPFIRE) {
        const flick = 1 + Math.sin(game.elapsed * 9.5 + st.flickerPhase) * 0.05;
        const r = CAMPFIRE_CFG.lightRadius * 0.85 * flick;
        const grad = ctx.createRadialGradient(st.x, st.y, 6, st.x, st.y, r);
        grad.addColorStop(0, 'rgba(255, 168, 68, 0.30)');
        grad.addColorStop(0.55, 'rgba(255, 120, 42, 0.11)');
        grad.addColorStop(1, 'rgba(255, 110, 30, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(st.x, st.y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 5. Collect and depth-sort visible drawables by Y
    const drawables = [];
    const pad = 90;
    const inView = (x, y) => x >= camX - pad && x <= camX + vw + pad && y >= camY - pad && y <= camY + vh + pad;

    for (const res of game.world.resources) {
      if (!inView(res.x, res.y)) continue;
      drawables.push({ y: res.y, kind: 'resource', obj: res });
    }
    for (const st of game.structures) {
      if (!inView(st.x, st.y)) continue;
      drawables.push({ y: st.y, kind: 'structure', obj: st });
    }
    for (const rab of game.rabbits) {
      if (!inView(rab.x, rab.y)) continue;
      drawables.push({ y: rab.y, kind: 'rabbit', obj: rab });
    }
    for (const gh of game.gloomhounds) {
      if (!inView(gh.x, gh.y)) continue;
      drawables.push({ y: gh.y, kind: 'gloomhound', obj: gh });
    }
    drawables.push({ y: game.player.y, kind: 'player', obj: game.player });

    drawables.sort((a, b) => a.y - b.y);

    for (const item of drawables) {
      if (item.kind === 'resource') this._drawResource(ctx, item.obj, game.elapsed, profile);
      else if (item.kind === 'structure') this._drawStructure(ctx, item.obj, game.elapsed, profile);
      else if (item.kind === 'rabbit') this._drawRabbit(ctx, item.obj, game.elapsed);
      else if (item.kind === 'gloomhound') this._drawGloomhound(ctx, item.obj, game.elapsed);
      else if (item.kind === 'player') this._drawPlayer(ctx, item.obj, game.elapsed, profile);
    }

    // 6. Particles (world space)
    this._drawParticles(ctx, game.particles);

    // 7. Ambient fireflies at dusk/night or sunlit pollen motes during day
    if (profile.darkness > 0.14) {
      this._drawFireflies(ctx, game.elapsed, profile.darkness, camX, camY, vw, vh);
    } else {
      this._drawDayPollen(ctx, game.elapsed, camX, camY, vw, vh);
    }

    ctx.restore(); // exit world camera

    // 8. Day/night tint + offscreen darkness mask with light cutouts + stars
    this._drawLighting(ctx, game, profile, camX, camY, vw, vh);

    // 9. Piercing glowing Gloomhound eyes & health bars rendered ABOVE darkness
    ctx.save();
    ctx.translate(-Math.round(camX), -Math.round(camY));
    for (const gh of game.gloomhounds) {
      if (!inView(gh.x, gh.y)) continue;
      this._drawGloomhoundEyes(ctx, gh, game.elapsed);
    }
    // Floating combat/gather text above lighting so always legible
    this._drawFloatingTexts(ctx, game.floatingTexts);
    ctx.restore();

    // 10. Low health / damage crimson vignette
    if (game.player.hurtFlash > 0 || game.player.hp < 28) {
      const lowAlpha = game.player.hp < 28 ? (0.2 + Math.sin(game.elapsed * 5) * 0.08) : 0;
      const alpha = Math.min(0.55, Math.max(lowAlpha, game.player.hurtFlash * 0.45));
      const vg = ctx.createRadialGradient(vw * 0.5, vh * 0.5, vh * 0.25, vw * 0.5, vh * 0.5, vw * 0.62);
      vg.addColorStop(0, 'rgba(180, 18, 28, 0)');
      vg.addColorStop(1, `rgba(170, 16, 26, ${alpha.toFixed(3)})`);
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, vw, vh);
    }

    // 11. Dawn day banner
    if (game.dawnBanner.alpha > 0.01 && game.state !== 'title') {
      this._drawDawnBanner(ctx, game.dawnBanner, vw);
    }

    // 12. Minimap in top-right corner during gameplay
    if (game.state !== 'title') {
      this._drawMinimap(ctx, game, vw, profile);
    }

    ctx.restore();
  }

  _drawPondDetails(ctx, world, t, camX, camY, vw, vh) {
    const pc = world.pondCenter;
    if (pc.x < camX - 300 || pc.x > camX + vw + 300 || pc.y < camY - 300 || pc.y > camY + vh + 300) {
      return;
    }

    // Gentle animated water ripples
    ctx.save();
    ctx.strokeStyle = 'rgba(186, 232, 240, 0.26)';
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 6; i++) {
      const rx = pc.x + Math.cos(i * 1.4) * 78;
      const ry = pc.y + Math.sin(i * 1.9) * 52;
      if (!world.isWaterAtWorld(rx, ry)) continue;
      const phase = (t * 0.55 + i * 0.37) % 1;
      const rad = 6 + phase * 18;
      ctx.globalAlpha = (1 - phase) * 0.38;
      ctx.beginPath();
      ctx.ellipse(rx, ry, rad, rad * 0.56, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Lily pads
    for (const pad of world.lilyPads) {
      const bob = Math.sin(t * 1.8 + pad.angle) * 1.1;
      ctx.save();
      ctx.translate(pad.x, pad.y + bob);
      ctx.rotate(pad.angle + Math.sin(t * 0.6 + pad.angle) * 0.08);
      ctx.fillStyle = '#2d7a47';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, pad.r, 0.24, Math.PI * 2 - 0.24);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(142, 212, 130, 0.45)';
      ctx.lineWidth = 1;
      ctx.stroke();
      if (pad.flower) {
        ctx.fillStyle = '#f8d6df';
        ctx.beginPath();
        ctx.arc(-pad.r * 0.18, 0, 2.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f4c74e';
        ctx.beginPath();
        ctx.arc(-pad.r * 0.18, 0, 1.1, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  _drawResource(ctx, res, t, profile) {
    const sx = res.shake > 0 ? Math.sin(t * 58) * res.shake * 4.5 : 0;
    const x = res.x + sx;
    const y = res.y;

    ctx.save();
    ctx.translate(x, y);

    if (res.depleted) {
      // Stump, rubble, or stripped twigs while respawning
      if (res.type === RESOURCE.TREE) {
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.beginPath();
        ctx.ellipse(3, 4, 11, 7, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#5c4028';
        ctx.beginPath();
        ctx.ellipse(0, 0, 9, 6.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#a88255';
        ctx.beginPath();
        ctx.ellipse(0, -1, 6.5, 4.5, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (res.type === RESOURCE.ROCK) {
        ctx.fillStyle = '#5f6870';
        ctx.beginPath();
        ctx.ellipse(-4, 2, 5, 3.5, 0.2, 0, Math.PI * 2);
        ctx.ellipse(5, 3, 4, 2.8, -0.3, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = '#2d4728';
        ctx.beginPath();
        ctx.ellipse(0, 1, 9, 6, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      return;
    }

    ctx.scale(res.scale, res.scale);

    if (res.type === RESOURCE.TREE) {
      const sway = Math.sin(t * 1.5 + res.swayPhase) * 2.1;
      // Ground shadow
      ctx.fillStyle = 'rgba(10, 18, 12, 0.34)';
      ctx.beginPath();
      ctx.ellipse(profile.shadowX * 1.2, 7 + profile.shadowY * 0.4, res.radius * 1.35, res.radius * 0.8, 0, 0, Math.PI * 2);
      ctx.fill();

      // Trunk
      ctx.fillStyle = '#573b24';
      ctx.beginPath();
      ctx.roundRect(-5, -12, 10, 18, 3);
      ctx.fill();
      ctx.fillStyle = '#735032';
      ctx.fillRect(-2, -11, 3, 15);

      if (res.variant === 0) {
        // Layered Pine
        const layers = [
          { dy: -16, r: res.radius * 1.38, col: '#1f492d' },
          { dy: -26, r: res.radius * 1.12, col: '#2a5f39' },
          { dy: -36, r: res.radius * 0.80, col: '#3a7a47' },
        ];
        for (let i = 0; i < layers.length; i++) {
          const L = layers[i];
          ctx.fillStyle = res.hitFlash > 0.2 ? '#78a87e' : L.col;
          ctx.beginPath();
          ctx.arc(sway * (0.4 + i * 0.3), L.dy, L.r, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(166, 224, 152, 0.16)';
          ctx.beginPath();
          ctx.arc(sway * (0.4 + i * 0.3) - L.r * 0.24, L.dy - L.r * 0.22, L.r * 0.56, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        // Broadleaf woodland/ember-tinted oak
        const puffs = [
          { dx: -11, dy: -22, r: res.radius * 0.88, col: '#356134' },
          { dx: 11, dy: -21, r: res.radius * 0.84, col: '#2d552e' },
          { dx: 0, dy: -30, r: res.radius * 1.02, col: '#48793b' },
          { dx: -4, dy: -33, r: res.radius * 0.65, col: '#699345' },
        ];
        for (const p of puffs) {
          ctx.fillStyle = res.hitFlash > 0.2 ? '#a2bf7e' : p.col;
          ctx.beginPath();
          ctx.arc(p.dx + sway, p.dy, p.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (res.type === RESOURCE.ROCK) {
      // Shadow
      ctx.fillStyle = 'rgba(10, 15, 20, 0.32)';
      ctx.beginPath();
      ctx.ellipse(profile.shadowX * 0.65, 5, res.radius * 1.12, res.radius * 0.68, 0, 0, Math.PI * 2);
      ctx.fill();

      // Faceted boulder
      const r = res.radius;
      ctx.fillStyle = res.hitFlash > 0.2 ? '#d6dee6' : '#6f7c88';
      ctx.beginPath();
      ctx.moveTo(-r * 0.95, 3);
      ctx.lineTo(-r * 0.65, -r * 0.72);
      ctx.lineTo(r * 0.15, -r * 0.92);
      ctx.lineTo(r * 0.92, -r * 0.32);
      ctx.lineTo(r * 0.82, 5);
      ctx.lineTo(-r * 0.3, 8);
      ctx.closePath();
      ctx.fill();

      // Top highlight facet
      ctx.fillStyle = res.hitFlash > 0.2 ? '#ffffff' : '#95a3b0';
      ctx.beginPath();
      ctx.moveTo(-r * 0.62, -r * 0.65);
      ctx.lineTo(r * 0.14, -r * 0.86);
      ctx.lineTo(r * 0.62, -r * 0.24);
      ctx.lineTo(-r * 0.15, -r * 0.14);
      ctx.closePath();
      ctx.fill();

      // Moss patch
      ctx.fillStyle = 'rgba(84, 134, 72, 0.62)';
      ctx.beginPath();
      ctx.ellipse(-r * 0.25, -r * 0.35, r * 0.32, r * 0.18, -0.3, 0, Math.PI * 2);
      ctx.fill();
    } else if (res.type === RESOURCE.BUSH) {
      ctx.fillStyle = 'rgba(10, 18, 12, 0.28)';
      ctx.beginPath();
      ctx.ellipse(3, 5, 15, 9, 0, 0, Math.PI * 2);
      ctx.fill();

      const puffs = [
        { dx: -7, dy: -2, r: 9.5, col: '#29572f' },
        { dx: 7, dy: -1, r: 9, col: '#244d2a' },
        { dx: 0, dy: -6, r: 10.5, col: '#356d38' },
      ];
      for (const p of puffs) {
        ctx.fillStyle = res.hitFlash > 0.2 ? '#80b67c' : p.col;
        ctx.beginPath();
        ctx.arc(p.dx, p.dy, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      // Wildberries
      const berries = [
        [-6, -5], [5, -6], [0, -1], [-2, -10], [8, 0], [-8, 1],
      ];
      for (const [bx, by] of berries) {
        ctx.fillStyle = '#e63c58';
        ctx.beginPath();
        ctx.arc(bx, by, 2.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ff9cb0';
        ctx.beginPath();
        ctx.arc(bx - 0.6, by - 0.7, 0.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Mini damage bar when partially gathered
    if (res.hp < res.maxHp) {
      const bw = 26;
      const pct = Math.max(0, res.hp / res.maxHp);
      ctx.fillStyle = 'rgba(12, 16, 18, 0.72)';
      ctx.fillRect(-bw * 0.5, 11, bw, 4);
      ctx.fillStyle = '#e8c468';
      ctx.fillRect(-bw * 0.5 + 1, 12, (bw - 2) * pct, 2);
    }

    ctx.restore();
  }

  _drawStructure(ctx, st, t, profile) {
    ctx.save();
    const sx = st.shake > 0 ? Math.sin(t * 55) * st.shake * 4 : 0;
    ctx.translate(st.x + sx, st.y);

    if (st.type === STRUCTURE.CAMPFIRE) {
      // Shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
      ctx.beginPath();
      ctx.ellipse(2, 4, 21, 14, 0, 0, Math.PI * 2);
      ctx.fill();

      // Ring of hearth stones
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        const rx = Math.cos(ang) * 14.5;
        const ry = Math.sin(ang) * 10.5;
        ctx.fillStyle = i % 2 === 0 ? '#78828d' : '#5c6670';
        ctx.beginPath();
        ctx.ellipse(rx, ry, 5.2, 4, ang, 0, Math.PI * 2);
        ctx.fill();
      }

      // Charred crossed logs
      ctx.save();
      ctx.rotate(0.45);
      ctx.fillStyle = '#4f3320';
      ctx.fillRect(-12, -2.8, 24, 5.6);
      ctx.restore();
      ctx.save();
      ctx.rotate(-0.52);
      ctx.fillStyle = '#603d25';
      ctx.fillRect(-12, -2.8, 24, 5.6);
      ctx.restore();

      // Glowing ember core
      const flick = Math.sin(t * 14 + st.flickerPhase);
      const flick2 = Math.cos(t * 19 + st.flickerPhase * 1.4);
      ctx.fillStyle = '#ff6a1a';
      ctx.beginPath();
      ctx.ellipse(0, 0, 9.5, 6.5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Outer flame tongue
      ctx.fillStyle = '#ff8c26';
      ctx.beginPath();
      ctx.moveTo(-8, 1);
      ctx.quadraticCurveTo(-9, -12, flick * 2.5, -22 - flick2 * 3);
      ctx.quadraticCurveTo(9, -12, 8, 1);
      ctx.closePath();
      ctx.fill();

      // Inner bright golden flame
      ctx.fillStyle = '#ffe17d';
      ctx.beginPath();
      ctx.moveTo(-4.5, 1);
      ctx.quadraticCurveTo(-5, -8, -flick * 1.5, -14 + flick2 * 2);
      ctx.quadraticCurveTo(5, -8, 4.5, 1);
      ctx.closePath();
      ctx.fill();
    } else if (st.type === STRUCTURE.WALL) {
      // Ground shadow
      ctx.fillStyle = 'rgba(10, 14, 16, 0.36)';
      ctx.beginPath();
      ctx.ellipse(profile.shadowX * 0.55, 6, 21, 11, 0, 0, Math.PI * 2);
      ctx.fill();

      // Three upright palisade logs
      const logs = [-11, 0, 11];
      for (const lx of logs) {
        ctx.fillStyle = st.hitFlash > 0.2 ? '#e3c7a2' : '#6c492b';
        ctx.beginPath();
        ctx.roundRect(lx - 5.2, -16, 10.4, 24, 3);
        ctx.fill();
        ctx.fillStyle = '#8b603b';
        ctx.fillRect(lx - 2.6, -14, 3.2, 20);
        // Log top end-grain
        ctx.fillStyle = '#b98b5b';
        ctx.beginPath();
        ctx.ellipse(lx, -15, 5, 3.1, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      // Horizontal lashed timber brace
      ctx.fillStyle = '#4e331c';
      ctx.fillRect(-16, -6, 32, 4.5);
      ctx.fillStyle = '#d4b483';
      ctx.fillRect(-12, -7, 2.5, 6.5);
      ctx.fillRect(9.5, -7, 2.5, 6.5);

      if (st.hp < st.maxHp) {
        const bw = 30;
        const pct = Math.max(0, st.hp / st.maxHp);
        ctx.fillStyle = 'rgba(12, 16, 18, 0.78)';
        ctx.fillRect(-bw * 0.5, 12, bw, 4);
        ctx.fillStyle = '#83d475';
        ctx.fillRect(-bw * 0.5 + 1, 13, (bw - 2) * pct, 2);
      }
    }

    ctx.restore();
  }

  _drawPlayer(ctx, p, t, profile) {
    ctx.save();
    ctx.translate(p.x, p.y);

    // Shadow
    ctx.fillStyle = 'rgba(8, 14, 10, 0.36)';
    ctx.beginPath();
    ctx.ellipse(profile.shadowX * 0.35, 9, 13, 7.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Warmth heal aura when near campfire
    if (p.warmthActive) {
      ctx.strokeStyle = `rgba(255, 198, 104, ${(0.22 + Math.sin(t * 4) * 0.08).toFixed(3)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 2, 18, 0, Math.PI * 2);
      ctx.stroke();
    }

    const bob = p.moving ? Math.abs(Math.sin(p.walkCycle)) * 2.8 : Math.sin(t * 2.4) * 0.6;
    const stride = p.moving ? Math.sin(p.walkCycle) * 4.5 : 0;

    // Feet
    ctx.fillStyle = '#3a291f';
    ctx.beginPath();
    ctx.ellipse(-4.5, 7 + stride * 0.45, 3.6, 2.6, 0, 0, Math.PI * 2);
    ctx.ellipse(4.5, 7 - stride * 0.45, 3.6, 2.6, 0, 0, Math.PI * 2);
    ctx.fill();

    // Swing arc slash
    if (p.swingAnim > 0) {
      const prog = 1 - p.swingAnim;
      ctx.save();
      ctx.rotate(p.swingDir);
      ctx.strokeStyle = p.hasAxe
        ? `rgba(255, 224, 145, ${(p.swingAnim * 0.85).toFixed(3)})`
        : `rgba(235, 240, 245, ${(p.swingAnim * 0.7).toFixed(3)})`;
      ctx.lineWidth = p.hasAxe ? 5 : 3.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(4, 0, p.hasAxe ? 33 : 26, -0.9 + prog * 0.5, 0.9 + prog * 0.35);
      ctx.stroke();
      ctx.restore();
    }

    // Body / Ranger Cloak
    ctx.save();
    ctx.translate(0, -bob);
    const cloakGrad = ctx.createLinearGradient(-10, -12, 10, 10);
    cloakGrad.addColorStop(0, p.hurtFlash > 0.2 ? '#e66c6c' : '#c76832');
    cloakGrad.addColorStop(1, p.hurtFlash > 0.2 ? '#a83333' : '#7b3c1c');
    ctx.fillStyle = cloakGrad;
    ctx.beginPath();
    ctx.ellipse(0, 1, 11.5, 11, 0, 0, Math.PI * 2);
    ctx.fill();

    // Cloak collar trim
    ctx.strokeStyle = '#e5b378';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, -2, 8.2, 0.2, Math.PI - 0.2);
    ctx.stroke();

    // Directional head & hands
    const fx = Math.cos(p.facing);
    const fy = Math.sin(p.facing);

    // Off-hand (holds torch if active)
    const perpX = -fy;
    const perpY = fx;
    const offX = fx * 5 + perpX * 10;
    const offY = fy * 5 + perpY * 10 - 1;
    if (p.torchFuel > 0) {
      ctx.strokeStyle = '#6b4528';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(offX, offY + 3);
      ctx.lineTo(offX + fx * 6, offY + fy * 6 - 5);
      ctx.stroke();
      const tx = offX + fx * 6;
      const ty = offY + fy * 6 - 7;
      ctx.fillStyle = '#ff8f28';
      ctx.beginPath();
      ctx.arc(tx, ty, 4.5 + Math.sin(t * 18) * 0.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff0a8';
      ctx.beginPath();
      ctx.arc(tx, ty - 0.6, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Main-hand + Stone Axe
    const swingOffset = p.swingAnim > 0 ? Math.sin(p.swingAnim * Math.PI) * 1.15 : 0;
    const handAng = p.facing - 0.45 + swingOffset;
    const hx = Math.cos(handAng) * 12;
    const hy = Math.sin(handAng) * 12 - 1;

    if (p.hasAxe) {
      ctx.save();
      ctx.translate(hx, hy);
      ctx.rotate(handAng + 0.55);
      // Wooden handle
      ctx.strokeStyle = '#7e5430';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-4, 0);
      ctx.lineTo(14, 0);
      ctx.stroke();
      // Stone axe blade
      ctx.fillStyle = '#b9c6d4';
      ctx.beginPath();
      ctx.moveTo(8, -1);
      ctx.lineTo(14, -7.5);
      ctx.lineTo(16.5, 0);
      ctx.lineTo(14, 5.5);
      ctx.lineTo(8, 1.5);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#505c68';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }

    // Hand
    ctx.fillStyle = '#edc9a6';
    ctx.beginPath();
    ctx.arc(hx, hy, 3.2, 0, Math.PI * 2);
    ctx.fill();

    // Head / Hood
    ctx.fillStyle = '#334d36';
    ctx.beginPath();
    ctx.arc(0, -6.5, 8.2, 0, Math.PI * 2);
    ctx.fill();

    // Face peeking toward facing direction
    ctx.fillStyle = '#f2cfb0';
    ctx.beginPath();
    ctx.arc(fx * 3.1, -6.2 + fy * 2.2, 4.6, 0, Math.PI * 2);
    ctx.fill();

    // Eyes
    ctx.fillStyle = '#201a16';
    ctx.beginPath();
    ctx.arc(fx * 4.7 + perpX * 1.7, -6.5 + fy * 2.8 + perpY * 1.1, 1.05, 0, Math.PI * 2);
    ctx.arc(fx * 4.7 - perpX * 1.7, -6.5 + fy * 2.8 - perpY * 1.1, 1.05, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
    ctx.restore();
  }

  _drawGloomhound(ctx, gh, t) {
    ctx.save();
    ctx.translate(gh.x, gh.y);

    // Shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.beginPath();
    ctx.ellipse(0, 9, 17, 9, 0, 0, Math.PI * 2);
    ctx.fill();

    const fx = Math.cos(gh.facing);
    const fy = Math.sin(gh.facing);
    const bob = Math.abs(Math.sin(gh.runCycle)) * 3.2;

    ctx.save();
    ctx.translate(0, -bob);
    ctx.rotate(gh.facing);

    // Dark smoky aura
    ctx.fillStyle = 'rgba(20, 14, 34, 0.55)';
    ctx.beginPath();
    ctx.ellipse(-3, 0, 19, 13, 0, 0, Math.PI * 2);
    ctx.fill();

    // Tail wisps
    ctx.strokeStyle = '#1b1528';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-13, 0);
    ctx.quadraticCurveTo(-20, Math.sin(t * 10 + gh.id) * 6, -24, Math.cos(t * 8 + gh.id) * 4);
    ctx.stroke();

    // Muscular dark body
    ctx.fillStyle = gh.hitFlash > 0.2 ? '#9a6aa6' : '#181322';
    ctx.beginPath();
    ctx.ellipse(0, 0, 15, 9.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Jagged fur mane spikes
    ctx.fillStyle = gh.hitFlash > 0.2 ? '#c49cd0' : '#2a203b';
    ctx.beginPath();
    ctx.moveTo(-10, -7);
    ctx.lineTo(-4, -12);
    ctx.lineTo(1, -7);
    ctx.lineTo(6, -11);
    ctx.lineTo(10, -5);
    ctx.lineTo(10, 5);
    ctx.lineTo(6, 11);
    ctx.lineTo(1, 7);
    ctx.lineTo(-4, 12);
    ctx.lineTo(-10, 7);
    ctx.closePath();
    ctx.fill();

    // Head & pointed ears
    ctx.fillStyle = gh.hitFlash > 0.2 ? '#b48ac0' : '#140f1e';
    ctx.beginPath();
    ctx.ellipse(12, 0, 8.5, 6.8, 0, 0, Math.PI * 2);
    ctx.fill();

    // Pointed ears
    ctx.beginPath();
    ctx.moveTo(8, -5);
    ctx.lineTo(5, -12);
    ctx.lineTo(13, -6);
    ctx.moveTo(8, 5);
    ctx.lineTo(5, 12);
    ctx.lineTo(13, 6);
    ctx.fill();

    // Snout
    ctx.fillStyle = '#0d0914';
    ctx.beginPath();
    ctx.ellipse(18, 0, 4.5, 3.2, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    // Subtle HP bar when damaged
    if (gh.hp < gh.maxHp) {
      const bw = 28;
      ctx.fillStyle = 'rgba(0,0,0,0.75)';
      ctx.fillRect(-bw * 0.5, -22, bw, 4);
      ctx.fillStyle = '#e84a5f';
      ctx.fillRect(-bw * 0.5 + 1, -21, (bw - 2) * Math.max(0, gh.hp / gh.maxHp), 2);
    }

    // Store eye anchor slightly forward
    gh._eyeX = gh.x + fx * 14;
    gh._eyeY = gh.y - bob + fy * 14;

    ctx.restore();
  }

  _drawGloomhoundEyes(ctx, gh, t) {
    const fx = Math.cos(gh.facing);
    const fy = Math.sin(gh.facing);
    const px = -fy;
    const py = fx;
    const bob = Math.abs(Math.sin(gh.runCycle)) * 3.2;
    const cx = gh.x + fx * 13.5;
    const cy = gh.y - bob + fy * 13.5;
    const pulse = 0.85 + Math.sin(t * 7 + gh.id) * 0.15;

    ctx.save();
    for (const side of [-1, 1]) {
      const ex = cx + px * 3.1 * side;
      const ey = cy + py * 3.1 * side;
      const grad = ctx.createRadialGradient(ex, ey, 0.5, ex, ey, 9.5);
      grad.addColorStop(0, `rgba(255, 92, 62, ${(0.88 * pulse).toFixed(3)})`);
      grad.addColorStop(0.45, `rgba(255, 58, 42, ${(0.34 * pulse).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(255, 40, 20, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(ex, ey, 9.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffe29c';
      ctx.beginPath();
      ctx.arc(ex, ey, 2.0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawRabbit(ctx, r, t) {
    const hop = r.hopping ? Math.abs(Math.sin(r.hopPhase)) * 5.5 : 0;
    ctx.save();
    ctx.translate(r.x, r.y);
    ctx.fillStyle = 'rgba(10, 18, 12, 0.24)';
    ctx.beginPath();
    ctx.ellipse(0, 4, 7.5, 4.2, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(0, -hop);
    ctx.rotate(r.facing);

    // Tail puff
    ctx.fillStyle = '#f8f5ef';
    ctx.beginPath();
    ctx.arc(-6.5, 0, 2.8, 0, Math.PI * 2);
    ctx.fill();

    // Body
    ctx.fillStyle = '#d6c8b6';
    ctx.beginPath();
    ctx.ellipse(0, 0, 7, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Head
    ctx.fillStyle = '#e3d7c7';
    ctx.beginPath();
    ctx.arc(5.5, 0, 4.1, 0, Math.PI * 2);
    ctx.fill();

    // Ears
    const earWiggle = Math.sin(t * 5 + r.id) * 0.15;
    ctx.fillStyle = '#cdbca7';
    ctx.beginPath();
    ctx.ellipse(3.5, -3.5, 3.8, 1.5, -0.6 + earWiggle, 0, Math.PI * 2);
    ctx.ellipse(3.5, 3.5, 3.8, 1.5, 0.6 - earWiggle, 0, Math.PI * 2);
    ctx.fill();

    // Eye
    ctx.fillStyle = '#1f1814';
    ctx.beginPath();
    ctx.arc(7.4, -1.4, 0.9, 0, Math.PI * 2);
    ctx.arc(7.4, 1.4, 0.9, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  _drawBuildPreview(ctx, game) {
    const pos = game.getBuildCursorWorld();
    const valid = game.canPlaceStructureAt(game.buildMode, pos.x, pos.y);
    ctx.save();
    ctx.translate(pos.x, pos.y);

    if (game.buildMode === STRUCTURE.CAMPFIRE) {
      ctx.strokeStyle = valid ? 'rgba(255, 198, 102, 0.42)' : 'rgba(235, 86, 86, 0.35)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([7, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, CAMPFIRE_CFG.lightRadius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.fillStyle = valid ? 'rgba(116, 228, 146, 0.30)' : 'rgba(235, 82, 82, 0.32)';
    ctx.strokeStyle = valid ? '#89f0a4' : '#f27272';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, game.buildMode === STRUCTURE.CAMPFIRE ? 18 : 19, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.globalAlpha = 0.68;
    const dummy = {
      id: 0,
      type: game.buildMode,
      x: 0,
      y: 0,
      hp: 100,
      maxHp: 100,
      flickerPhase: 0,
      hitFlash: 0,
      shake: 0,
    };
    this._drawStructure(ctx, dummy, game.elapsed, { shadowX: 4, shadowY: 4 });
    ctx.restore();
  }

  _drawParticles(ctx, particles) {
    for (const p of particles) {
      const a = Math.max(0, Math.min(1, p.life / p.maxLife));
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      if (p.shape === 'leaf') {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.life * 6);
        ctx.beginPath();
        ctx.ellipse(0, 0, p.size * 1.25, p.size * 0.6, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.shape === 'chip') {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.life * 9);
        ctx.fillRect(-p.size * 0.6, -p.size * 0.35, p.size * 1.2, p.size * 0.7);
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (p.glow ? 0.8 + a * 0.5 : 1), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  _drawFireflies(ctx, t, darkness, camX, camY, vw, vh) {
    ctx.save();
    const baseA = Math.min(1, (darkness - 0.15) * 1.5);
    for (const f of this.fireflies) {
      const fx = f.x + Math.cos(t * f.speed + f.phase) * f.orbit;
      const fy = f.y + Math.sin(t * f.speed * 1.3 + f.phase) * f.orbit * 0.7;
      if (fx < camX - 20 || fx > camX + vw + 20 || fy < camY - 20 || fy > camY + vh + 20) continue;
      const pulse = 0.35 + 0.65 * Math.max(0, Math.sin(t * 2.6 + f.phase));
      ctx.fillStyle = `rgba(210, 245, 130, ${(baseA * pulse * 0.85).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(fx, fy, 2.1, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawLighting(ctx, game, profile, camX, camY, vw, vh) {
    // Dawn/dusk atmospheric color tint
    if (profile.tint.a > 0.005) {
      ctx.fillStyle = `rgba(${profile.tint.r}, ${profile.tint.g}, ${profile.tint.b}, ${profile.tint.a.toFixed(3)})`;
      ctx.fillRect(0, 0, vw, vh);
    }

    if (profile.darkness <= 0.01) return;

    if (this.lightCanvas.width !== vw || this.lightCanvas.height !== vh) {
      this.lightCanvas.width = vw;
      this.lightCanvas.height = vh;
    }
    const lctx = this.lightCtx;
    lctx.clearRect(0, 0, vw, vh);
    lctx.globalCompositeOperation = 'source-over';
    lctx.fillStyle = `rgba(7, 11, 28, ${profile.darkness.toFixed(3)})`;
    lctx.fillRect(0, 0, vw, vh);

    // Subtle twinkling starlight motes in the night veil
    if (profile.starAlpha > 0.05) {
      for (const s of this.stars) {
        const tw = 0.35 + 0.65 * Math.sin(game.elapsed * s.speed + s.phase);
        lctx.fillStyle = `rgba(220, 232, 255, ${(profile.starAlpha * tw * 0.62).toFixed(3)})`;
        lctx.beginPath();
        lctx.arc(s.u * vw, s.v * vh, s.r, 0, Math.PI * 2);
        lctx.fill();
      }
    }

    // Punch light holes using destination-out
    lctx.globalCompositeOperation = 'destination-out';

    const punchLight = (sx, sy, radius, strength = 1) => {
      const g = lctx.createRadialGradient(sx, sy, radius * 0.08, sx, sy, radius);
      g.addColorStop(0, `rgba(0,0,0,${strength})`);
      g.addColorStop(0.55, `rgba(0,0,0,${(strength * 0.72).toFixed(3)})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      lctx.fillStyle = g;
      lctx.beginPath();
      lctx.arc(sx, sy, radius, 0, Math.PI * 2);
      lctx.fill();
    };

    // Subtle player night vision halo
    const px = game.player.x - camX;
    const py = game.player.y - camY;
    punchLight(px, py, 76, 0.45);

    // Carried torch cutout
    if (game.player.torchFuel > 0) {
      const flick = 1 + Math.sin(game.elapsed * 13) * 0.04;
      punchLight(px, py, 168 * flick, 0.96);
    }

    // Campfire cutouts
    for (const st of game.structures) {
      if (st.type !== STRUCTURE.CAMPFIRE) continue;
      const sx = st.x - camX;
      const sy = st.y - camY;
      if (sx < -280 || sx > vw + 280 || sy < -280 || sy > vh + 280) continue;
      const flick = 1 + Math.sin(game.elapsed * 10.5 + st.flickerPhase) * 0.05;
      punchLight(sx, sy, CAMPFIRE_CFG.lightRadius * 1.12 * flick, 0.99);
    }

    lctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(this.lightCanvas, 0, 0);

    // Warm additive firelight bloom over lit campfires & torch at night
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const addBloom = (sx, sy, radius, alpha) => {
      const g = ctx.createRadialGradient(sx, sy, 4, sx, sy, radius);
      g.addColorStop(0, `rgba(255, 194, 96, ${alpha.toFixed(3)})`);
      g.addColorStop(0.5, `rgba(255, 128, 42, ${(alpha * 0.42).toFixed(3)})`);
      g.addColorStop(1, 'rgba(255, 100, 20, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(sx, sy, radius, 0, Math.PI * 2);
      ctx.fill();
    };

    if (game.player.torchFuel > 0) {
      addBloom(px, py, 150, 0.24 * profile.darkness);
    }
    for (const st of game.structures) {
      if (st.type !== STRUCTURE.CAMPFIRE) continue;
      const sx = st.x - camX;
      const sy = st.y - camY;
      if (sx < -260 || sx > vw + 260 || sy < -260 || sy > vh + 260) continue;
      addBloom(sx, sy, CAMPFIRE_CFG.lightRadius * 0.95, 0.34 * profile.darkness);
    }
    ctx.restore();
  }

  _drawFloatingTexts(ctx, texts) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const ft of texts) {
      const a = Math.min(1, (ft.life / ft.maxLife) * 1.5);
      ctx.globalAlpha = a;
      ctx.font = `700 ${ft.size}px system-ui, -apple-system, sans-serif`;
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(12, 14, 18, 0.85)';
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.restore();
  }

  _drawDawnBanner(ctx, banner, vw) {
    ctx.save();
    ctx.globalAlpha = banner.alpha;
    const cx = vw * 0.5;
    const cy = 96;
    const grad = ctx.createLinearGradient(cx - 210, cy, cx + 210, cy);
    grad.addColorStop(0, 'rgba(18, 22, 30, 0)');
    grad.addColorStop(0.22, 'rgba(18, 22, 30, 0.72)');
    grad.addColorStop(0.78, 'rgba(18, 22, 30, 0.72)');
    grad.addColorStop(1, 'rgba(18, 22, 30, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(cx - 210, cy - 28, 420, 56);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 22px Georgia, serif';
    ctx.fillStyle = '#f8d288';
    ctx.fillText(banner.title, cx, cy - 6);
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.fillStyle = '#d4ccb8';
    ctx.fillText(banner.subtitle, cx, cy + 14);
    ctx.restore();
  }

  _drawDayPollen(ctx, t, camX, camY, vw, vh) {
    ctx.save();
    for (const f of this.fireflies) {
      const fx = f.x + Math.sin(t * 0.45 + f.phase) * f.orbit * 1.1;
      const fy = f.y + Math.cos(t * 0.35 + f.phase) * f.orbit * 0.65;
      if (fx < camX - 20 || fx > camX + vw + 20 || fy < camY - 20 || fy > camY + vh + 20) continue;
      const pulse = 0.28 + 0.35 * Math.max(0, Math.sin(t * 1.4 + f.phase));
      ctx.fillStyle = `rgba(255, 248, 196, ${pulse.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(fx, fy, 1.7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawMinimap(ctx, game, vw, profile) {
    const mw = 156;
    const mh = 117;
    const x = vw - mw - 16;
    const y = 16;

    ctx.save();
    // Card background
    ctx.fillStyle = 'rgba(13, 18, 22, 0.84)';
    ctx.strokeStyle = 'rgba(225, 198, 148, 0.38)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x - 5, y - 5, mw + 10, mh + 24, 10);
    ctx.fill();
    ctx.stroke();

    // Terrain image
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, mw, mh, 6);
    ctx.clip();
    if (this.minimapTerrain) {
      ctx.drawImage(this.minimapTerrain, x, y, mw, mh);
    }

    // Subtle night veil on minimap
    if (profile.darkness > 0.1) {
      ctx.fillStyle = `rgba(8, 12, 26, ${(profile.darkness * 0.46).toFixed(3)})`;
      ctx.fillRect(x, y, mw, mh);
    }

    const sx = mw / WORLD_W;
    const sy = mh / WORLD_H;

    // Trees faint canopy dots
    ctx.fillStyle = 'rgba(18, 42, 20, 0.52)';
    for (const res of game.world.resources) {
      if (res.depleted || res.type !== RESOURCE.TREE) continue;
      ctx.fillRect(x + res.x * sx - 0.8, y + res.y * sy - 0.8, 1.8, 1.8);
    }

    // Campfire warm radii & markers
    for (const st of game.structures) {
      const mx = x + st.x * sx;
      const my = y + st.y * sy;
      if (st.type === STRUCTURE.CAMPFIRE) {
        ctx.fillStyle = 'rgba(255, 166, 62, 0.34)';
        ctx.beginPath();
        ctx.arc(mx, my, CAMPFIRE_CFG.lightRadius * sx, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 206, 118, 0.55)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = '#ffbe55';
        ctx.beginPath();
        ctx.arc(mx, my, 3, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = '#d4a66e';
        ctx.fillRect(mx - 1.6, my - 1.6, 3.2, 3.2);
      }
    }

    // Camera viewport frame rectangle on minimap
    ctx.strokeStyle = 'rgba(245, 232, 198, 0.36)';
    ctx.lineWidth = 1;
    ctx.strokeRect(
      x + game.camera.x * sx,
      y + game.camera.y * sy,
      game.viewW * sx,
      game.viewH * sy
    );

    // Gloomhounds pulsing crimson threat blips
    const threatPulse = 4.2 + Math.sin(game.elapsed * 7) * 1.4;
    for (const gh of game.gloomhounds) {
      const mx = x + gh.x * sx;
      const my = y + gh.y * sy;
      ctx.strokeStyle = 'rgba(255, 75, 92, 0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(mx, my, threatPulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#ff4b5c';
      ctx.beginPath();
      ctx.arc(mx, my, 2.7, 0, Math.PI * 2);
      ctx.fill();
    }

    // Player marker + facing pip
    const pmx = x + game.player.x * sx;
    const pmy = y + game.player.y * sy;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(pmx, pmy, 3.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffcb6b';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(pmx, pmy);
    ctx.lineTo(pmx + Math.cos(game.player.facing) * 6.5, pmy + Math.sin(game.player.facing) * 6.5);
    ctx.stroke();

    // Subtle North compass pip
    ctx.font = '700 8px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(235, 224, 196, 0.72)';
    ctx.textAlign = 'center';
    ctx.fillText('N', x + mw * 0.5, y + 9);

    ctx.restore();

    // Minimap caption
    ctx.font = '600 10px system-ui, sans-serif';
    ctx.fillStyle = '#c8c0ac';
    ctx.textAlign = 'left';
    ctx.fillText('VALE MAP', x + 2, y + mh + 12);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#e8c47a';
    ctx.fillText(`SCORE ${game.getScore()}`, x + mw - 2, y + mh + 12);
    ctx.restore();
  }
}
