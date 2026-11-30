// Seeded 64x48 tile world generation: grass, dirt patches, pond, forest trees, rocks, berry bushes.

import {
  WORLD_COLS,
  WORLD_ROWS,
  TILE_SIZE,
  WORLD_W,
  WORLD_H,
  TILE,
  RESOURCE,
} from './constants.js';
import { RNG, fbm2D, hashSeed } from './rng.js';

export class World {
  constructor(seed) {
    this.seed = hashSeed(seed);
    this.rng = new RNG(this.seed);
    this.cols = WORLD_COLS;
    this.rows = WORLD_ROWS;
    this.tiles = new Uint8Array(WORLD_COLS * WORLD_ROWS);
    this.tileShade = new Float32Array(WORLD_COLS * WORLD_ROWS);
    this.grassTufts = [];
    this.lilyPads = [];
    this.resources = [];
    this.pondCenter = { x: 0, y: 0 };
    this.spawnPoint = { x: WORLD_W * 0.5, y: WORLD_H * 0.5 };
    this._generate();
  }

  tileAt(c, r) {
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return TILE.DARK_GRASS;
    return this.tiles[r * this.cols + c];
  }

  setTile(c, r, t) {
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return;
    this.tiles[r * this.cols + c] = t;
  }

  isWaterAtWorld(wx, wy) {
    const c = Math.floor(wx / TILE_SIZE);
    const r = Math.floor(wy / TILE_SIZE);
    return this.tileAt(c, r) === TILE.WATER;
  }

