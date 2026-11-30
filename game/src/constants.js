// Core constants, recipes, tile types, and balance parameters for Emberfall Vale.

export const WORLD_COLS = 64;
export const WORLD_ROWS = 48;
export const TILE_SIZE = 40;
export const WORLD_W = WORLD_COLS * TILE_SIZE;
export const WORLD_H = WORLD_ROWS * TILE_SIZE;

export const TILE = {
  GRASS: 0,
  DIRT: 1,
  WATER: 2,
  SAND: 3,
  DARK_GRASS: 4,
};

export const RESOURCE = {
  TREE: 'tree',
  ROCK: 'rock',
  BUSH: 'bush',
};

export const STRUCTURE = {
  CAMPFIRE: 'campfire',
  WALL: 'wall',
};

// Full day-night cycle in seconds (2 minutes per in-game day).
export const DAY_LENGTH = 120;

// Normalized time-of-day milestones (0.0 = midnight, 0.25 = 06:00 dawn, 0.5 = noon, 0.75 = 18:00 dusk)
export const START_TIME_OF_DAY = 0.27; // Early morning ~06:29

export const PLAYER_CFG = {
  radius: 13,
  walkSpeed: 155,
  sprintSpeed: 242,
  maxHp: 100,
  maxHunger: 100,
  maxStamina: 100,
  hungerDrainIdle: 0.72,
  hungerDrainSprint: 2.25,
  starveDmgPerSec: 4.5,
  campfireHealPerSec: 3.8,
  staminaDrainSprint: 24,
  staminaRegen: 22,
  swingStamina: 9,
  swingCooldown: 0.34,
  interactRange: 66,
  buildRange: 170,
  bareDamage: 16,
  axeDamage: 34,
  bareGatherPower: 1,
  axeGatherPower: 2,
  berryHungerGain: 24,
  berryHpGain: 4,
  torchDuration: 150,
};

export const CAMPFIRE_CFG = {
  radius: 18,
  lightRadius: 215,
  repelRadius: 175,
  healRadius: 145,
};

export const WALL_CFG = {
  radius: 19,
  maxHp: 90,
};

export const RECIPES = [
  {
    id: 'axe',
    key: '1',
    name: 'Stone Axe',
    desc: '2x gather speed & +18 attack dmg',
    type: 'craft',
    cost: { wood: 3, stone: 2 },
  },
  {
    id: 'campfire',
    key: '2',
    name: 'Campfire',
    desc: 'Night light, heals & wards hounds',
    type: 'place',
    structure: STRUCTURE.CAMPFIRE,
    cost: { wood: 5, stone: 3 },
  },
  {
    id: 'wall',
    key: '3',
    name: 'Wooden Wall',
    desc: 'Timber barrier blocks Gloomhounds',
    type: 'place',
    structure: STRUCTURE.WALL,
    cost: { wood: 2 },
  },
  {
    id: 'torch',
    key: '4',
    name: 'Torch',
    desc: 'Carried flame pierces darkness',
    type: 'craft',
    cost: { wood: 2, fiber: 1 },
  },
];

export const ITEM_META = {
  wood: { label: 'Wood', color: '#c48a52' },
  stone: { label: 'Stone', color: '#9aa8b8' },
  berries: { label: 'Berries', color: '#e55365' },
  fiber: { label: 'Fiber', color: '#8ac26b' },
};

export const DEFAULT_SEED = 4217;
