// Main simulation controller for Emberfall Vale: survival stats, crafting/building,
// day/night cycle, Gloomhound & rabbit AI, input, and deterministic screenshot staging.

import {
  WORLD_W,
  WORLD_H,
  DAY_LENGTH,
  START_TIME_OF_DAY,
  PLAYER_CFG,
  CAMPFIRE_CFG,
  RESOURCE,
  STRUCTURE,
  RECIPES,
  DEFAULT_SEED,
} from './constants.js';
import { RNG, hashSeed } from './rng.js';
import { World } from './world.js';
import { SoundEngine } from './audio.js';
import { getDaylightProfile } from './renderer.js';
import {
  createPlayer,
  createStructure,
  createGloomhound,
  createRabbit,
  moveWithCollisions,
  spawnParticles,
  spawnFloatingText,
  updateParticlesAndTexts,
} from './entities.js';

export class Game {
  constructor(renderer, opts = {}) {
    this.renderer = renderer;
    this.sound = new SoundEngine();
    this.baseSeed = opts.seed ?? DEFAULT_SEED;
    this.shotMode = opts.shot ?? null;
    this.shotFrozen = false;

    this.keys = new Set();
    this.mouse = { x: 640, y: 360, down: false };
    this.viewW = 1280;
    this.viewH = 720;

    this.state = 'title'; // 'title' | 'playing' | 'paused' | 'gameover'
    this.craftPanelOpen = true;
    this.buildMode = null; // null | STRUCTURE.CAMPFIRE | STRUCTURE.WALL
    this.selectedHotbar = null; // 'axe' | 'campfire' | 'wall' | 'torch' | null

    this._initRun(this.baseSeed, true);

    if (this.shotMode) {
      this._setupShot(this.shotMode);
    }
  }

  _initRun(seed, isTitle = false) {
    this.seed = hashSeed(seed);
    this.rng = new RNG(this.seed + 1337);
    this.world = new World(this.seed);
    this.renderer.bakeWorld(this.world);

    this.player = createPlayer(this.world.spawnPoint.x, this.world.spawnPoint.y);
    this.structures = [];
    this.gloomhounds = [];
    this.rabbits = [];
    this.particles = [];
    this.floatingTexts = [];
    this.nextEntityId = 1;

    this.day = 1;
    this.timeOfDay = START_TIME_OF_DAY;
    this.prevTimeOfDay = START_TIME_OF_DAY;
    this.elapsed = 0;
    this.resourcesGathered = 0;
    this.houndsDefeated = 0;
    this.structuresBuilt = 0;
    this.houndSpawnTimer = 4;
    this.rabbitSpawnTimer = 2;
    this.healTextTimer = 0;
    this.shake = 0;
    this.shakeOffset = { x: 0, y: 0 };
    this.dawnBanner = { alpha: 0, timer: 0, title: '', subtitle: '' };

    this.buildMode = null;
    this.selectedHotbar = null;
    this.craftPanelOpen = true;
    this.state = isTitle ? 'title' : 'playing';

    this.camera = {
      x: Math.max(0, Math.min(WORLD_W - this.viewW, this.player.x - this.viewW * 0.5)),
      y: Math.max(0, Math.min(WORLD_H - this.viewH, this.player.y - this.viewH * 0.5)),
    };

    // Spawn initial daytime rabbits
    for (let i = 0; i < 6; i++) {
      this._spawnRabbit(true);
    }

    if (isTitle) {
      // Cozy backdrop campfire in clearing on title screen
      this.timeOfDay = 0.785;
      this.structures.push(
        createStructure(this.nextEntityId++, STRUCTURE.CAMPFIRE, this.player.x + 62, this.player.y + 18)
      );
      this.structures.push(
        createStructure(this.nextEntityId++, STRUCTURE.WALL, this.player.x - 52, this.player.y - 36)
      );
      this.structures.push(
        createStructure(this.nextEntityId++, STRUCTURE.WALL, this.player.x - 16, this.player.y - 54)
      );
    } else {
      this._triggerDawnBanner(1);
    }
  }

  startNewGame() {
    this.shotFrozen = false;
    this.sound.unlock();
    this._initRun(this.baseSeed, false);
    this.sound.playDawn();
  }

  restart() {
    this.shotFrozen = false;
    this.sound.unlock();
    this._initRun(this.baseSeed, false);
    this.sound.playDawn();
  }

  togglePause() {
    if (this.state === 'playing') {
      if (this.buildMode) {
        this.cancelBuild();
        return;
      }
      this.state = 'paused';
    } else if (this.state === 'paused') {
      this.state = 'playing';
    }
  }

  toggleCraftPanel() {
    this.craftPanelOpen = !this.craftPanelOpen;
  }

  cancelBuild() {
    this.buildMode = null;
    this.selectedHotbar = null;
  }

  resize(w, h) {
    this.viewW = w;
    this.viewH = h;
    this._clampCamera();
  }

  _clampCamera() {
    this.camera.x = Math.max(0, Math.min(Math.max(0, WORLD_W - this.viewW), this.camera.x));
    this.camera.y = Math.max(0, Math.min(Math.max(0, WORLD_H - this.viewH), this.camera.y));
  }

  getScore() {
    return (this.day - 1) * 100 + this.resourcesGathered * 10 + this.houndsDefeated * 50;
  }