  _generate() {
    const cx = Math.floor(this.cols * 0.5);
    const cy = Math.floor(this.rows * 0.5);
    // Pond sits slightly southeast of central clearing so it's scenic and nearby.
    const pondC = cx + 7;
    const pondR = cy + 4;
    this.pondCenter = { x: (pondC + 0.5) * TILE_SIZE, y: (pondR + 0.5) * TILE_SIZE };

    // 1. Base terrain pass
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const idx = r * this.cols + c;
        const n = fbm2D(c * 0.11, r * 0.11, this.seed, 3);
        const dirtN = fbm2D(c * 0.15 + 31, r * 0.15 + 17, this.seed + 77, 3);
        const shade = fbm2D(c * 0.24 + 9, r * 0.24 + 5, this.seed + 311, 2);
        this.tileShade[idx] = shade;

        // Pond organic ellipse
        const pdx = (c - pondC) / 5.4;
        const pdy = (r - pondR) / 4.2;
        const pondWarp = (fbm2D(c * 0.25, r * 0.25, this.seed + 503, 2) - 0.5) * 0.42;
        const pDist = Math.hypot(pdx, pdy) + pondWarp;

        // Spawn clearing
        const sDist = Math.hypot(c - cx, r - cy);

        if (pDist < 0.88) {
          this.tiles[idx] = TILE.WATER;
        } else if (pDist < 1.16) {
          this.tiles[idx] = TILE.SAND;
        } else if (sDist < 3.6 && dirtN > 0.42) {
          this.tiles[idx] = TILE.DIRT;
        } else if (dirtN > 0.66 && sDist > 5) {
          this.tiles[idx] = TILE.DIRT;
        } else if (n < 0.44) {
          this.tiles[idx] = TILE.DARK_GRASS;
        } else {
          this.tiles[idx] = TILE.GRASS;
        }
      }
    }

    // Add gentle dirt footpath arc near center
    for (let i = -3; i <= 3; i++) {
      const c = cx + i;
      const r = cy + Math.round(Math.sin(i * 0.6));
      if (this.tileAt(c, r) !== TILE.WATER) {
        this.setTile(c, r, TILE.DIRT);
      }
    }

    // 2. Decorative ground details (grass blades, pebbles, lily pads)
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const t = this.tileAt(c, r);
        const wx = c * TILE_SIZE;
        const wy = r * TILE_SIZE;
        if (t === TILE.WATER) {
          // Only interior water tiles get lily pads
          if (
            this.tileAt(c - 1, r) === TILE.WATER &&
            this.tileAt(c + 1, r) === TILE.WATER &&
            this.tileAt(c, r - 1) === TILE.WATER &&
            this.tileAt(c, r + 1) === TILE.WATER &&
            this.rng.chance(0.24)
          ) {
            this.lilyPads.push({
              x: wx + this.rng.range(10, TILE_SIZE - 10),
              y: wy + this.rng.range(10, TILE_SIZE - 10),
              r: this.rng.range(6, 10),
              angle: this.rng.range(0, Math.PI * 2),
              flower: this.rng.chance(0.35),
            });
          }
        } else {
          const count = t === TILE.DIRT || t === TILE.SAND ? 1 : 2;
          for (let k = 0; k < count; k++) {
            if (this.rng.chance(0.58)) {
              this.grassTufts.push({
                x: wx + this.rng.range(5, TILE_SIZE - 5),
                y: wy + this.rng.range(5, TILE_SIZE - 5),
                kind: t === TILE.DIRT || t === TILE.SAND ? 'pebble' : (this.rng.chance(0.14) ? 'flower' : 'blade'),
                size: this.rng.range(2.5, 5.5),
                hue: this.rng.next(),
              });
            }
          }
        }
      }
    }

    this.spawnPoint = {
      x: (cx + 0.5) * TILE_SIZE,
      y: (cy + 0.5) * TILE_SIZE,
    };

    // 3. Place resources: trees, rocks, berry bushes
    let nextId = 1;
    const occupied = [];
    const canPlace = (x, y, minDist) => {
      if (x < 70 || y < 70 || x > WORLD_W - 70 || y > WORLD_H - 70) return false;
      // Keep central spawn pad open
      if (Math.hypot(x - this.spawnPoint.x, y - this.spawnPoint.y) < 125) return false;
      const c = Math.floor(x / TILE_SIZE);
      const r = Math.floor(y / TILE_SIZE);
      const tile = this.tileAt(c, r);
      if (tile === TILE.WATER) return false;
      for (const o of occupied) {
        if (Math.hypot(x - o.x, y - o.y) < minDist + o.r) return false;
      }
      return true;
    };

    const addResource = (type, x, y) => {
      let radius = 16;
      let maxHp = 4;
      let respawnTime = 42;
      let variant = 0;
      if (type === RESOURCE.TREE) {
        radius = this.rng.range(16, 20);
        maxHp = 4;
        respawnTime = 48;
        variant = this.rng.chance(0.55) ? 0 : 1; // 0 = pine, 1 = oak/amber
      } else if (type === RESOURCE.ROCK) {
        radius = this.rng.range(15, 19);
        maxHp = 5;
        respawnTime = 56;
        variant = this.rng.int(0, 2);
      } else if (type === RESOURCE.BUSH) {
        radius = 13;
        maxHp = 2;
        respawnTime = 34;
        variant = this.rng.int(0, 2);
      }
      const res = {
        id: nextId++,
        type,
        x,
        y,
        radius,
        hp: maxHp,
        maxHp,
        depleted: false,
        respawnTimer: 0,
        respawnTime,
        shake: 0,
        hitFlash: 0,
        variant,
        swayPhase: this.rng.range(0, Math.PI * 2),
        scale: 1,
      };
      this.resources.push(res);
      occupied.push({ x, y, r: radius });
      return res;
    };

    // Guarantee starter ring of nearby resources around clearing for great early gameplay & shots
    const guaranteed = [
      { type: RESOURCE.TREE, dx: -165, dy: -85 },
      { type: RESOURCE.TREE, dx: -190, dy: 55 },
      { type: RESOURCE.TREE, dx: -95, dy: -165 },
      { type: RESOURCE.TREE, dx: 145, dy: -135 },
      { type: RESOURCE.ROCK, dx: -130, dy: 145 },
      { type: RESOURCE.ROCK, dx: 165, dy: -40 },
      { type: RESOURCE.BUSH, dx: 80, dy: -145 },
      { type: RESOURCE.BUSH, dx: -55, dy: 155 },
      { type: RESOURCE.BUSH, dx: 155, dy: 85 },
    ];
    for (const g of guaranteed) {
      const gx = this.spawnPoint.x + g.dx;
      const gy = this.spawnPoint.y + g.dy;
      if (!this.isWaterAtWorld(gx, gy)) {
        addResource(g.type, gx, gy);
      }
    }

    // Procedural forest density across whole map
    for (let i = 0; i < 620; i++) {
      const x = this.rng.range(85, WORLD_W - 85);
      const y = this.rng.range(85, WORLD_H - 85);
      const density = fbm2D(x * 0.0032, y * 0.0032, this.seed + 991, 2);
      if (density < 0.36) continue;
      if (canPlace(x, y, 36)) {
        addResource(RESOURCE.TREE, x, y);
      }
    }

    // Rocks scattered near dirt/forest clearings
    for (let i = 0; i < 180; i++) {
      const x = this.rng.range(95, WORLD_W - 95);
      const y = this.rng.range(95, WORLD_H - 95);
      if (canPlace(x, y, 34)) {
        addResource(RESOURCE.ROCK, x, y);
      }
    }

    // Berry bushes in sunny meadows
    for (let i = 0; i < 150; i++) {
      const x = this.rng.range(95, WORLD_W - 95);
      const y = this.rng.range(95, WORLD_H - 95);
      const c = Math.floor(x / TILE_SIZE);
      const r = Math.floor(y / TILE_SIZE);
      if (this.tileAt(c, r) === TILE.DIRT) continue;
      if (canPlace(x, y, 30)) {
        addResource(RESOURCE.BUSH, x, y);
      }
    }
  }

  update(dt) {
    for (const res of this.resources) {
      if (res.shake > 0) res.shake = Math.max(0, res.shake - dt * 5.2);
      if (res.hitFlash > 0) res.hitFlash = Math.max(0, res.hitFlash - dt * 6.5);
      if (res.depleted) {
        res.respawnTimer -= dt;
        if (res.respawnTimer <= 0) {
          res.depleted = false;
          res.hp = res.maxHp;
          res.scale = 0.25;
        }
      } else if (res.scale < 1) {
        res.scale = Math.min(1, res.scale + dt * 2.2);
      }
    }
  }
}
