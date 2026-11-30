// Player, Gloomhounds, Rabbits, Structures, Particles, and Floating Texts.

import {
  WORLD_W,
  WORLD_H,
  PLAYER_CFG,
  CAMPFIRE_CFG,
  WALL_CFG,
  RESOURCE,
  STRUCTURE,
} from './constants.js';

export function createPlayer(x, y) {
  return {
    x,
    y,
    vx: 0,
    vy: 0,
    radius: PLAYER_CFG.radius,
    facing: 0,
    walkCycle: 0,
    moving: false,
    sprinting: false,
    hp: PLAYER_CFG.maxHp,
    maxHp: PLAYER_CFG.maxHp,
    hunger: PLAYER_CFG.maxHunger,
    maxHunger: PLAYER_CFG.maxHunger,
    stamina: PLAYER_CFG.maxStamina,
    maxStamina: PLAYER_CFG.maxStamina,
    hasAxe: false,
    torchFuel: 0,
    swingTimer: 0,
    swingAnim: 0,
    swingDir: 0,
    hurtFlash: 0,
    warmthActive: false,
    inventory: {
      wood: 0,
      stone: 0,
      berries: 0,
      fiber: 0,
    },
  };
}

export function createStructure(id, type, x, y) {
  if (type === STRUCTURE.CAMPFIRE) {
    return {
      id,
      type,
      x,
      y,
      radius: CAMPFIRE_CFG.radius,
      hp: 100,
      maxHp: 100,
      flickerPhase: (id * 1.7) % 6.28,
      emberTimer: 0,
    };
  }
  return {
    id,
    type: STRUCTURE.WALL,
    x,
    y,
    radius: WALL_CFG.radius,
    hp: WALL_CFG.maxHp,
    maxHp: WALL_CFG.maxHp,
    hitFlash: 0,
    shake: 0,
  };
}

export function createGloomhound(id, x, y, day = 1) {
  const hp = 56 + Math.min(60, (day - 1) * 14);
  return {
    id,
    x,
    y,
    vx: 0,
    vy: 0,
    radius: 15,
    facing: 0,
    hp,
    maxHp: hp,
    speed: 108 + Math.min(36, (day - 1) * 6),
    attackCooldown: 0,
    hitFlash: 0,
    runCycle: (id * 1.3) % 6.28,
    fleeingDawn: false,
    wispTimer: 0,
    lungeTimer: 0,
  };
}

export function createRabbit(id, x, y, rng) {
  return {
    id,
    x,
    y,
    vx: 0,
    vy: 0,
    radius: 8,
    facing: rng.range(0, Math.PI * 2),
    hopPhase: rng.range(0, Math.PI * 2),
    stateTimer: rng.range(0.8, 2.4),
    hopping: false,
    fleeing: false,
  };
}

export function pushOutOfCircle(ent, cx, cy, cr) {
  const dx = ent.x - cx;
  const dy = ent.y - cy;
  const minDist = ent.radius + cr;
  const distSq = dx * dx + dy * dy;
  if (distSq < minDist * minDist && distSq > 0.0001) {
    const dist = Math.sqrt(distSq);
    const push = minDist - dist;
    ent.x += (dx / dist) * push;
    ent.y += (dy / dist) * push;
    return true;
  }
  return false;
}

export function moveWithCollisions(ent, dx, dy, world, structures, blockWalls = true) {
  const nextX = Math.max(26, Math.min(WORLD_W - 26, ent.x + dx));
  const nextY = Math.max(26, Math.min(WORLD_H - 26, ent.y + dy));

  // Separate axis water checks so sliding along shoreline feels smooth.
  if (!world.isWaterAtWorld(nextX, ent.y)) {
    ent.x = nextX;
  }
  if (!world.isWaterAtWorld(ent.x, nextY)) {
    ent.y = nextY;
  }

  // Collide with solid resources (trees and rocks; bushes are walkable softly)
  for (const res of world.resources) {
    if (res.depleted || res.type === RESOURCE.BUSH) continue;
    const colR = res.type === RESOURCE.TREE ? res.radius * 0.62 : res.radius * 0.85;
    pushOutOfCircle(ent, res.x, res.y, colR);
  }

  // Collide with structures
  let hitWall = null;
  for (const st of structures) {
    if (st.type === STRUCTURE.WALL && !blockWalls) continue;
    const colR = st.type === STRUCTURE.CAMPFIRE ? st.radius * 0.72 : st.radius * 0.92;
    if (pushOutOfCircle(ent, st.x, st.y, colR) && st.type === STRUCTURE.WALL) {
      hitWall = st;
    }
  }

  // Keep inside world bounds after pushes
  ent.x = Math.max(24, Math.min(WORLD_W - 24, ent.x));
  ent.y = Math.max(24, Math.min(WORLD_H - 24, ent.y));
  return hitWall;
}

export function spawnParticles(particles, x, y, count, opts, rng) {
  for (let i = 0; i < count; i++) {
    const ang = opts.angle !== undefined
      ? opts.angle + rng.range(-(opts.spread ?? 1.2), opts.spread ?? 1.2)
      : rng.range(0, Math.PI * 2);
    const spd = rng.range(opts.speedMin ?? 25, opts.speedMax ?? 100);
    particles.push({
      x: x + rng.range(-(opts.jitter ?? 4), opts.jitter ?? 4),
      y: y + rng.range(-(opts.jitter ?? 4), opts.jitter ?? 4),
      vx: Math.cos(ang) * spd + (opts.vxBias ?? 0),
      vy: Math.sin(ang) * spd + (opts.vyBias ?? 0),
      size: rng.range(opts.sizeMin ?? 2.2, opts.sizeMax ?? 5),
      color: Array.isArray(opts.color) ? rng.pick(opts.color) : opts.color,
      life: rng.range(opts.lifeMin ?? 0.35, opts.lifeMax ?? 0.85),
      maxLife: 1,
      gravity: opts.gravity ?? 0,
      drag: opts.drag ?? 3.2,
      shape: opts.shape ?? 'circle',
      glow: Boolean(opts.glow),
    });
    particles[particles.length - 1].maxLife = particles[particles.length - 1].life;
  }
}

export function spawnFloatingText(texts, x, y, text, color = '#f8f0dc', size = 14) {
  texts.push({
    x,
    y,
    vy: -36,
    text,
    color,
    size,
    life: 1.15,
    maxLife: 1.15,
  });
}

export function updateParticlesAndTexts(particles, texts, dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      particles.splice(i, 1);
      continue;
    }
    const damp = Math.max(0, 1 - p.drag * dt);
    p.vx *= damp;
    p.vy = p.vy * damp + p.gravity * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
  }

  for (let i = texts.length - 1; i >= 0; i--) {
    const ft = texts[i];
    ft.life -= dt;
    if (ft.life <= 0) {
      texts.splice(i, 1);
      continue;
    }
    ft.y += ft.vy * dt;
    ft.vy *= Math.max(0, 1 - 1.8 * dt);
  }
}