  getClockText() {
    const totalMinutes = Math.floor(this.timeOfDay * 24 * 60);
    const hh = String(Math.floor(totalMinutes / 60) % 24).padStart(2, '0');
    const mm = String(totalMinutes % 60).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  canAfford(cost) {
    for (const [k, v] of Object.entries(cost)) {
      if ((this.player.inventory[k] ?? 0) < v) return false;
    }
    return true;
  }

  _spend(cost) {
    for (const [k, v] of Object.entries(cost)) {
      this.player.inventory[k] = Math.max(0, (this.player.inventory[k] ?? 0) - v);
    }
  }

  selectRecipe(recipeId) {
    if (this.state !== 'playing') return;
    const recipe = RECIPES.find((r) => r.id === recipeId);
    if (!recipe) return;

    if (recipe.id === 'axe') {
      if (this.player.hasAxe) {
        spawnFloatingText(this.floatingTexts, this.player.x, this.player.y - 26, 'Stone Axe Equipped', '#f4d98c', 13);
        this.selectedHotbar = 'axe';
        this.buildMode = null;
        return;
      }
      if (!this.canAfford(recipe.cost)) {
        spawnFloatingText(this.floatingTexts, this.player.x, this.player.y - 26, 'Need 3 Wood, 2 Stone', '#f28b82', 13);
        return;
      }
      this._spend(recipe.cost);
      this.player.hasAxe = true;
      this.selectedHotbar = 'axe';
      this.buildMode = null;
      this.sound.playCraft();
      spawnParticles(this.particles, this.player.x, this.player.y - 8, 12, {
        color: ['#ffe38a', '#c9d6e2', '#f29f4b'],
        speedMin: 35,
        speedMax: 110,
        sizeMin: 2,
        sizeMax: 4,
      }, this.rng);
      spawnFloatingText(this.floatingTexts, this.player.x, this.player.y - 28, 'Crafted Stone Axe!', '#ffe082', 15);
      return;
    }

    if (recipe.id === 'torch') {
      if (!this.canAfford(recipe.cost)) {
        spawnFloatingText(this.floatingTexts, this.player.x, this.player.y - 26, 'Need 2 Wood, 1 Fiber', '#f28b82', 13);
        return;
      }
      this._spend(recipe.cost);
      this.player.torchFuel = PLAYER_CFG.torchDuration;
      this.selectedHotbar = 'torch';
      this.buildMode = null;
      this.sound.playCraft();
      spawnParticles(this.particles, this.player.x, this.player.y - 10, 14, {
        color: ['#ff9c38', '#ffe484', '#ff6420'],
        speedMin: 30,
        speedMax: 95,
        sizeMin: 2,
        sizeMax: 4.5,
        glow: true,
      }, this.rng);
      spawnFloatingText(this.floatingTexts, this.player.x, this.player.y - 28, 'Lit Torch!', '#ffd573', 15);
      return;
    }

    // Placement recipes: campfire / wall
    if (this.buildMode === recipe.structure) {
      this.cancelBuild();
      return;
    }
    this.buildMode = recipe.structure;
    this.selectedHotbar = recipe.id;
  }

  getBuildCursorWorld() {
    const rawX = this.camera.x + this.mouse.x;
    const rawY = this.camera.y + this.mouse.y;
    const dx = rawX - this.player.x;
    const dy = rawY - this.player.y;
    const dist = Math.hypot(dx, dy);
    if (dist > PLAYER_CFG.buildRange && dist > 0.001) {
      const s = PLAYER_CFG.buildRange / dist;
      return { x: this.player.x + dx * s, y: this.player.y + dy * s };
    }
    return { x: rawX, y: rawY };
  }

  canPlaceStructureAt(type, wx, wy) {
    const recipe = RECIPES.find((r) => r.structure === type);
    if (!recipe || !this.canAfford(recipe.cost)) return false;
    if (wx < 45 || wy < 45 || wx > WORLD_W - 45 || wy > WORLD_H - 45) return false;
    if (this.world.isWaterAtWorld(wx, wy)) return false;
    const distToPlayer = Math.hypot(wx - this.player.x, wy - this.player.y);
    if (distToPlayer < 26 || distToPlayer > PLAYER_CFG.buildRange + 8) return false;

    const myR = type === STRUCTURE.CAMPFIRE ? CAMPFIRE_CFG.radius : 18;
    for (const st of this.structures) {
      if (Math.hypot(wx - st.x, wy - st.y) < myR + st.radius - 2) return false;
    }
    for (const res of this.world.resources) {
      if (res.depleted || res.type === RESOURCE.BUSH) continue;
      if (Math.hypot(wx - res.x, wy - res.y) < myR + res.radius * 0.85) return false;
    }
    return true;
  }

  placeStructureAt(type, wx, wy, free = false) {
    const recipe = RECIPES.find((r) => r.structure === type);
    if (!recipe) return null;
    if (!free && !this.canPlaceStructureAt(type, wx, wy)) return null;
    if (!free) this._spend(recipe.cost);

    const st = createStructure(this.nextEntityId++, type, wx, wy);
    this.structures.push(st);
    this.structuresBuilt++;
    this.sound.playPlace();

    spawnParticles(this.particles, wx, wy, 12, {
      color: type === STRUCTURE.CAMPFIRE ? ['#ff9e3d', '#ffd97a', '#9eaab8'] : ['#a87746', '#754e2c', '#d8b786'],
      speedMin: 35,
      speedMax: 105,
      sizeMin: 2.2,
      sizeMax: 4.5,
      shape: type === STRUCTURE.WALL ? 'chip' : 'circle',
    }, this.rng);
    spawnFloatingText(
      this.floatingTexts,
      wx,
      wy - 22,
      type === STRUCTURE.CAMPFIRE ? 'Campfire Lit!' : 'Wall Built',
      type === STRUCTURE.CAMPFIRE ? '#ffd275' : '#e0c092',
      14
    );

    // Stay in wall build mode if player can still afford another wall; exit for campfire
    if (type === STRUCTURE.CAMPFIRE || !this.canAfford(recipe.cost)) {
      this.cancelBuild();
    }
    return st;
  }

  eatBerry() {
    if (this.state !== 'playing') return false;
    if (this.player.inventory.berries <= 0) {
      spawnFloatingText(this.floatingTexts, this.player.x, this.player.y - 24, 'No Berries', '#f29b9b', 13);
      return false;
    }
    if (this.player.hunger >= this.player.maxHunger - 1 && this.player.hp >= this.player.maxHp - 1) {
      spawnFloatingText(this.floatingTexts, this.player.x, this.player.y - 24, 'Already Full', '#cde6c7', 13);
      return false;
    }
    this.player.inventory.berries--;
    const gain = Math.min(PLAYER_CFG.berryHungerGain, this.player.maxHunger - this.player.hunger);
    this.player.hunger = Math.min(this.player.maxHunger, this.player.hunger + PLAYER_CFG.berryHungerGain);
    this.player.hp = Math.min(this.player.maxHp, this.player.hp + PLAYER_CFG.berryHpGain);
    this.sound.playEat();
    spawnParticles(this.particles, this.player.x, this.player.y - 6, 8, {
      color: ['#e84a64', '#ff9db0', '#96dc7e'],
      speedMin: 20,
      speedMax: 65,
      sizeMin: 2,
      sizeMax: 3.5,
    }, this.rng);
    spawnFloatingText(this.floatingTexts, this.player.x, this.player.y - 26, `+${Math.round(gain || PLAYER_CFG.berryHungerGain)} Hunger`, '#9ae688', 14);
    return true;
  }

  handlePrimaryClick() {
    this.sound.unlock();
    if (this.state !== 'playing') return;
    if (this.buildMode) {
      const pos = this.getBuildCursorWorld();
      if (!this.placeStructureAt(this.buildMode, pos.x, pos.y)) {
        spawnFloatingText(this.floatingTexts, pos.x, pos.y - 16, 'Cannot place here', '#f28b82', 12);
      }
      return;
    }
    this.performAction();
  }

  handleInteractKey() {
    this.sound.unlock();
    if (this.state !== 'playing') return;
    if (this.buildMode) {
      this.handlePrimaryClick();
      return;
    }
    const acted = this.performAction();
    if (!acted && this.player.inventory.berries > 0 && this.player.hunger < this.player.maxHunger - 8) {
      this.eatBerry();
    }
  }

  performAction() {
    const p = this.player;
    if (p.swingTimer > 0) return false;
    if (p.stamina < 4) return false;

    p.swingTimer = PLAYER_CFG.swingCooldown;
    p.swingAnim = 1;
    p.swingDir = p.facing;
    p.stamina = Math.max(0, p.stamina - PLAYER_CFG.swingStamina);

    // 1. Check Gloomhounds in range first
    let bestHound = null;
    let bestHoundDist = PLAYER_CFG.interactRange + 14;
    for (const gh of this.gloomhounds) {
      const d = Math.hypot(gh.x - p.x, gh.y - p.y);
      if (d < bestHoundDist) {
        bestHoundDist = d;
        bestHound = gh;
      }
    }

    if (bestHound) {
      this._attackHound(bestHound);
      return true;
    }

    // 2. Check nearest resource in range (slightly favor resources toward aim direction)
    let bestRes = null;
    let bestScore = Infinity;
    for (const res of this.world.resources) {
      if (res.depleted) continue;
      const dx = res.x - p.x;
      const dy = res.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d > PLAYER_CFG.interactRange + res.radius * 0.65) continue;
      const angDiff = Math.abs(Math.atan2(Math.sin(Math.atan2(dy, dx) - p.facing), Math.cos(Math.atan2(dy, dx) - p.facing)));
      const score = d + angDiff * 18;
      if (score < bestScore) {
        bestScore = score;
        bestRes = res;
      }
    }

    if (bestRes) {
      this.gatherResource(bestRes);
      return true;
    }
    return false;
  }

