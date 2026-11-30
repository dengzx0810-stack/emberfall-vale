// HUD and screen overlay synchronization for Emberfall Vale.

import { RECIPES, PLAYER_CFG } from './constants.js';
import { getDaylightProfile } from './renderer.js';

const ITEM_ICONS = {
  wood: '<svg viewBox="0 0 24 24" class="ico"><rect x="3" y="9" width="18" height="7" rx="3" fill="#b87c45" stroke="#5b381b" stroke-width="1.5"/><ellipse cx="19" cy="12.5" rx="2.2" ry="3.2" fill="#e0b27c"/><path d="M6 12h9" stroke="#7a4e26" stroke-width="1.3"/></svg>',
  stone: '<svg viewBox="0 0 24 24" class="ico"><polygon points="5,18 4,11 10,5 18,7 20,15 14,19" fill="#8f9eaa" stroke="#45505a" stroke-width="1.5"/><polygon points="10,6 17,8 14,13 6,11" fill="#bcc8d4"/></svg>',
  berries: '<svg viewBox="0 0 24 24" class="ico"><path d="M9 7c2-3 5-3 7 0" fill="none" stroke="#4b8a42" stroke-width="2"/><circle cx="9" cy="14" r="4.2" fill="#e53e5c"/><circle cx="15" cy="14" r="4.2" fill="#cf2c4a"/><circle cx="12" cy="10.5" r="4" fill="#f05470"/><circle cx="10.8" cy="9.4" r="1.2" fill="#ffb8c6"/></svg>',
  fiber: '<svg viewBox="0 0 24 24" class="ico"><path d="M6 19C7 11 11 7 18 5c-2 6-5 11-12 14Z" fill="#7dc262" stroke="#36642b" stroke-width="1.4"/><path d="M8 17c3-4 6-7 9-10" stroke="#c3ee9c" stroke-width="1.2" fill="none"/></svg>',
  axe: '<svg viewBox="0 0 24 24" class="ico"><path d="M6 19L15 10" stroke="#966235" stroke-width="3" stroke-linecap="round"/><path d="M12 7l6-2 2 6-5 3-3-7Z" fill="#b7c6d4" stroke="#495663" stroke-width="1.4"/></svg>',
  campfire: '<svg viewBox="0 0 24 24" class="ico"><path d="M6 19l12-4M6 15l12 4" stroke="#784b26" stroke-width="2.4" stroke-linecap="round"/><path d="M12 4c3 4 5 7 4 11a4 4 0 0 1-8 0c-1-4 1-7 4-11Z" fill="#ff8924"/><path d="M12 9c2 2.5 2.5 4.2 2 6a2 2 0 0 1-4 0c-.5-1.8 0-3.5 2-6Z" fill="#ffe078"/></svg>',
  wall: '<svg viewBox="0 0 24 24" class="ico"><rect x="4" y="6" width="5" height="13" rx="1.5" fill="#9a683a" stroke="#4c3118" stroke-width="1.2"/><rect x="9.5" y="5" width="5" height="14" rx="1.5" fill="#ad7745" stroke="#4c3118" stroke-width="1.2"/><rect x="15" y="6" width="5" height="13" rx="1.5" fill="#9a683a" stroke="#4c3118" stroke-width="1.2"/><rect x="3" y="11" width="18" height="3" fill="#5e3c1e"/></svg>',
  torch: '<svg viewBox="0 0 24 24" class="ico"><path d="M9 20l4-10" stroke="#85562c" stroke-width="3.2" stroke-linecap="round"/><circle cx="14" cy="7.5" r="4" fill="#ff8f26"/><circle cx="14" cy="7" r="2" fill="#fff099"/></svg>',
};

