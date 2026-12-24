window.MiniCiv = window.MiniCiv || {};

(function () {
  const $ = id => document.getElementById(id);

  const canvas = $('game-canvas');
  const minimap = $('minimap-canvas');
  const game = new MiniCiv.Game();
  const renderer = new MiniCiv.Renderer(canvas, minimap);

  let started = false;
  let lastTime = performance.now();
  const keys = new Set();
  const cameraVelocity = { x: 0, y: 0 };

  // Pointer / camera drag state
  let dragging = false;
  let dragMoved = false;
  let dragStart = { x: 0, y: 0 };
  let camStart = { x: 0, y: 0 };
  let miniDragging = false;
  let readyCycleIdx = 0;

  // UI hooks
  game.onToast = msg => showToast(msg);
  game.onUIUpdate = () => updateUI();

  function showToast(msg) {
    const container = $('toast-container');
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => {
      el.style.transition = 'opacity 0.35s';
      el.style.opacity = '0';
      setTimeout(() => el.remove(), 350);
    }, 2600);
  }

  function clampCamera() {
    const ts = MiniCiv.TILE_SIZE;
    const maxW = game.width * ts;
    const maxH = game.height * ts;
    const halfViewW = renderer.viewW / (2 * game.cam.zoom);
    const halfViewH = renderer.viewH / (2 * game.cam.zoom);
    const minX = Math.min(halfViewW, maxW / 2);
    const maxX = Math.max(maxW - halfViewW, maxW / 2);
    const minY = Math.min(halfViewH, maxH / 2);
    const maxY = Math.max(maxH - halfViewH, maxH / 2);
    game.cam.x = Math.max(minX, Math.min(maxX, game.cam.x));
    game.cam.y = Math.max(minY, Math.min(maxY, game.cam.y));
  }

  function centerOnTile(x, y) {
    game.cam.x = (x + 0.5) * MiniCiv.TILE_SIZE;
    game.cam.y = (y + 0.5) * MiniCiv.TILE_SIZE;
    clampCamera();
  }

  function centerOnCapital() {
    const capital = game.cities.find(city => city.owner === 'player' && city.isCapital);
    if (!capital) {
      showToast('Your capital is no longer under your control.');
      return;
    }
    centerOnTile(capital.x, capital.y);
  }

  function changeZoom(factor) {
    game.cam.zoom = Math.max(0.55, Math.min(1.85, game.cam.zoom * factor));
    clampCamera();
    $('zoom-label').textContent = `${Math.round(game.cam.zoom * 100)}%`;
  }

  function toggleGrid() {
    renderer.showGrid = !renderer.showGrid;
    const button = $('btn-toggle-grid');
    button.classList.toggle('active', renderer.showGrid);
    button.setAttribute('aria-pressed', String(renderer.showGrid));
    button.title = `${renderer.showGrid ? 'Hide' : 'Show'} Grid Lines (G)`;
  }

  function updateHoverStatus(position) {
    const status = $('hover-status');
    if (!position || !game.inBounds(position.x, position.y)) {
      status.textContent = 'Hover over the map to inspect tiles';
      return;
    }

    const tile = game.getTile(position.x, position.y);
    if (!tile.explored.player) {
      status.textContent = `Unexplored territory · (${position.x}, ${position.y})`;
      return;
    }

    const details = [MiniCiv.TERRAIN[tile.terrain].name];
    if (tile.owner) details.push(MiniCiv.FACTIONS[tile.owner].name);
    if (tile.obstacle) details.push(MiniCiv.OBSTACLES[tile.obstacle].name);
    if (tile.resource) {
      const resource = MiniCiv.RESOURCES[tile.resource];
      details.push(`${resource.icon} ${resource.name}`);
    }
    if (tile.buildingId) details.push(MiniCiv.BUILDINGS[tile.buildingId].name);
    if (tile.constructionId) details.push(`${MiniCiv.BUILDINGS[tile.constructionId].name} site`);
    const city = game.getCityAt(position.x, position.y);
    if (city) details.push(`${city.name} · Population ${city.pop}`);
    const yield = MiniCiv.getTileYield(tile, game.factions.player.techs);
    details.push(`${yield.food}🌾 ${yield.prod}⚒️ ${yield.gold}🪙`);
    status.textContent = `${position.x}, ${position.y} · ${details.join(' · ')}`;
  }

  function updateUI() {
    if (!started) return;

    const p = game.factions.player;
    const rates = game.getFactionRates('player');
    const pCities = game.cities.filter(c => c.owner === 'player');

    $('stat-gold').textContent = Math.floor(p.gold);
    const goldRateEl = $('stat-gold-rate');
    goldRateEl.textContent = (rates.gold >= 0 ? '+' : '') + rates.gold;
    goldRateEl.classList.toggle('negative', rates.gold < 0);

    $('stat-food-rate').textContent = '+' + rates.food;
    $('stat-prod-rate').textContent = '+' + rates.prod;
    $('stat-sci-rate').textContent = '+' + rates.sci;
    $('stat-cities').textContent = pCities.length;
    $('stat-turn').textContent = game.turn;
    $('stat-turns-left').textContent = game.turnsRemaining;
    const countdown = $('turn-countdown');
    countdown.classList.toggle('urgent', game.turnsRemaining <= 10);
    countdown.setAttribute('aria-label', `${game.turnsRemaining} turns remaining`);
    countdown.title = `${game.turnsRemaining} turns remaining before the ${MiniCiv.TURN_LIMIT}-turn limit`;
    $('stat-score').textContent = game.getFactionScore('player');
    $('emp-rival-score').textContent = game.getFactionScore('ai');
    $('emp-ready').textContent = game.units.filter(unit =>
      unit.owner === 'player' && unit.moves > 0 && !unit.attacked).length;
    $('emp-techs').textContent = `${p.techs.size} / ${MiniCiv.TECHS.length}`;
    renderInventory();
    const isLevelOne = game.mapSizeKey === 'level1';
    const isLevelTwo = game.mapSizeKey === 'level2';
    const hasLevelObjectives = isLevelOne || isLevelTwo;
    $('btn-objectives').classList.toggle('hidden', !hasLevelObjectives);
    $('stat-score-goal').classList.toggle('hidden', hasLevelObjectives);
    $('score-pill').title = hasLevelObjectives ? 'Your Empire Score' : 'Empire Score (reach 200 to win)';
    $('help-goal').innerHTML = isLevelOne
      ? `<strong>Goal:</strong> Complete all five settlement development objectives in Level 1 within ${MiniCiv.TURN_LIMIT} turns while protecting your capital.`
      : (isLevelTwo
        ? `<strong>Goal:</strong> Complete both Level 2 targets within ${MiniCiv.TURN_LIMIT} turns: capture the Crimson capital and build an Academy in your capital. Watch the moving hazards: they advance one tile at the end of each turn and damage units on contact.`
        : `<strong>Goal:</strong> Expand your empire, research technologies, and capture the rival Red Empire's capital — or reach <strong>200 Empire Score</strong> first. Win within ${MiniCiv.TURN_LIMIT} turns.`);
    renderVictoryConditions(isLevelOne, isLevelTwo);
    renderObjectives();
    renderGameProgress(isLevelOne, isLevelTwo);

    // Tech button
    if (p.currentTech) {
      const t = MiniCiv.TECH_MAP[p.currentTech];
      const turnsLeft = rates.sci > 0 ? Math.max(1, Math.ceil((t.cost - p.techProgress) / rates.sci)) : '∞';
      $('tech-btn-label').textContent = `Stage ${t.stage} · ${t.icon} ${t.name} (${turnsLeft}t)`;
      $('tech-progress-fill').style.width = `${Math.min(100, (p.techProgress / t.cost) * 100)}%`;
    } else {
      const unlockedTechs = MiniCiv.TECHS.filter(t =>
        !p.techs.has(t.id) && MiniCiv.isTechUnlocked(p, t));
      const hasResearchMaterials = unlockedTechs.some(t =>
        MiniCiv.hasResourceCost(p.stockpile, t.resourceCost));
      $('tech-btn-label').textContent = p.techs.size === MiniCiv.TECHS.length
        ? '✅ All Techs Learned'
        : (unlockedTechs.length && !hasResearchMaterials ? '📦 Gather Research Materials' : '📜 Choose Tech');
      $('tech-progress-fill').style.width = p.techs.size === MiniCiv.TECHS.length ? '100%' : '0%';
    }

    // End turn pulse when no player units have actions left
    const anyReady = game.hasReadyPlayerUnit();
    $('btn-end-turn').classList.toggle('pulse', !anyReady && game.phase === 'playing');
    $('end-turn-hint').textContent = anyReady ? 'Units ready (Tab)' : 'Space / Enter';

    renderSelectionPanel();
    if (!$('tech-modal').classList.contains('hidden')) {
      renderTechModal();
    }

    // Game over screen
    if (game.phase !== 'playing') {
      $('gameover-overlay').classList.remove('hidden');
      const win = game.phase === 'victory';
      $('go-emblem').textContent = win ? '👑' : '💀';
      $('go-title').textContent = win ? 'Victory!' : 'Defeat';
      $('go-reason').textContent = game.winReason;
      $('go-condition-label').textContent = win ? 'Victory condition' : 'Defeat condition';
      $('go-condition').textContent = game.endCondition;
      $('go-condition').classList.toggle('victory', win);
      $('go-condition').classList.toggle('defeat', !win);
      $('go-title').classList.toggle('victory', win);
      $('go-title').classList.toggle('defeat', !win);
      const progressState = getGameProgress(isLevelOne, isLevelTwo);
      const aCities = game.cities.filter(city => city.owner === 'ai').length;
      const mapName = isLevelOne
        ? 'Level 1 · Frontier'
        : (isLevelTwo ? 'Level 2 · Twin Groves' : `Random ${game.mapSizeKey}`);
      $('go-stats').innerHTML = `
        <div class="kv-item"><span class="kv-label">Scenario</span><span class="kv-value">${mapName}</span></div>
        <div class="kv-item"><span class="kv-label">Turns played</span><span class="kv-value">${game.turn}</span></div>
        <div class="kv-item"><span class="kv-label">Turns remaining</span><span class="kv-value">${game.turnsRemaining}</span></div>
        <div class="kv-item"><span class="kv-label">Your score</span><span class="kv-value">${game.getFactionScore('player')}</span></div>
        <div class="kv-item"><span class="kv-label">Crimson score</span><span class="kv-value">${game.getFactionScore('ai')}</span></div>
        <div class="kv-item"><span class="kv-label">Cities · You / Crimson</span><span class="kv-value">${pCities.length} / ${aCities}</span></div>
        <div class="kv-item"><span class="kv-label">Technologies</span><span class="kv-value">${p.techs.size}/${MiniCiv.TECHS.length}</span></div>
        <div class="kv-item"><span class="kv-label">${progressState.label}</span><span class="kv-value">${progressState.value}</span></div>
      `;
    } else {
      $('gameover-overlay').classList.add('hidden');
    }
  }

  function renderObjectives() {
    const isLevelOne = game.mapSizeKey === 'level1';
    const isLevelTwo = game.mapSizeKey === 'level2';
    if (!isLevelOne && !isLevelTwo) return;
    const objectives = isLevelOne
      ? game.getLevelOneObjectives()
      : game.getLevelTwoObjectives();
    const completed = objectives.filter(objective => objective.complete).length;
    const level = isLevelOne ? 1 : 2;
    $('btn-objectives').textContent = `🎯 ${completed}/${objectives.length}`;
    $('btn-objectives').title = `Level ${level} Objectives: ${completed} of ${objectives.length} complete`;
    $('btn-objectives').setAttribute('aria-label', `Level ${level} objectives, ${completed} of ${objectives.length} complete`);
    $('objective-modal-title').textContent = `🎯 Level ${level} Objectives`;
    $('objective-summary').textContent = isLevelTwo
      ? `${completed} of ${objectives.length} targets complete`
      : `${completed} of ${objectives.length} settlement objectives complete`;
    $('objective-completion-note').textContent = isLevelTwo
      ? 'Both targets are required for victory. Hazards sweep the bridge at each turn end; current and next tiles are marked. Move units clear to avoid damage.'
      : 'Complete every objective to win. Your capital must survive.';
    $('objective-list').innerHTML = objectives.map(objective => `
      <li class="objective-item${objective.complete ? ' complete' : ''}">
        <span class="objective-icon">${objective.complete ? '✓' : objective.icon}</span>
        <span class="objective-copy">
          <strong>${objective.title}</strong>
          <span>${objective.detail}</span>
        </span>
        <span class="objective-progress">${objective.progress}/${objective.target}</span>
      </li>
    `).join('');
  }

  function renderVictoryConditions(isLevelOne, isLevelTwo) {
    const conditions = isLevelOne
      ? [
        ['Victory', 'Complete all five settlement development objectives.'],
        ['Defeat', `Your capital is captured or the ${MiniCiv.TURN_LIMIT}-turn limit expires.`],
      ]
      : (isLevelTwo
        ? [
          ['Victory', 'Capture the Crimson capital and complete an Academy in your capital.'],
          ['Defeat', `Your capital is captured or the ${MiniCiv.TURN_LIMIT}-turn limit expires.`],
        ]
        : [
          ['Victory', 'Capture the Crimson capital or reach 200 Empire Score.'],
          ['Defeat', `Lose your capital or all cities, the Crimson Empire reaches 200 score first, or the ${MiniCiv.TURN_LIMIT}-turn limit expires.`],
        ]);
    $('condition-list').innerHTML = conditions.map(([label, detail]) =>
      `<li><strong>${label}:</strong> ${detail}</li>`).join('');
  }

  function getGameProgress(isLevelOne, isLevelTwo) {
    if (isLevelOne || isLevelTwo) {
      const objectives = isLevelOne
        ? game.getLevelOneObjectives()
        : game.getLevelTwoObjectives();
      const completed = objectives.filter(objective => objective.complete).length;
      const label = isLevelOne ? 'Objectives' : 'Targets';
      return {
        label,
        value: `${completed}/${objectives.length}`,
        percent: (completed / objectives.length) * 100,
        description: `${completed} of ${objectives.length} ${label.toLowerCase()} complete`,
      };
    }

    const score = game.getFactionScore('player');
    return {
      label: 'Score to victory',
      value: `${Math.min(score, MiniCiv.SCORE_VICTORY)}/${MiniCiv.SCORE_VICTORY}`,
      percent: Math.min(100, (score / MiniCiv.SCORE_VICTORY) * 100),
      description: `${score} of ${MiniCiv.SCORE_VICTORY} Empire Score`,
    };
  }

  function renderGameProgress(isLevelOne, isLevelTwo) {
    const progress = getGameProgress(isLevelOne, isLevelTwo);
    $('game-progress-label').textContent = progress.label;
    $('game-progress-value').textContent = progress.value;
    $('game-progress-fill').style.width = `${progress.percent}%`;
    $('game-progress-track').setAttribute('aria-label', `${progress.label}: ${progress.value}`);
    $('game-progress-track').setAttribute('aria-valuenow', String(Math.round(progress.percent)));
    $('game-progress-track').setAttribute('aria-valuetext', progress.description);
  }

  function renderSelectionPanel() {
    const panel = $('selection-panel');
    if (!game.selectedTile) {
      panel.classList.add('hidden');
      return;
    }

    const tile = game.getTile(game.selectedTile.x, game.selectedTile.y);
    if (!tile || !tile.explored.player) {
      panel.classList.add('hidden');
      return;
    }

    panel.classList.remove('hidden');
    const body = $('sel-body');
    const actions = $('sel-actions');
    body.innerHTML = '';
    actions.innerHTML = '';

    const unit = game.selectedUnitId ? game.getUnit(game.selectedUnitId) : null;
    const city = game.selectedCityId ? game.getCity(game.selectedCityId) : null;

    if (unit && (!city || game.selectedUnitId)) {
      const def = MiniCiv.UNITS[unit.type];
      const fac = MiniCiv.FACTIONS[unit.owner];
      $('sel-title').textContent = unit.isLeader
        ? `👑 Commander`
        : `${def.icon} ${def.name}`;
      $('sel-subtitle').textContent = `${fac.name} · (${unit.x}, ${unit.y})`;

      const hpPct = Math.round((unit.hp / unit.maxHp) * 100);
      body.innerHTML = `
        <div class="bar-wrap">
          <div class="bar-top"><span>Health</span><span>${unit.hp} / ${unit.maxHp}</span></div>
          <div class="bar-track"><div class="bar-fill hp" style="width:${hpPct}%"></div></div>
        </div>
        <div class="kv-grid">
          <div class="kv-item"><span class="kv-label">Attack</span><span class="kv-value">${def.atk}</span></div>
          <div class="kv-item"><span class="kv-label">Defense</span><span class="kv-value">${def.def}</span></div>
          <div class="kv-item"><span class="kv-label">Moves</span><span class="kv-value">${unit.moves} / ${unit.maxMoves}</span></div>
          <div class="kv-item"><span class="kv-label">Range</span><span class="kv-value">${def.range}</span></div>
        </div>
        <div style="font-size:12px;color:#b8b1a3;">${def.desc}</div>
      `;

      if (unit.owner === 'player') {
        const resourceTile = game.getCollectibleResourceTile(unit);
        if (resourceTile) {
          const resource = MiniCiv.RESOURCES[resourceTile.resource];
          const canCollect = unit.moves > 0;
          actions.appendChild(makeActionBtn(
            `📦 Collect ${resource.name}`,
            canCollect ? 'Uses turn · removes deposit' : 'Unit has no moves',
            !canCollect,
            () => game.collectResourceWithSelected(),
          ));
        }

        if (def.canSettle) {
          const ok = game.canFoundCityAt(unit.x, unit.y, 'player');
          const btn = makeActionBtn('🏛️ Found City', ok ? 'Press F' : 'Invalid spot', !ok, () => {
            game.settleWithSelectedUnit();
          });
          actions.appendChild(btn);
        }

        if (def.canImprove) {
          const label = document.createElement('div');
          label.className = 'section-label';
          label.textContent = `Improvements (${unit.charges} charges left)`;
          actions.appendChild(label);

          Object.values(MiniCiv.IMPROVEMENTS).forEach(imp => {
            const techOk = !imp.tech || game.factions.player.techs.has(imp.tech);
            if (!techOk) return;
            const terOk = imp.terrains.includes(tile.terrain);
            const ownOk = tile.owner === 'player';
            const freeOk = !tile.cityId && tile.improvement !== imp.id
              && !tile.buildingId && !tile.constructionId && !tile.obstacle;
            const goldOk = game.factions.player.gold >= imp.costGold;
            const canBuild = unit.moves > 0 && terOk && ownOk && freeOk && goldOk;
            let meta = `${imp.costGold}🪙`;
            if (!ownOk) meta = 'Own land only';
            else if (!terOk) meta = imp.terrains.join('/');
            else if (!goldOk) meta = `Need ${imp.costGold}🪙`;
            const btn = makeActionBtn(`${imp.icon} ${imp.name}`, meta, !canBuild, () => {
              game.buildImprovementWithSelected(imp.id);
            });
            actions.appendChild(btn);
          });
        }

        if (city && city.owner === 'player') {
          actions.appendChild(makeActionBtn(`🏛️ Manage ${city.name}`, 'City view', false, () => {
            game.selectedUnitId = null;
            game.selectedCityId = city.id;
            game.reachable.clear();
            game.attackTargets.clear();
            updateUI();
          }));
        }
      }
      return;
    }

    if (city) {
      const fac = MiniCiv.FACTIONS[city.owner];
      const y = game.getCityYields(city);
      $('sel-title').textContent = `${city.isCapital ? '★ ' : '🏛️ '}${city.name}`;
      $('sel-subtitle').textContent = `${fac.name} · Pop ${city.pop}`;

      const hpPct = Math.round((city.hp / city.maxHp) * 100);
      const foodPct = Math.min(100, Math.round((city.food / city.foodNeed) * 100));

      let prodHtml = `<div style="font-size:12px;color:#b8b1a3;">Idle — choose something to build below.</div>`;
      if (city.producing) {
        const item = city.producing;
        const obj = item.kind === 'unit' ? MiniCiv.UNITS[item.id] : MiniCiv.BUILDINGS[item.id];
        const cost = obj.costProd;
        const pct = Math.min(100, Math.round((item.progress / cost) * 100));
        const turnsLeft = Math.max(1, Math.ceil((cost - item.progress) / Math.max(1, y.prod)));
        const site = item.kind === 'building' && Number.isInteger(item.x) && Number.isInteger(item.y)
          ? ` · Tile ${item.x + 1}, ${item.y + 1}`
          : '';
        prodHtml = `
          <div class="bar-wrap">
            <div class="bar-top"><span>${item.kind === 'unit' ? 'Training' : 'Building'}: ${obj.icon} ${obj.name}</span><span>${Math.floor(item.progress)}/${cost}⚒ · ${turnsLeft}t${site}</span></div>
            <div class="bar-track"><div class="bar-fill prod" style="width:${pct}%"></div></div>
          </div>
        `;
      }
      const placementBuilding = game.pendingBuildingPlacement
        && game.pendingBuildingPlacement.cityId === city.id
        ? MiniCiv.BUILDINGS[game.pendingBuildingPlacement.buildingId]
        : null;
      const placementMaterials = placementBuilding
        ? MiniCiv.formatResourceCost(placementBuilding.resourceCost)
        : '';

      body.innerHTML = `
        <div class="bar-wrap">
          <div class="bar-top"><span>City HP</span><span>${city.hp} / ${city.maxHp}</span></div>
          <div class="bar-track"><div class="bar-fill hp" style="width:${hpPct}%"></div></div>
        </div>
        <div class="bar-wrap">
          <div class="bar-top"><span>Growth</span><span>${city.food} / ${city.foodNeed}</span></div>
          <div class="bar-track"><div class="bar-fill food" style="width:${foodPct}%"></div></div>
        </div>
        <div class="kv-grid">
          <div class="kv-item"><span class="kv-label">🌾 Food</span><span class="kv-value">+${y.food}</span></div>
          <div class="kv-item"><span class="kv-label">⚒️ Prod</span><span class="kv-value">+${y.prod}</span></div>
          <div class="kv-item"><span class="kv-label">🪙 Gold</span><span class="kv-value">+${y.gold}</span></div>
          <div class="kv-item"><span class="kv-label">🔬 Science</span><span class="kv-value">+${y.sci}</span></div>
        </div>
        ${city.owner === 'player' ? `${prodHtml}${placementBuilding
          ? `<div style="font-size:12px;color:#f0c45c;">Place ${placementBuilding.name} on a highlighted tile · ${placementBuilding.costProd} Production${placementMaterials ? ` · ${placementMaterials}` : ''}. Materials are spent when placed.</div>`
          : ''}` : ''}
      `;

      if (city.owner === 'player') {
        if (placementBuilding) {
          const label = document.createElement('div');
          label.className = 'section-label';
          label.textContent = 'Choose a highlighted tile';
          actions.appendChild(label);
          actions.appendChild(makeActionBtn('Cancel Placement', 'Esc', false, () => {
            game.cancelBuildingPlacement();
          }));
        } else {
          const uLabel = document.createElement('div');
          uLabel.className = 'section-label';
          uLabel.textContent = 'Train Units (Production)';
          actions.appendChild(uLabel);

          Object.values(MiniCiv.UNITS).forEach(u => {
            if (u.tech && !game.factions.player.techs.has(u.tech)) return;
            const isCur = city.producing && city.producing.kind === 'unit' && city.producing.id === u.id;
            const turns = Math.max(1, Math.ceil(u.costProd / Math.max(1, y.prod)));
            const btn = makeActionBtn(`${u.icon} ${u.name}`, `${turns}t · Buy ${u.costGold}🪙`, false, () => {
              game.setCityProduction(city.id, 'unit', u.id);
            });
            if (isCur) btn.classList.add('active');
            actions.appendChild(btn);

            // Quick buy option
            if (game.factions.player.gold >= u.costGold) {
              const buyBtn = makeActionBtn(`  ↳ Recruit ${u.name} Now`, `-${u.costGold}🪙`, false, () => {
                game.buyUnitInCity(city.id, u.id);
              });
              buyBtn.style.padding = '5px 10px';
              buyBtn.style.fontSize = '11px';
              actions.appendChild(buyBtn);
            }
          });

          const buildingAvailable = b =>
            !b.upgradeFrom
            && !city.buildings.has(b.id)
            && (!b.tech || game.factions.player.techs.has(b.tech));
          const upgradeAvailable = b =>
            !!b.upgradeFrom
            && city.buildings.has(b.upgradeFrom)
            && !city.buildings.has(b.id)
            && (!b.tech || game.factions.player.techs.has(b.tech));
          const addBuildingChoices = (buildings, labelText) => {
            if (!buildings.length) return;
            const bLabel = document.createElement('div');
            bLabel.className = 'section-label';
            bLabel.textContent = labelText;
            actions.appendChild(bLabel);

            buildings.forEach(b => {
              const canPlace = !!game.findBuildingPlacementTile(city, b.id);
              const hasMaterials = MiniCiv.hasResourceCost(game.factions.player.stockpile, b.resourceCost);
              const materialCost = MiniCiv.formatResourceCost(b.resourceCost);
              const isCur = city.producing && city.producing.kind === 'building' && city.producing.id === b.id;
              const turns = Math.max(1, Math.ceil(b.costProd / Math.max(1, y.prod)));
              const btn = makeActionBtn(
                `${b.icon} ${b.name}`,
                `${b.costProd}⚒${materialCost ? ` · ${materialCost}` : ''} · ${turns}t`,
                !canPlace || !hasMaterials,
                () => {
                  game.beginBuildingPlacement(city.id, b.id);
                },
              );
              btn.title = !hasMaterials
                ? `Gather ${MiniCiv.missingResourceCost(game.factions.player.stockpile, b.resourceCost)}. ${b.desc}`
                : (canPlace
                  ? `${b.desc} Cost: ${b.costProd} Production and ${materialCost || 'no materials'}.`
                  : (b.upgradeFrom && !city.buildings.has(b.upgradeFrom)
                    ? `${b.name} needs a completed ${MiniCiv.BUILDINGS[b.upgradeFrom].name} in this city.`
                    : 'No suitable building tile is available in this city’s territory.'));
              if (isCur) btn.classList.add('active');
              actions.appendChild(btn);
            });
          };
          addBuildingChoices(
            Object.values(MiniCiv.BUILDINGS).filter(buildingAvailable),
            'Buildings (Production + Materials)',
          );
          addBuildingChoices(
            Object.values(MiniCiv.BUILDINGS).filter(upgradeAvailable),
            'Building Upgrades',
          );
        }
      }
      return;
    }

    // Plain tile info
    const ter = MiniCiv.TERRAIN[tile.terrain];
    const y = MiniCiv.getTileYield(tile, game.factions.player.techs);
    $('sel-title').textContent = ter.name;
    $('sel-subtitle').textContent = `${tile.owner ? MiniCiv.FACTIONS[tile.owner].name : 'Unclaimed'} · (${tile.x}, ${tile.y})`;

    const extra = [];
    if (tile.resource) extra.push(`${MiniCiv.RESOURCES[tile.resource].icon} ${MiniCiv.RESOURCES[tile.resource].name}`);
    if (tile.obstacle) {
      const obstacle = MiniCiv.OBSTACLES[tile.obstacle];
      extra.push(`${obstacle.icon} ${obstacle.name} · blocks movement`);
    }
    if (tile.improvement) extra.push(`${MiniCiv.IMPROVEMENTS[tile.improvement].icon} ${MiniCiv.IMPROVEMENTS[tile.improvement].name}`);
    if (tile.buildingId) extra.push(`${MiniCiv.BUILDINGS[tile.buildingId].icon} ${MiniCiv.BUILDINGS[tile.buildingId].name}`);
    if (tile.constructionId) extra.push(`🏗️ Building ${MiniCiv.BUILDINGS[tile.constructionId].name}`);

    body.innerHTML = `
      <div class="kv-grid">
        <div class="kv-item"><span class="kv-label">🌾 Food</span><span class="kv-value">${y.food}</span></div>
        <div class="kv-item"><span class="kv-label">⚒️ Prod</span><span class="kv-value">${y.prod}</span></div>
        <div class="kv-item"><span class="kv-label">🪙 Gold</span><span class="kv-value">${y.gold}</span></div>
        <div class="kv-item"><span class="kv-label">🛡️ Defense</span><span class="kv-value">+${ter.defense}%</span></div>
      </div>
      ${extra.length ? `<div style="font-size:12px;color:#f0c45c;">${extra.join(' · ')}</div>` : ''}
    `;
  }

  function makeActionBtn(label, meta, disabled, onClick) {
    const btn = document.createElement('button');
    btn.className = 'action-btn';
    btn.disabled = disabled;
    btn.innerHTML = `<span>${label}</span><span class="action-meta">${meta}</span>`;
    btn.addEventListener('click', onClick);
    return btn;
  }

  function renderInventory() {
    const list = $('inventory-list');
    const stockpile = game.factions.player.stockpile;
    list.innerHTML = '';

    Object.values(MiniCiv.RESOURCES).forEach(resource => {
      const row = document.createElement('div');
      row.className = 'inventory-row';

      const label = document.createElement('span');
      label.textContent = `${resource.icon} ${resource.name}`;
      const count = document.createElement('span');
      count.className = 'inventory-count';
      count.textContent = stockpile[resource.id];

      row.append(label, count);
      list.appendChild(row);
    });
  }

  function toggleInventory() {
    const panel = $('inventory-panel');
    const isOpen = panel.classList.toggle('hidden') === false;
    $('btn-inventory').setAttribute('aria-expanded', String(isOpen));
    if (isOpen) renderInventory();
  }

  function renderTechModal() {
    const list = $('tech-list');
    list.innerHTML = '';
    const p = game.factions.player;
    let activeStage = null;

    MiniCiv.TECHS.forEach(t => {
      if (t.stage !== activeStage) {
        const heading = document.createElement('h3');
        heading.className = 'tech-stage-heading';
        const stageRequirements = MiniCiv.TECH_STAGE_REQUIREMENTS[t.stage] || [];
        const stageUnlocked = stageRequirements.every(id => p.techs.has(id));
        heading.textContent = stageRequirements.length && !stageUnlocked
          ? `${MiniCiv.TECH_STAGES[t.stage]} · Locked until ${MiniCiv.TECH_STAGES[t.stage - 1]} is complete`
          : MiniCiv.TECH_STAGES[t.stage];
        list.appendChild(heading);
        activeStage = t.stage;
      }

      const done = p.techs.has(t.id);
      const active = p.currentTech === t.id;
      const unlocked = MiniCiv.isTechUnlocked(p, t);
      const stageRequirements = MiniCiv.TECH_STAGE_REQUIREMENTS[t.stage] || [];
      const stageUnlocked = stageRequirements.every(id => p.techs.has(id));
      const hasMaterials = MiniCiv.hasResourceCost(p.stockpile, t.resourceCost);
      const materialCost = MiniCiv.formatResourceCost(t.resourceCost);

      const card = document.createElement('div');
      card.className = 'tech-card' + (done ? ' done' : '') + (active ? ' active' : '')
        + ((!unlocked || (!active && !done && !hasMaterials)) ? ' locked' : '');
      const status = done
        ? '✅ Researched'
        : (active
          ? `⏳ ${p.techProgress}/${t.cost} Science`
          : (unlocked
            ? (hasMaterials
              ? `Cost: ${t.cost} Science`
              : `Gather ${MiniCiv.missingResourceCost(p.stockpile, t.resourceCost)}`)
            : (!stageUnlocked
              ? `Locked · Complete ${MiniCiv.TECH_STAGES[t.stage - 1]}`
              : `Needs: ${t.req.map(r => MiniCiv.TECH_MAP[r].name).join(', ')}`)));
      card.innerHTML = `
        <div class="tech-title">${t.icon} ${t.name}</div>
        <div class="tech-cost">${status}</div>
        <div class="tech-effect">${t.effect}${materialCost ? ` Materials: ${materialCost}.` : ''}</div>
      `;
      if (unlocked && !done && hasMaterials) {
        card.addEventListener('click', () => {
          game.selectTech(t.id);
          renderTechModal();
        });
      }
      list.appendChild(card);
    });
  }

  function cycleReadyUnit() {
    if (game.pendingBuildingPlacement) {
      showToast('Cancel building placement before switching units.');
      return;
    }
    const ready = game.units.filter(u => u.owner === 'player' && u.moves > 0 && !u.attacked);
    if (!ready.length) {
      showToast('All units have finished moving this turn.');
      return;
    }
    const u = ready[readyCycleIdx % ready.length];
    readyCycleIdx++;
    game.selectTile(u.x, u.y);
    centerOnTile(u.x, u.y);
  }

  function panMinimap(e) {
    const rect = minimap.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    game.cam.x = nx * game.width * MiniCiv.TILE_SIZE;
    game.cam.y = ny * game.height * MiniCiv.TILE_SIZE;
    clampCamera();
  }

  // Start / restart controls
  function startNewGame() {
    const mapSize = $('opt-map-size').value;
    const difficulty = $('opt-difficulty').value;
    started = true;
    game.reset(mapSize, difficulty);
    keys.clear();
    cameraVelocity.x = 0;
    cameraVelocity.y = 0;
    clampCamera();
    $('inventory-panel').classList.add('hidden');
    $('btn-inventory').setAttribute('aria-expanded', 'false');
    $('objectives-modal').classList.add('hidden');
    $('btn-objectives').setAttribute('aria-expanded', 'false');
    $('start-overlay').classList.add('hidden');
    $('top-hud').classList.remove('hidden');
    $('bottom-right').classList.remove('hidden');
    $('bottom-center').classList.remove('hidden');
    readyCycleIdx = 0;
    $('zoom-label').textContent = `${Math.round(game.cam.zoom * 100)}%`;
    $('btn-toggle-grid').classList.toggle('active', renderer.showGrid);
    $('btn-toggle-grid').setAttribute('aria-pressed', String(renderer.showGrid));
    updateHoverStatus(null);
    updateUI();
    const welcome = mapSize === 'level1'
      ? `Level 1: Complete every settlement objective within ${MiniCiv.TURN_LIMIT} turns while protecting your capital.`
      : (mapSize === 'level2'
        ? `Level 2: Capture the Crimson capital and build an Academy in your capital within ${MiniCiv.TURN_LIMIT} turns. Both targets are required. Watch the marked hazards sweep the bridge each turn.`
        : `Welcome! You have ${MiniCiv.TURN_LIMIT} turns to win. Select your units to explore or click your capital to build.`);
    showToast(welcome);
  }

  function restartCurrentGame() {
    if (!started) return;
    const mapName = game.mapSizeKey === 'level1'
      ? 'Level 1: Frontier'
      : (game.mapSizeKey === 'level2' ? 'Level 2: Twin Groves' : `Random ${game.mapSizeKey}`);
    if (!window.confirm(`Restart ${mapName}? Your current progress will be lost.`)) return;
    $('opt-map-size').value = game.mapSizeKey;
    $('opt-difficulty').value = game.difficulty;
    startNewGame();
  }

  $('btn-start').addEventListener('click', startNewGame);
  $('btn-play-again').addEventListener('click', startNewGame);
  $('btn-restart-current').addEventListener('click', restartCurrentGame);
  $('btn-restart').addEventListener('click', () => {
    $('start-overlay').classList.remove('hidden');
  });

  $('btn-center-capital').addEventListener('click', centerOnCapital);
  $('btn-next-unit').addEventListener('click', cycleReadyUnit);
  $('btn-toggle-grid').addEventListener('click', toggleGrid);
  $('btn-zoom-out').addEventListener('click', () => changeZoom(0.89));
  $('btn-zoom-in').addEventListener('click', () => changeZoom(1.12));
  $('btn-end-turn').addEventListener('click', () => game.endTurn());
  $('btn-inventory').addEventListener('click', toggleInventory);
  $('btn-close-sel').addEventListener('click', () => game.clearSelection());

  $('btn-tech').addEventListener('click', () => {
    renderTechModal();
    $('tech-modal').classList.remove('hidden');
  });
  $('btn-close-tech').addEventListener('click', () => $('tech-modal').classList.add('hidden'));

  $('btn-help').addEventListener('click', () => $('help-modal').classList.remove('hidden'));
  $('btn-close-help').addEventListener('click', () => $('help-modal').classList.add('hidden'));
  $('btn-objectives').addEventListener('click', () => {
    renderObjectives();
    $('objectives-modal').classList.remove('hidden');
    $('btn-objectives').setAttribute('aria-expanded', 'true');
  });
  $('btn-close-objectives').addEventListener('click', () => {
    $('objectives-modal').classList.add('hidden');
    $('btn-objectives').setAttribute('aria-expanded', 'false');
  });

  $('btn-mute').addEventListener('click', () => {
    game.sfx.muted = !game.sfx.muted;
    $('btn-mute').textContent = game.sfx.muted ? '🔇' : '🔊';
  });

  // Canvas pointer events
  canvas.addEventListener('pointerdown', e => {
    if (e.button === 2) {
      game.clearSelection();
      return;
    }
    cameraVelocity.x = 0;
    cameraVelocity.y = 0;
    dragging = true;
    dragMoved = false;
    dragStart = { x: e.clientX, y: e.clientY };
    camStart = { x: game.cam.x, y: game.cam.y };
  });

  window.addEventListener('pointermove', e => {
    if (e.target === canvas) {
      const pos = renderer.screenToTile(game, e.clientX, e.clientY);
      renderer.hoverTile = { x: pos.x, y: pos.y };
      updateHoverStatus(renderer.hoverTile);
    } else if (!dragging) {
      renderer.hoverTile = null;
      updateHoverStatus(null);
    }

    if (miniDragging) {
      panMinimap(e);
      return;
    }
    if (!dragging) return;
    const dx = e.clientX - dragStart.x;
    const dy = e.clientY - dragStart.y;
    if (Math.hypot(dx, dy) > 6) dragMoved = true;
    if (dragMoved) {
      game.cam.x = camStart.x - dx / game.cam.zoom;
      game.cam.y = camStart.y - dy / game.cam.zoom;
      clampCamera();
    }
  });

  window.addEventListener('pointerup', e => {
    if (miniDragging) {
      miniDragging = false;
      return;
    }
    if (dragging && !dragMoved && e.target === canvas) {
      const pos = renderer.screenToTile(game, e.clientX, e.clientY);
      game.handleTileClick(pos.x, pos.y);
    }
    dragging = false;
  });

  canvas.addEventListener('contextmenu', e => e.preventDefault());

  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    changeZoom(e.deltaY < 0 ? 1.12 : 0.89);
  }, { passive: false });

  // Minimap events
  minimap.addEventListener('pointerdown', e => {
    cameraVelocity.x = 0;
    cameraVelocity.y = 0;
    miniDragging = true;
    panMinimap(e);
  });

  // Keyboard shortcuts
  window.addEventListener('keydown', e => {
    if (!started) return;
    const key = e.key.toLowerCase();
    const target = e.target;
    const isTyping = target instanceof HTMLElement
      && (target.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName));
    if (isTyping) return;

    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
      keys.add(key);
      if (key.startsWith('arrow')) e.preventDefault();
    }
    if (e.repeat) return;

    if (e.key === 'Escape') {
      $('tech-modal').classList.add('hidden');
      $('help-modal').classList.add('hidden');
      $('objectives-modal').classList.add('hidden');
      $('btn-objectives').setAttribute('aria-expanded', 'false');
      $('inventory-panel').classList.add('hidden');
      $('btn-inventory').setAttribute('aria-expanded', 'false');
      game.clearSelection();
    } else if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      game.endTurn();
    } else if (e.key.toLowerCase() === 't') {
      const m = $('tech-modal');
      if (m.classList.contains('hidden')) {
        renderTechModal();
        m.classList.remove('hidden');
      } else {
        m.classList.add('hidden');
      }
    } else if (e.key.toLowerCase() === 'h') {
      $('help-modal').classList.toggle('hidden');
    } else if (e.key.toLowerCase() === 'i') {
      toggleInventory();
    } else if (e.key.toLowerCase() === 'f') {
      game.settleWithSelectedUnit();
    } else if (e.key.toLowerCase() === 'c') {
      centerOnCapital();
    } else if (e.key.toLowerCase() === 'g') {
      toggleGrid();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      cycleReadyUnit();
    }
  });

  window.addEventListener('keyup', e => {
    keys.delete(e.key.toLowerCase());
  });

  window.addEventListener('blur', () => keys.clear());
  window.addEventListener('resize', () => {
    renderer.resize();
    clampCamera();
  });

  // Main animation loop
  function frame(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    // Ease camera acceleration and release for smooth, bounded keyboard panning.
    const inputX = Number(keys.has('d') || keys.has('arrowright'))
      - Number(keys.has('a') || keys.has('arrowleft'));
    const inputY = Number(keys.has('s') || keys.has('arrowdown'))
      - Number(keys.has('w') || keys.has('arrowup'));
    const inputLength = Math.hypot(inputX, inputY) || 1;
    const speed = 520 / game.cam.zoom;
    const targetVx = (inputX / inputLength) * speed;
    const targetVy = (inputY / inputLength) * speed;
    const smoothing = 1 - Math.exp(-12 * dt);
    cameraVelocity.x += (targetVx - cameraVelocity.x) * smoothing;
    cameraVelocity.y += (targetVy - cameraVelocity.y) * smoothing;

    if (Math.abs(cameraVelocity.x) > 0.1 || Math.abs(cameraVelocity.y) > 0.1) {
      game.cam.x += cameraVelocity.x * dt;
      game.cam.y += cameraVelocity.y * dt;
      const previousX = game.cam.x;
      const previousY = game.cam.y;
      clampCamera();
      if (game.cam.x !== previousX) cameraVelocity.x = 0;
      if (game.cam.y !== previousY) cameraVelocity.y = 0;
    }

    game.update(dt);
    renderer.render(game, dt);
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