  _attackHound(gh) {
    const p = this.player;
    const dmg = p.hasAxe ? PLAYER_CFG.axeDamage : PLAYER_CFG.bareDamage;
    gh.hp -= dmg;
    gh.hitFlash = 1;
    const ang = Math.atan2(gh.y - p.y, gh.x - p.x);
    gh.vx += Math.cos(ang) * 240;
    gh.vy += Math.sin(ang) * 240;
    this.shake = Math.max(this.shake, 3.2);
    this.sound.playHitEnemy();

    spawnParticles(this.particles, gh.x, gh.y, 10, {
      color: ['#ff7a5c', '#ffd180', '#3d284d'],
      speedMin: 50,
      speedMax: 145,
      sizeMin: 2.2,
      sizeMax: 4.5,
      glow: true,
    }, this.rng);
    spawnFloatingText(this.floatingTexts, gh.x, gh.y - 20, `-${dmg}`, '#ff9472', 14);

    if (gh.hp <= 0) {
      const idx = this.gloomhounds.indexOf(gh);
      if (idx >= 0) this.gloomhounds.splice(idx, 1);
      this.houndsDefeated++;
      this.player.inventory.fiber += 1;
      this.resourcesGathered += 1;
      spawnParticles(this.particles, gh.x, gh.y, 20, {
        color: ['#281b38', '#52346e', '#ff7b54'],
        speedMin: 40,
        speedMax: 130,
        sizeMin: 3,
        sizeMax: 6,
      }, this.rng);
      spawnFloatingText(this.floatingTexts, gh.x, gh.y - 24, '+1 Fiber (Slain!)', '#d8a6ff', 14);
    }
  }