export class UIController {
  constructor(game) {
    this.game = game;
    this.el = {
      hud: document.getElementById('hud'),
      hpBar: document.getElementById('bar-hp'),
      hpVal: document.getElementById('val-hp'),
      hungerBar: document.getElementById('bar-hunger'),
      hungerVal: document.getElementById('val-hunger'),
      staminaBar: document.getElementById('bar-stamina'),
      staminaVal: document.getElementById('val-stamina'),
      dayLabel: document.getElementById('day-label'),
      phaseLabel: document.getElementById('phase-label'),
      clockLabel: document.getElementById('clock-label'),
      statusBadges: document.getElementById('status-badges'),
      inventoryBar: document.getElementById('inventory-bar'),
      craftPanel: document.getElementById('craft-panel'),
      craftList: document.getElementById('craft-list'),
      btnCraftToggle: document.getElementById('btn-craft-toggle'),
      btnMute: document.getElementById('btn-mute'),
      buildHint: document.getElementById('build-hint'),
      titleScreen: document.getElementById('screen-title'),
      pauseScreen: document.getElementById('screen-pause'),
      gameoverScreen: document.getElementById('screen-gameover'),
      gameoverStats: document.getElementById('gameover-stats'),
      btnStart: document.getElementById('btn-start'),
      btnResume: document.getElementById('btn-resume'),
      btnPauseRestart: document.getElementById('btn-pause-restart'),
      btnRestart: document.getElementById('btn-restart'),
    };

    this._buildStaticLists();
    this._bindButtons();
  }

  _buildStaticLists() {
    const items = [
      { key: 'wood', label: 'Wood' },
      { key: 'stone', label: 'Stone' },
      { key: 'berries', label: 'Berries', hint: 'Eat [F]' },
      { key: 'fiber', label: 'Fiber' },
    ];
    this.el.inventoryBar.innerHTML = items.map((it) => `
      <button type="button" class="inv-slot${it.key === 'berries' ? ' clickable' : ''}" data-item="${it.key}" title="${it.hint ?? it.label}">
        ${ITEM_ICONS[it.key]}
        <div class="inv-meta">
          <span class="inv-count" id="inv-${it.key}">0</span>
          <span class="inv-name">${it.label}${it.key === 'berries' ? ' [F]' : ''}</span>
        </div>
      </button>
    `).join('');

    this.el.craftList.innerHTML = RECIPES.map((r) => {
      const costTags = Object.entries(r.cost)
        .map(([k, v]) => `<span class="cost-tag" data-cost-item="${k}" data-cost-amt="${v}">${v} ${k[0].toUpperCase() + k.slice(1)}</span>`)
        .join('');
      return `
        <button type="button" class="recipe-row" data-recipe="${r.id}">
          <span class="recipe-key">${r.key}</span>
          ${ITEM_ICONS[r.id]}
          <div class="recipe-info">
            <div class="recipe-top">
              <span class="recipe-name">${r.name}</span>
              <span class="recipe-state" id="rstate-${r.id}"></span>
            </div>
            <div class="recipe-desc">${r.desc}</div>
            <div class="recipe-costs">${costTags}</div>
          </div>
        </button>
      `;
    }).join('');
  }