  gatherResource(res) {
    const p = this.player;
    const power = p.hasAxe ? PLAYER_CFG.axeGatherPower : PLAYER_CFG.bareGatherPower;
    res.hp -= power;
    res.shake = 1;
    res.hitFlash = 1;

    if (res.type === RESOURCE.TREE) {
      this.sound.playChop();
      spawnParticles(this.particles, res.x, res.y - 16, 8, {
        color: ['#4e8f48', '#77b357', '#b8834d', '#6e4a2b'],
        speedMin: 35,
        speedMax: 110,
        sizeMin: 2.5,
        sizeMax: 5.5,
        shape: 'leaf',
        gravity: 55,
      }, this.rng);
      if (res.hp <= 0) {
        res.depleted = true;
        res.respawnTimer = res.respawnTime;
        const woodAmt = 2;
        p.inventory.wood += woodAmt;
        this.resourcesGathered += woodAmt;
        spawnFloatingText(this.floatingTexts, res.x, res.y - 24, `+${woodAmt} Wood`, '#e6b473', 15);
        if (this.rng.chance(0.45)) {
          p.inventory.fiber += 1;
          this.resourcesGathered += 1;
          spawnFloatingText(this.floatingTexts, res.x + 16, res.y - 42, '+1 Fiber', '#a2e082', 13);
        }
      } else {
        p.inventory.wood += 1;
        this.resourcesGathered += 1;
        spawnFloatingText(this.floatingTexts, res.x, res.y - 24, '+1 Wood', '#e6b473', 14);
      }
    } else if (res.type === RESOURCE.ROCK) {
      this.sound.playMine();
      spawnParticles(this.particles, res.x, res.y - 6, 9, {
        color: ['#b7c4d0', '#7e8b98', '#ffdf8c'],
        speedMin: 45,
        speedMax: 135,
        sizeMin: 2,
        sizeMax: 4,
        shape: 'chip',
      }, this.rng);
      if (res.hp <= 0) {
        res.depleted = true;
        res.respawnTimer = res.respawnTime;
        p.inventory.stone += 2;
        this.resourcesGathered += 2;
        spawnFloatingText(this.floatingTexts, res.x, res.y - 20, '+2 Stone', '#c6d6e6', 15);
      } else {
        p.inventory.stone += 1;
        this.resourcesGathered += 1;
        spawnFloatingText(this.floatingTexts, res.x, res.y - 20, '+1 Stone', '#c6d6e6', 14);
      }
    } else if (res.type === RESOURCE.BUSH) {
      this.sound.playRustle();
      spawnParticles(this.particles, res.x, res.y - 4, 8, {
        color: ['#3f7c3c', '#e63c58', '#ff8aa0'],
        speedMin: 25,
        speedMax: 85,
        sizeMin: 2,
        sizeMax: 4,
        shape: 'leaf',
      }, this.rng);
      if (res.hp <= 0) {
        res.depleted = true;
        res.respawnTimer = res.respawnTime;
        p.inventory.berries += 2;
        this.resourcesGathered += 2;
        spawnFloatingText(this.floatingTexts, res.x, res.y - 20, '+2 Berries', '#ff7b90', 14);
      } else {
        p.inventory.berries += 1;
        this.resourcesGathered += 1;
        spawnFloatingText(this.floatingTexts, res.x, res.y - 20, '+1 Berry', '#ff7b90', 13);
      }
    }
  }

  _triggerDawnBanner(dayNum) {
    this.dawnBanner = {
      alpha: 0,
      timer: 4.2,
      title: `DAY ${dayNum} — DAWN BREAKS`,
      subtitle: dayNum === 1 ? 'Gather wood & stone. Light a campfire before nightfall.' : 'You endured the night in Emberfall Vale.',
    };
  }

  _spawnRabbit(initial = false) {
    for (let tries = 0; tries < 14; tries++) {
      const x = initial
        ? this.player.x + this.rng.range(-480, 480)
        : this.rng.range(120, WORLD_W - 120);
      const y = initial
        ? this.player.y + this.rng.range(-360, 360)
        : this.rng.range(120, WORLD_H - 120);
      if (x < 80 || y < 80 || x > WORLD_W - 80 || y > WORLD_H - 80) continue;
      if (this.world.isWaterAtWorld(x, y)) continue;
      if (Math.hypot(x - this.player.x, y - this.player.y) < 110) continue;
      this.rabbits.push(createRabbit(this.nextEntityId++, x, y, this.rng));
      return;
    }
  }

  spawnGloomhoundAt(x, y) {
    const gh = createGloomhound(this.nextEntityId++, x, y, this.day);
    gh.facing = Math.atan2(this.player.y - y, this.player.x - x);
    this.gloomhounds.push(gh);
    return gh;
  }