  _bindButtons() {
    this.el.btnStart.addEventListener('click', () => this.game.startNewGame());
    this.el.btnResume.addEventListener('click', () => this.game.togglePause());
    this.el.btnPauseRestart.addEventListener('click', () => this.game.restart());
    this.el.btnRestart.addEventListener('click', () => this.game.restart());
    this.el.btnCraftToggle.addEventListener('click', () => this.game.toggleCraftPanel());
    this.el.btnMute.addEventListener('click', () => {
      const muted = this.game.sound.toggleMute();
      this.el.btnMute.textContent = muted ? 'Sound: Off' : 'Sound: On';
    });

    this.el.inventoryBar.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-item]');
      if (btn && btn.dataset.item === 'berries') {
        this.game.sound.unlock();
        this.game.eatBerry();
      }
    });

    this.el.craftList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-recipe]');
      if (!btn) return;
      this.game.sound.unlock();
      this.game.selectRecipe(btn.dataset.recipe);
    });
  }

  sync() {
    const g = this.game;
    const p = g.player;

    this.el.titleScreen.classList.toggle('hidden', g.state !== 'title');
    this.el.pauseScreen.classList.toggle('hidden', g.state !== 'paused');
    this.el.gameoverScreen.classList.toggle('hidden', g.state !== 'gameover');
    this.el.hud.classList.toggle('hidden', g.state === 'title');

    if (g.state === 'gameover') {
      this.el.gameoverStats.innerHTML = `
        <div><span>Score</span><strong>${g.getScore()}</strong></div>
        <div><span>Days Survived</span><strong>${g.day}</strong></div>
        <div><span>Resources Gathered</span><strong>${g.resourcesGathered}</strong></div>
        <div><span>Gloomhounds Fended</span><strong>${g.houndsDefeated}</strong></div>
        <div><span>Structures Built</span><strong>${g.structuresBuilt}</strong></div>
      `;
    }

    if (g.state === 'title') return;

    // Stat bars
    const hpPct = Math.max(0, Math.min(100, (p.hp / p.maxHp) * 100));
    const huPct = Math.max(0, Math.min(100, (p.hunger / p.maxHunger) * 100));
    const stPct = Math.max(0, Math.min(100, (p.stamina / p.maxStamina) * 100));
    this.el.hpBar.style.width = `${hpPct.toFixed(1)}%`;
    this.el.hpVal.textContent = `${Math.ceil(p.hp)}/${p.maxHp}`;
    this.el.hungerBar.style.width = `${huPct.toFixed(1)}%`;
    this.el.hungerVal.textContent = `${Math.ceil(p.hunger)}/${p.maxHunger}`;
    this.el.staminaBar.style.width = `${stPct.toFixed(1)}%`;
    this.el.staminaVal.textContent = `${Math.ceil(p.stamina)}/${p.maxStamina}`;

    // Clock & phase
    const prof = getDaylightProfile(g.timeOfDay);
    this.el.dayLabel.textContent = `DAY ${g.day}`;
    this.el.phaseLabel.textContent = prof.phase.toUpperCase();
    this.el.phaseLabel.dataset.phase = prof.phase.toLowerCase();
    this.el.clockLabel.textContent = g.getClockText();

    // Status badges (Axe, Torch fuel, Campfire Warmth, Starving)
    const badges = [];
    if (p.hasAxe) badges.push('<span class="badge axe">Stone Axe</span>');
    if (p.torchFuel > 0) {
      const pct = Math.ceil((p.torchFuel / PLAYER_CFG.torchDuration) * 100);
      badges.push(`<span class="badge torch">Torch ${pct}%</span>`);
    }
    if (p.warmthActive) {
      badges.push(p.hunger > p.maxHunger * 0.5
        ? '<span class="badge warm">Warmth +HP</span>'
        : '<span class="badge warm">Campfire Warmth</span>');
    }
    if (p.hunger <= 0) {
      badges.push('<span class="badge danger">Starving!</span>');
    }
    this.el.statusBadges.innerHTML = badges.join('');

    // Inventory counts
    for (const key of ['wood', 'stone', 'berries', 'fiber']) {
      const node = document.getElementById(`inv-${key}`);
      if (node) node.textContent = String(p.inventory[key] ?? 0);
    }

    // Craft / Build panel
    this.el.craftPanel.classList.toggle('collapsed', !g.craftPanelOpen);
    this.el.btnCraftToggle.textContent = g.craftPanelOpen ? 'Craft [B] ▾' : 'Craft [B] ▸';

    for (const r of RECIPES) {
      const row = this.el.craftList.querySelector(`[data-recipe="${r.id}"]`);
      if (!row) continue;
      const ownedAxe = r.id === 'axe' && p.hasAxe;
      const affordable = g.canAfford(r.cost);
      const selected = g.selectedHotbar === r.id || (r.structure && g.buildMode === r.structure);
      row.classList.toggle('affordable', affordable || ownedAxe);
      row.classList.toggle('unaffordable', !affordable && !ownedAxe);
      row.classList.toggle('selected', Boolean(selected));
      const stateEl = document.getElementById(`rstate-${r.id}`);
      if (stateEl) {
        if (ownedAxe) stateEl.textContent = 'EQUIPPED';
        else if (r.structure && g.buildMode === r.structure) stateEl.textContent = 'PLACING';
        else if (affordable) stateEl.textContent = r.type === 'place' ? 'BUILD' : 'CRAFT';
        else stateEl.textContent = 'NEED MATS';
      }
      row.querySelectorAll('.cost-tag').forEach((tag) => {
        const item = tag.dataset.costItem;
        const amt = Number(tag.dataset.costAmt);
        tag.classList.toggle('met', (p.inventory[item] ?? 0) >= amt);
      });
    }

    // Build mode hint bar
    if (g.buildMode) {
      this.el.buildHint.classList.remove('hidden');
      this.el.buildHint.textContent = `Placing ${g.buildMode === 'campfire' ? 'Campfire' : 'Wooden Wall'} — Click to place, Right-Click or Esc to cancel`;
    } else {
      this.el.buildHint.classList.add('hidden');
    }
  }
}