  _spawnEdgeGloomhound() {
    // Spawn near the outside of the player's current view or world edges
    const edge = this.rng.int(0, 3);
    let x = 60;
    let y = 60;
    if (edge === 0) {
      x = this.rng.range(60, WORLD_W - 60);
      y = 55;
    } else if (edge === 1) {
      x = this.rng.range(60, WORLD_W - 60);
      y = WORLD_H - 55;
    } else if (edge === 2) {
      x = 55;
      y = this.rng.range(60, WORLD_H - 60);
    } else {
      x = WORLD_W - 55;
      y = this.rng.range(60, WORLD_H - 60);
    }
    // Pull closer if very far from player so night encounters feel active and tense
    const dx = x - this.player.x;
    const dy = y - this.player.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 640) {
      const s = 560 / dist;
      const nx = Math.max(55, Math.min(WORLD_W - 55, this.player.x + dx * s));
      const ny = Math.max(55, Math.min(WORLD_H - 55, this.player.y + dy * s));
      if (!this.world.isWaterAtWorld(nx, ny)) {
        x = nx;
        y = ny;
      }
    }
    return this.spawnGloomhoundAt(x, y);
  }

  update(dt) {
    if (this.shotFrozen) return;
    const stepDt = Math.min(0.05, dt);

    if (this.state === 'title') {
      this.elapsed += stepDt;
      this._updateAmbientCampfires(stepDt);
      updateParticlesAndTexts(this.particles, this.floatingTexts, stepDt);
      // Gentle living camera drift on title screen
      this.camera.x = this.player.x - this.viewW * 0.5 + Math.cos(this.elapsed * 0.25) * 45;
      this.camera.y = this.player.y - this.viewH * 0.5 + Math.sin(this.elapsed * 0.2) * 28;
      this._clampCamera();
      return;
    }

    if (this.state !== 'playing') return;

    this.elapsed += stepDt;

    // 1. Day/night cycle
    this.prevTimeOfDay = this.timeOfDay;
    this.timeOfDay = (this.timeOfDay + stepDt / DAY_LENGTH) % 1;
    // Detect crossing 0.23 (dawn)
    if (this.prevTimeOfDay < 0.23 && this.timeOfDay >= 0.23) {
      this.day += 1;
      this._triggerDawnBanner(this.day);
      this.sound.playDawn();
      for (const gh of this.gloomhounds) {
        gh.fleeingDawn = true;
      }
    }

    if (this.dawnBanner.timer > 0) {
      this.dawnBanner.timer -= stepDt;
      const t = this.dawnBanner.timer;
      this.dawnBanner.alpha = t > 3.5 ? (4.2 - t) / 0.7 : t < 0.9 ? Math.max(0, t / 0.9) : 1;
    } else {
      this.dawnBanner.alpha = 0;
    }

    const profile = getDaylightProfile(this.timeOfDay);
    const isNight = profile.darkness > 0.42;

    // 2. Player movement & aiming
    const p = this.player;
    const worldMouseX = this.camera.x + this.mouse.x;
    const worldMouseY = this.camera.y + this.mouse.y;
    p.facing = Math.atan2(worldMouseY - p.y, worldMouseX - p.x);

    let mx = 0;
    let my = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) my -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) my += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) mx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) mx += 1;

    p.moving = mx !== 0 || my !== 0;
    const wantsSprint = (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) && p.moving;
    p.sprinting = wantsSprint && p.stamina > 2;

    if (p.moving) {
      const len = Math.hypot(mx, my);
      const spd = p.sprinting ? PLAYER_CFG.sprintSpeed : PLAYER_CFG.walkSpeed;
      moveWithCollisions(p, (mx / len) * spd * stepDt, (my / len) * spd * stepDt, this.world, this.structures, true);
      p.walkCycle += stepDt * (p.sprinting ? 14 : 9.5);
    }

    // Stamina
    if (p.sprinting) {
      p.stamina = Math.max(0, p.stamina - PLAYER_CFG.staminaDrainSprint * stepDt);
    } else {
      p.stamina = Math.min(p.maxStamina, p.stamina + PLAYER_CFG.staminaRegen * stepDt);
    }

    // Hunger & starvation
    const hungerRate = p.sprinting ? PLAYER_CFG.hungerDrainSprint : PLAYER_CFG.hungerDrainIdle;
    p.hunger = Math.max(0, p.hunger - hungerRate * stepDt);
    if (p.hunger <= 0) {
      p.hp = Math.max(0, p.hp - PLAYER_CFG.starveDmgPerSec * stepDt);
    }

    // Campfire warmth healing when hunger > 50%
    let nearFire = false;
    for (const st of this.structures) {
      if (st.type === STRUCTURE.CAMPFIRE) {
        if (Math.hypot(p.x - st.x, p.y - st.y) <= CAMPFIRE_CFG.healRadius) {
          nearFire = true;
          break;
        }
      }
    }
    p.warmthActive = nearFire;
    if (nearFire && p.hunger > p.maxHunger * 0.5 && p.hp < p.maxHp) {
      p.hp = Math.min(p.maxHp, p.hp + PLAYER_CFG.campfireHealPerSec * stepDt);
      this.healTextTimer -= stepDt;
      if (this.healTextTimer <= 0) {
        this.healTextTimer = 1.9;
        spawnParticles(this.particles, p.x, p.y - 8, 3, {
          color: ['#9bf08c', '#ffe49e'],
          speedMin: 12,
          speedMax: 32,
          vyBias: -24,
          sizeMin: 2,
          sizeMax: 3.2,
          glow: true,
        }, this.rng);
      }
    }

    // Torch fuel & sparks
    if (p.torchFuel > 0) {
      p.torchFuel = Math.max(0, p.torchFuel - stepDt);
      if (this.rng.chance(stepDt * 8)) {
        spawnParticles(this.particles, p.x + Math.cos(p.facing) * 10, p.y - 8 + Math.sin(p.facing) * 8, 1, {
          color: ['#ff9d3b', '#ffe48a'],
          speedMin: 10,
          speedMax: 28,
          vyBias: -25,
          sizeMin: 1.5,
          sizeMax: 2.8,
          lifeMin: 0.25,
          lifeMax: 0.5,
          glow: true,
        }, this.rng);
      }
    }

    // Cooldowns & hold-to-gather/attack
    if (p.swingTimer > 0) p.swingTimer = Math.max(0, p.swingTimer - stepDt);
    if (p.swingAnim > 0) p.swingAnim = Math.max(0, p.swingAnim - stepDt * 4.5);
    if (p.hurtFlash > 0) p.hurtFlash = Math.max(0, p.hurtFlash - stepDt * 3.6);
    if (this.mouse.down && !this.buildMode && p.swingTimer <= 0) {
      this.performAction();
    }

    // 3. World & structures
    this.world.update(stepDt);
    this._updateAmbientCampfires(stepDt);
    for (const st of this.structures) {
      if (st.hitFlash > 0) st.hitFlash = Math.max(0, st.hitFlash - stepDt * 5);
      if (st.shake > 0) st.shake = Math.max(0, st.shake - stepDt * 5);
    }

    // 4. Nighttime Gloomhounds spawning & AI
    if (isNight) {
      this.houndSpawnTimer -= stepDt;
      const maxHounds = Math.min(7, 2 + this.day);
      if (this.houndSpawnTimer <= 0 && this.gloomhounds.length < maxHounds) {
        this._spawnEdgeGloomhound();
        this.houndSpawnTimer = Math.max(4.5, 9.5 - this.day * 0.7);
      }
    }
    this._updateGloomhounds(stepDt);

    // 5. Daytime rabbits
    if (!isNight) {
      this.rabbitSpawnTimer -= stepDt;
      if (this.rabbitSpawnTimer <= 0 && this.rabbits.length < 7) {
        this._spawnRabbit(false);
        this.rabbitSpawnTimer = 6.5;
      }
    }
    this._updateRabbits(stepDt);

    // 6. Particles & floating text
    updateParticlesAndTexts(this.particles, this.floatingTexts, stepDt);

    // 7. Smooth camera follow & screen shake
    const targetCamX = p.x - this.viewW * 0.5;
    const targetCamY = p.y - this.viewH * 0.5;
    const follow = Math.min(1, stepDt * 7.5);
    this.camera.x += (targetCamX - this.camera.x) * follow;
    this.camera.y += (targetCamY - this.camera.y) * follow;
    this._clampCamera();

    if (this.shake > 0.05) {
      this.shake = Math.max(0, this.shake - stepDt * 18);
      this.shakeOffset.x = (this.rng.next() * 2 - 1) * this.shake;
      this.shakeOffset.y = (this.rng.next() * 2 - 1) * this.shake;
    } else {
      this.shake = 0;
      this.shakeOffset.x = 0;
      this.shakeOffset.y = 0;
    }

    // 8. Check Game Over
    if (p.hp <= 0) {
      p.hp = 0;
      this.state = 'gameover';
      this.cancelBuild();
    }
  }

  _updateAmbientCampfires(dt) {
    for (const st of this.structures) {
      if (st.type !== STRUCTURE.CAMPFIRE) continue;
      st.emberTimer -= dt;
      if (st.emberTimer <= 0) {
        st.emberTimer = 0.075;
        spawnParticles(this.particles, st.x, st.y - 8, 1, {
          color: ['#ff9c38', '#ffe384', '#ff6420'],
          speedMin: 10,
          speedMax: 30,
          vyBias: -46,
          sizeMin: 1.8,
          sizeMax: 3.6,
          lifeMin: 0.45,
          lifeMax: 0.95,
          drag: 1.15,
          glow: true,
        }, this.rng);
        if (this.rng.chance(0.45)) {
          spawnParticles(this.particles, st.x, st.y - 14, 1, {
            color: ['rgba(180, 176, 188, 0.35)', 'rgba(130, 128, 144, 0.30)'],
            speedMin: 6,
            speedMax: 16,
            vyBias: -34,
            sizeMin: 3.5,
            sizeMax: 6.5,
            lifeMin: 0.6,
            lifeMax: 1.15,
            drag: 0.9,
          }, this.rng);
        }
      }
    }
  }

  _updateGloomhounds(dt) {
    const p = this.player;
    for (let i = this.gloomhounds.length - 1; i >= 0; i--) {
      const gh = this.gloomhounds[i];
      if (gh.hitFlash > 0) gh.hitFlash = Math.max(0, gh.hitFlash - dt * 5);
      if (gh.attackCooldown > 0) gh.attackCooldown = Math.max(0, gh.attackCooldown - dt);

      // Shadow wisps
      gh.wispTimer -= dt;
      if (gh.wispTimer <= 0) {
        gh.wispTimer = 0.14;
        spawnParticles(this.particles, gh.x, gh.y, 1, {
          color: ['#1d142c', '#34224a', '#522959'],
          speedMin: 6,
          speedMax: 22,
          vyBias: -14,
          sizeMin: 2.5,
          sizeMax: 4.8,
          lifeMin: 0.35,
          lifeMax: 0.7,
        }, this.rng);
      }

      let dirX = 0;
      let dirY = 0;

      if (gh.fleeingDawn) {
        const ang = Math.atan2(gh.y - p.y, gh.x - p.x);
        dirX = Math.cos(ang);
        dirY = Math.sin(ang);
        if (gh.x < 45 || gh.y < 45 || gh.x > WORLD_W - 45 || gh.y > WORLD_H - 45) {
          this.gloomhounds.splice(i, 1);
          continue;
        }
      } else {
        const toPx = p.x - gh.x;
        const toPy = p.y - gh.y;
        const distP = Math.hypot(toPx, toPy) || 1;
        dirX = toPx / distP;
        dirY = toPy / distP;

        // Avoid lit campfire repel radii: recoil & prowl outside firelight
        for (const st of this.structures) {
          if (st.type !== STRUCTURE.CAMPFIRE) continue;
          const fx = gh.x - st.x;
          const fy = gh.y - st.y;
          const fDist = Math.hypot(fx, fy) || 1;
          if (fDist < CAMPFIRE_CFG.repelRadius) {
            const strength = ((CAMPFIRE_CFG.repelRadius - fDist) / CAMPFIRE_CFG.repelRadius) * 2.4 + 0.65;
            // Push outward + slight tangential prowl
            dirX += (fx / fDist) * strength - (fy / fDist) * 0.45;
            dirY += (fy / fDist) * strength + (fx / fDist) * 0.45;
          }
        }
      }

      const dLen = Math.hypot(dirX, dirY) || 1;
      const moveX = (dirX / dLen) * gh.speed + gh.vx;
      const moveY = (dirY / dLen) * gh.speed + gh.vy;
      gh.vx *= Math.max(0, 1 - dt * 7);
      gh.vy *= Math.max(0, 1 - dt * 7);

      const hitWall = moveWithCollisions(gh, moveX * dt, moveY * dt, this.world, this.structures, true);
      gh.facing = Math.atan2(dirY, dirX);
      gh.runCycle += dt * 11;

      // Claw wall if blocked by a wooden wall
      if (hitWall && !gh.fleeingDawn && gh.attackCooldown <= 0) {
        gh.attackCooldown = 1.05;
        hitWall.hp -= 12;
        hitWall.hitFlash = 1;
        hitWall.shake = 1;
        spawnParticles(this.particles, hitWall.x, hitWall.y, 6, {
          color: ['#a67848', '#6e4928'],
          speedMin: 30,
          speedMax: 85,
          sizeMin: 2,
          sizeMax: 3.5,
          shape: 'chip',
        }, this.rng);
        if (hitWall.hp <= 0) {
          const wIdx = this.structures.indexOf(hitWall);
          if (wIdx >= 0) this.structures.splice(wIdx, 1);
          spawnFloatingText(this.floatingTexts, hitWall.x, hitWall.y - 16, 'Wall Broken!', '#f28b82', 13);
        }
      }

      // Attack player on contact
      const distPlayer = Math.hypot(p.x - gh.x, p.y - gh.y);
      if (!gh.fleeingDawn && distPlayer < p.radius + gh.radius + 6 && gh.attackCooldown <= 0) {
        gh.attackCooldown = 1.1;
        const dmg = 14 + Math.min(8, (this.day - 1) * 2);
        p.hp = Math.max(0, p.hp - dmg);
        p.hurtFlash = 1;
        this.shake = 7.5;
        this.sound.playHurt();
        spawnParticles(this.particles, p.x, p.y, 10, {
          color: ['#e84a5f', '#ff9e7d'],
          speedMin: 40,
          speedMax: 120,
          sizeMin: 2,
          sizeMax: 4,
        }, this.rng);
        spawnFloatingText(this.floatingTexts, p.x, p.y - 26, `-${dmg} HP`, '#ff6b78', 15);
      }
    }
  }

  _updateRabbits(dt) {
    const p = this.player;
    for (const r of this.rabbits) {
      const dx = r.x - p.x;
      const dy = r.y - p.y;
      const dist = Math.hypot(dx, dy);

      if (dist < 135) {
        r.fleeing = true;
        r.hopping = true;
        r.facing = Math.atan2(dy, dx);
        r.stateTimer = 1.2;
      } else {
        r.fleeing = false;
        r.stateTimer -= dt;
        if (r.stateTimer <= 0) {
          r.hopping = !r.hopping;
          r.stateTimer = r.hopping ? this.rng.range(0.7, 1.5) : this.rng.range(1.2, 2.8);
          if (r.hopping) {
            r.facing += this.rng.range(-1.4, 1.4);
          }
        }
      }

      if (r.hopping) {
        const spd = r.fleeing ? 128 : 54;
        r.hopPhase += dt * (r.fleeing ? 15 : 10);
        moveWithCollisions(r, Math.cos(r.facing) * spd * dt, Math.sin(r.facing) * spd * dt, this.world, this.structures, true);
      }
    }
  }

  // Deterministic screenshot staging using real game systems and simulation steps
  _setupShot(mode) {
    this.shotFrozen = false;
    if (mode === 'title') {
      this._initRun(this.baseSeed, true);
      for (let i = 0; i < 36; i++) this.update(1 / 60);
      // Place glowing campfire & ranger clearly in the left clearing beside the title card
      this.camera.x = this.player.x - this.viewW * 0.16;
      this.camera.y = this.player.y - this.viewH * 0.52;
      this._clampCamera();
      this.shotFrozen = true;
      return;
    }

    this._initRun(this.baseSeed, false);
    this.dawnBanner.alpha = 0;
    this.dawnBanner.timer = 0;

    if (mode === 'night') {
      this.day = 2;
      this.timeOfDay = 0.96; // 23:02 deep starlit night
      this.resourcesGathered = 26;
      this.player.inventory = { wood: 9, stone: 5, berries: 6, fiber: 3 };
      this.selectRecipe('axe');
      this.selectRecipe('torch');
      this.player.inventory = { wood: 7, stone: 4, berries: 5, fiber: 2 };
      this.player.hp = 84;
      this.player.hunger = 76;
      this.player.stamina = 92;

      const px = this.world.spawnPoint.x - 10;
      const py = this.world.spawnPoint.y + 8;
      this.player.x = px;
      this.player.y = py;

      // Real campfire & defensive wooden wall arc
      this.placeStructureAt(STRUCTURE.CAMPFIRE, px + 56, py + 12, true);
      this.placeStructureAt(STRUCTURE.WALL, px - 62, py - 42, true);
      this.placeStructureAt(STRUCTURE.WALL, px - 68, py + 2, true);
      this.placeStructureAt(STRUCTURE.WALL, px - 56, py + 46, true);
      this.placeStructureAt(STRUCTURE.WALL, px - 22, py - 68, true);

      // Clear initial craft floating text so night combat scene stays clean
      this.floatingTexts.length = 0;

      // Spawn approaching Gloomhounds outside the campfire glow & wall
      this.spawnGloomhoundAt(px - 172, py - 24);
      this.spawnGloomhoundAt(px - 140, py + 98);
      this.spawnGloomhoundAt(px + 245, py - 95);

      this.mouse.x = this.viewW * 0.5 - 165;
      this.mouse.y = this.viewH * 0.5 - 18;
      this.camera.x = px - this.viewW * 0.5;
      this.camera.y = py - this.viewH * 0.5;
      this._clampCamera();
      this.craftPanelOpen = true;

      for (let i = 0; i < 32; i++) this.update(1 / 60);
      this.shotFrozen = true;
      return;
    }

    if (mode === 'day') {
      this.day = 1;
      this.timeOfDay = 0.45; // 10:48 bright crisp day
      this.resourcesGathered = 14;
      this.player.inventory = { wood: 8, stone: 4, berries: 4, fiber: 2 };
      this.selectRecipe('axe');
      this.player.inventory = { wood: 6, stone: 3, berries: 4, fiber: 1 };
      this.floatingTexts.length = 0;

      // Find the nearest pine tree to spawn clearing
      const targetTree = this.world.resources.find(
        (r) => r.type === RESOURCE.TREE && !r.depleted && Math.hypot(r.x - this.world.spawnPoint.x, r.y - this.world.spawnPoint.y) < 220
      ) || this.world.resources[0];

      this.player.x = targetTree.x + 36;
      this.player.y = targetTree.y + 18;
      this.camera.x = this.player.x - this.viewW * 0.5 + 45;
      this.camera.y = this.player.y - this.viewH * 0.5 + 20;
      this._clampCamera();

      this.mouse.x = targetTree.x - this.camera.x;
      this.mouse.y = targetTree.y - this.camera.y;
      this.player.facing = Math.atan2(targetTree.y - this.player.y, targetTree.x - this.player.x);

      // Position two friendly rabbits in sight
      if (this.rabbits.length >= 2) {
        this.rabbits[0].x = this.player.x + 125;
        this.rabbits[0].y = this.player.y + 42;
        this.rabbits[0].hopping = true;
        this.rabbits[1].x = this.player.x + 178;
        this.rabbits[1].y = this.player.y - 36;
        this.rabbits[1].hopping = true;
      }

      // Execute a real chop swing with particles & floating text
      this.performAction();
      spawnFloatingText(this.floatingTexts, targetTree.x + 18, targetTree.y - 44, '+1 Fiber', '#a2e082', 13);
      for (let i = 0; i < 6; i++) this.update(1 / 60);
      this.shotFrozen = true;
      return;
    }

    if (mode === 'dusk') {
      this.day = 1;
      this.timeOfDay = 0.768; // 18:25 golden-violet dusk
      this.resourcesGathered = 19;
      this.player.inventory = { wood: 9, stone: 5, berries: 4, fiber: 2 };
      this.selectRecipe('axe');
      this.player.inventory = { wood: 6, stone: 3, berries: 4, fiber: 2 };

      const px = this.world.spawnPoint.x;
      const py = this.world.spawnPoint.y;
      this.player.x = px - 12;
      this.player.y = py + 12;

      this.placeStructureAt(STRUCTURE.CAMPFIRE, px + 46, py - 8, true);
      this.placeStructureAt(STRUCTURE.WALL, px - 58, py - 46, true);
      this.placeStructureAt(STRUCTURE.WALL, px - 20, py - 66, true);
      this.placeStructureAt(STRUCTURE.WALL, px + 22, py - 70, true);
      this.floatingTexts.length = 0;

      // Open craft panel & active wooden wall build preview at cursor
      this.craftPanelOpen = true;
      this.selectRecipe('wall');

      this.camera.x = px - this.viewW * 0.5;
      this.camera.y = py - this.viewH * 0.5;
      this._clampCamera();
      this.mouse.x = px + 66 - this.camera.x;
      this.mouse.y = py - 56 - this.camera.y;

      for (let i = 0; i < 24; i++) this.update(1 / 60);
      this.shotFrozen = true;
    }
  }
}
