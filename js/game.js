window.MiniCiv = window.MiniCiv || {};

(function () {
  // Subtle procedural Web Audio sound effects (no external assets needed)
  class SoundFX {
    constructor() {
      this.ctx = null;
      this.muted = false;
    }
    ensure() {
      if (!this.ctx && (window.AudioContext || window.webkitAudioContext)) {
        this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }
    beep(freq, dur, type = 'sine', gainVal = 0.06, slideTo = null) {
      if (this.muted) return;
      this.ensure();
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + dur);
      gain.gain.setValueAtTime(gainVal, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + dur);
    }
    click() { this.beep(520, 0.05, 'triangle', 0.04, 420); }
    move() { this.beep(260, 0.08, 'sine', 0.05, 340); }
    attack() { this.beep(170, 0.14, 'sawtooth', 0.07, 70); }
    build() { this.beep(420, 0.12, 'triangle', 0.06, 620); }
    found() {
      this.beep(392, 0.14, 'triangle', 0.06);
      setTimeout(() => this.beep(523, 0.22, 'triangle', 0.06), 90);
    }
    turn() {
      this.beep(330, 0.09, 'sine', 0.05);
      setTimeout(() => this.beep(440, 0.14, 'sine', 0.05), 75);
    }
    tech() {
      this.beep(523, 0.12, 'triangle', 0.06);
      setTimeout(() => this.beep(659, 0.12, 'triangle', 0.06), 100);
      setTimeout(() => this.beep(784, 0.24, 'triangle', 0.06), 200);
    }
  }

  class Game {
    constructor() {
      this.sfx = new SoundFX();
      this.nextId = 1;
      this.onUIUpdate = null;
      this.reset('medium', 'normal');
    }

    reset(mapSizeKey = 'medium', difficulty = 'normal') {
      const isLevelOne = mapSizeKey === 'level1';
      const isLevelTwo = mapSizeKey === 'level2';
      const size = isLevelOne
        ? MiniCiv.MAP_SIZES.small
        : (isLevelTwo ? MiniCiv.MAP_SIZES.medium : (MiniCiv.MAP_SIZES[mapSizeKey] || MiniCiv.MAP_SIZES.medium));
      this.mapSizeKey = mapSizeKey;
      this.difficulty = difficulty;
      this.nextId = 1;
      this.turn = 1;
      this.turnsRemaining = MiniCiv.TURN_LIMIT;
      this.phase = 'playing'; // 'playing' | 'victory' | 'defeat'
      this.winner = null;
      this.winReason = '';
      this.endCondition = '';
      this.levelTwoEnemyCapitalId = null;

      const mapData = isLevelOne
        ? MiniCiv.generateLevelOneMap()
        : (isLevelTwo
          ? MiniCiv.generateLevelTwoMap()
          : MiniCiv.generateMap(size.w, size.h));
      this.width = mapData.width;
      this.height = mapData.height;
      this.tiles = mapData.tiles;
      this.hazards = isLevelTwo ? this.createLevelTwoHazards(mapData) : [];

      this.factions = {
        player: this.createFaction('player'),
        ai: this.createFaction('ai'),
      };

      this.units = [];
      this.cities = [];
      this.floatingTexts = [];
      this.particles = [];
      this.toasts = [];

      // Selection state
      this.selectedTile = null;
      this.selectedUnitId = null;
      this.selectedCityId = null;
      this.reachable = new Map(); // "x,y" -> cost
      this.movementPaths = new Map();
      this.attackTargets = new Set(); // "x,y"
      this.pendingBuildingPlacement = null;

      // Camera (center world px)
      this.cam = {
        x: mapData.pStart.x * MiniCiv.TILE_SIZE + MiniCiv.TILE_SIZE / 2,
        y: mapData.pStart.y * MiniCiv.TILE_SIZE + MiniCiv.TILE_SIZE / 2,
        zoom: 1,
      };

      // Spawn starting capitals & units
      this.foundCity(mapData.pStart.x, mapData.pStart.y, 'player', true);
      const playerLeader = this.spawnNear(mapData.pStart.x, mapData.pStart.y, 'warrior', 'player');
      if (playerLeader) playerLeader.isLeader = true;
      this.spawnNear(mapData.pStart.x, mapData.pStart.y, 'scout', 'player');
      this.spawnNear(mapData.pStart.x, mapData.pStart.y, 'builder', 'player');

      const enemyCapital = this.foundCity(mapData.aStart.x, mapData.aStart.y, 'ai', true);
      if (isLevelTwo) this.levelTwoEnemyCapitalId = enemyCapital.id;
      this.spawnNear(mapData.aStart.x, mapData.aStart.y, 'warrior', 'ai');
      this.spawnNear(mapData.aStart.x, mapData.aStart.y, 'scout', 'ai');
      if (difficulty === 'hard') {
        this.spawnNear(mapData.aStart.x, mapData.aStart.y, 'warrior', 'ai');
        this.factions.ai.gold += 60;
      }
      if (isLevelTwo) {
        this.factions.ai.techs.add('agriculture');
        this.factions.ai.techs.add('archery');
        this.factions.ai.gold += 100;
        this.spawnNear(mapData.aStart.x, mapData.aStart.y, 'warrior', 'ai');
        this.spawnNear(mapData.aStart.x, mapData.aStart.y, 'archer', 'ai');
      }

      this.updateVision('player');
      this.updateVision('ai');
      this.selectTile(
        playerLeader ? playerLeader.x : mapData.pStart.x,
        playerLeader ? playerLeader.y : mapData.pStart.y,
      );
      this.emitUI();
    }

    canPlaceBuildingAt(cityId, x, y, buildingId = null) {
      const city = this.getCity(cityId);
      const tile = this.getTile(x, y);
      const building = buildingId ? MiniCiv.BUILDINGS[buildingId] : null;
      const validTile = !!city && !!tile
        && tile.owner === city.owner
        && tile.cityId === city.id
        && MiniCiv.TERRAIN[tile.terrain].passable
        && !tile.obstacle
        && !this.getCityAt(x, y)
        && !this.getUnitAt(x, y)
        && !tile.resource
        && !tile.improvement
        && !tile.constructionId;
      if (!validTile) return false;
      if (building && building.upgradeFrom) {
        return tile.buildingId === building.upgradeFrom && city.buildings.has(building.upgradeFrom);
      }
      return !tile.buildingId;
    }

    findBuildingPlacementTile(city, buildingId = null) {
      if (!city) return null;
      let nearest = null;
      let nearestDistance = Infinity;
      for (let y = 0; y < this.height; y++) {
        for (let x = 0; x < this.width; x++) {
          if (!this.canPlaceBuildingAt(city.id, x, y, buildingId)) continue;
          const distance = Math.hypot(x - city.x, y - city.y);
          if (distance < nearestDistance) {
            nearest = this.getTile(x, y);
            nearestDistance = distance;
          }
        }
      }
      return nearest;
    }

    beginBuildingPlacement(cityId, buildingId) {
      const city = this.getCity(cityId);
      const building = MiniCiv.BUILDINGS[buildingId];
      if (!city || city.owner !== 'player' || !building
        || city.buildings.has(buildingId)
        || (building.tech && !this.factions.player.techs.has(building.tech))) return;
      const missingMaterials = MiniCiv.missingResourceCost(
        this.factions.player.stockpile,
        building.resourceCost,
      );
      if (missingMaterials) {
        this.toast(`Need ${missingMaterials} to construct ${building.name}.`);
        return;
      }
      if (!this.findBuildingPlacementTile(city, buildingId)) {
        this.toast(building.upgradeFrom
          ? `Build ${MiniCiv.BUILDINGS[building.upgradeFrom].name} in ${city.name} before upgrading it.`
          : `No open tile in ${city.name}'s territory for a building.`);
        return;
      }

      this.pendingBuildingPlacement = { cityId, buildingId };
      this.toast(building.upgradeFrom
        ? `Choose ${city.name}'s ${MiniCiv.BUILDINGS[building.upgradeFrom].name} to upgrade to ${building.name}.`
        : `Choose an open tile in ${city.name} to place ${building.name}.`);
      this.emitUI();
    }

    cancelBuildingPlacement() {
      if (!this.pendingBuildingPlacement) return;
      this.pendingBuildingPlacement = null;
      this.emitUI();
    }

    placeBuildingAt(x, y) {
      const placement = this.pendingBuildingPlacement;
      if (!placement) return false;
      if (!this.canPlaceBuildingAt(placement.cityId, x, y, placement.buildingId)) {
        this.toast('Choose a highlighted building site in the selected city’s territory.');
        return false;
      }

      const city = this.getCity(placement.cityId);
      const building = MiniCiv.BUILDINGS[placement.buildingId];
      if (!city || !building) {
        this.pendingBuildingPlacement = null;
        this.emitUI();
        return false;
      }
      const missingMaterials = MiniCiv.missingResourceCost(
        this.factions.player.stockpile,
        building.resourceCost,
      );
      if (missingMaterials) {
        this.toast(`Need ${missingMaterials} to construct ${building.name}.`);
        return false;
      }
      MiniCiv.spendResourceCost(this.factions.player.stockpile, building.resourceCost);

      if (city.producing && city.producing.kind === 'building') {
        const oldSite = this.getTile(city.producing.x, city.producing.y);
        if (oldSite && oldSite.constructionId === city.producing.id) {
          oldSite.constructionId = null;
        }
      }

      city.producing = {
        kind: 'building',
        id: building.id,
        progress: 0,
        x,
        y,
      };
      this.getTile(x, y).constructionId = building.id;
      this.pendingBuildingPlacement = null;
      this.sfx.click();
      const materialCost = MiniCiv.formatResourceCost(building.resourceCost);
      this.toast(`${building.name} placed · ${building.costProd} Production${materialCost ? ` · ${materialCost} materials` : ''}.`);
      this.emitUI();
      return true;
    }

    createFaction(id) {
      return {
        id,
        gold: id === 'player' ? 60 : 50,
        stockpile: Object.keys(MiniCiv.RESOURCES).reduce((inventory, resourceId) => {
          inventory[resourceId] = 0;
          return inventory;
        }, {}),
        fundedTechs: new Set(),
        techs: new Set(),
        collectedResourceTypes: new Set(),
        currentTech: id === 'player' ? 'agriculture' : 'mining',
        techProgress: 0,
        cityNameIdx: 0,
        battlesWon: 0,
      };
    }

    inBounds(x, y) {
      return x >= 0 && y >= 0 && x < this.width && y < this.height;
    }

    getTile(x, y) {
      if (!this.inBounds(x, y)) return null;
      return this.tiles[y][x];
    }

    createLevelTwoHazards(mapData) {
      const midY = Math.floor(mapData.height / 2);
      return [midY, midY + 1].map((y, lane) => {
        const path = [];
        for (let x = 7; x < mapData.width - 7; x++) {
          const tile = mapData.tiles[y] && mapData.tiles[y][x];
          if (tile && MiniCiv.TERRAIN[tile.terrain].passable && !tile.obstacle) {
            path.push({ x, y });
          }
        }
        if (path.length < 2) return null;

        const index = lane === 0 ? Math.min(2, path.length - 1) : Math.max(0, path.length - 3);
        const direction = lane === 0 ? 1 : -1;
        const position = path[index];
        return {
          name: lane === 0 ? 'Dust Devil' : 'Firestorm',
          path,
          index,
          direction,
          x: position.x,
          y: position.y,
          renderX: position.x,
          renderY: position.y,
        };
      }).filter(Boolean);
    }

    getUnitAt(x, y) {
      return this.units.find(u => u.x === x && u.y === y) || null;
    }

    getCityAt(x, y) {
      return this.cities.find(c => c.x === x && c.y === y) || null;
    }

    getUnit(id) {
      return this.units.find(u => u.id === id) || null;
    }

    getCity(id) {
      return this.cities.find(c => c.id === id) || null;
    }

    spawnUnit(x, y, type, owner) {
      const def = MiniCiv.UNITS[type];
      const u = {
        id: this.nextId++,
        type,
        owner,
        x,
        y,
        renderX: x,
        renderY: y,
        hp: def.hp,
        maxHp: def.hp,
        moves: def.moves,
        maxMoves: def.moves,
        renderPath: [],
        attackAnim: 0,
        attackDirX: 0,
        attackDirY: 0,
        hitFlash: 0,
        attacked: false,
        charges: def.charges || 0,
      };
      this.units.push(u);
      return u;
    }

    spawnNear(cx, cy, type, owner) {
      const offsets = [
        [0, 0], [1, 0], [-1, 0], [0, 1], [0, -1],
        [1, 1], [-1, 1], [1, -1], [-1, -1],
        [2, 0], [-2, 0], [0, 2], [0, -2],
      ];
      for (const [dx, dy] of offsets) {
        const nx = cx + dx;
        const ny = cy + dy;
        const t = this.getTile(nx, ny);
        if (!t || !MiniCiv.TERRAIN[t.terrain].passable || t.obstacle) continue;
        if (this.getUnitAt(nx, ny)) continue;
        // Avoid placing non-garrison directly on empty spots if capital wants adjacent units
        if (dx === 0 && dy === 0 && this.getCityAt(nx, ny)) continue;
        return this.spawnUnit(nx, ny, type, owner);
      }
      return null;
    }

    canFoundCityAt(x, y, owner) {
      const t = this.getTile(x, y);
      if (!t || !MiniCiv.TERRAIN[t.terrain].passable || t.obstacle) return false;
      if (t.buildingId || t.constructionId) return false;
      if (this.getCityAt(x, y)) return false;
      // Cannot settle within 2 tiles (distance < 3) of another city
      for (const c of this.cities) {
        const dist = Math.max(Math.abs(c.x - x), Math.abs(c.y - y));
        if (dist < 3) return false;
      }
      if (t.owner && t.owner !== owner) return false;
      return true;
    }

    foundCity(x, y, owner, isCapital = false) {
      const faction = this.factions[owner];
      const fDef = MiniCiv.FACTIONS[owner];
      const name = fDef.cityNames[faction.cityNameIdx % fDef.cityNames.length];
      faction.cityNameIdx++;

      const city = {
        id: this.nextId++,
        name,
        owner,
        x,
        y,
        isCapital,
        pop: 1,
        food: 0,
        foodNeed: 18,
        hp: 120,
        maxHp: 120,
        buildings: new Set(),
        producing: isCapital ? null : { kind: 'unit', id: 'warrior', progress: 0 },
      };
      this.cities.push(city);

      const tile = this.getTile(x, y);
      tile.cityId = city.id;
      tile.improvement = null;
      this.claimTerritory(city, 1);

      if (owner === 'player') {
        this.addFloatingText(x, y, `Founded ${name}!`, '#f7d883');
        if (!isCapital) {
          this.sfx.found();
          this.toast(`🏛️ Founded new city: ${name}!`);
        }
      }
      this.updateVision(owner);
      return city;
    }

    claimTerritory(city, radius) {
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const t = this.getTile(city.x + dx, city.y + dy);
          if (!t) continue;
          if (Math.hypot(dx, dy) <= radius + 0.45) {
            if (!t.owner) {
              t.owner = city.owner;
              t.cityId = city.id;
            }
          }
        }
      }
    }

    getCityTiles(city) {
      const result = [];
      for (let y = 0; y < this.height; y++) {
        for (let x = 0; x < this.width; x++) {
          const t = this.tiles[y][x];
          if (t.cityId === city.id) result.push(t);
        }
      }
      return result;
    }

    getCityYields(city) {
      const faction = this.factions[city.owner];
      let food = 2; // City center base
      let prod = 3;
      let gold = 2;
      let sci = city.isCapital ? 4 : 2;

      const owned = this.getCityTiles(city);
      for (const t of owned) {
        if ((t.x === city.x && t.y === city.y) || t.obstacle) continue;
        const yld = MiniCiv.getTileYield(t, faction.techs);
        food += yld.food;
        prod += yld.prod;
        gold += yld.gold;
      }

      if (faction.techs.has('agriculture')) food += 1;

      // Population bonus
      prod += Math.floor(city.pop * 0.8);
      gold += city.pop;
      sci += Math.floor(city.pop * 0.7);

      // Buildings
      for (const bId of city.buildings) {
        const b = MiniCiv.BUILDINGS[bId];
        food += b.food;
        prod += b.prod;
        gold += b.gold;
        sci += b.sci;
      }

      if (faction.techs.has('engineering')) {
        prod += 2;
        sci += 2;
      }

      // Food consumption by population
      const foodNet = Math.max(1, food - (city.pop - 1));
      return { food: foodNet, prod, gold, sci };
    }

    getFactionRates(owner) {
      let gold = 0;
      let food = 0;
      let prod = 0;
      let sci = 0;
      for (const c of this.cities) {
        if (c.owner !== owner) continue;
        const y = this.getCityYields(c);
        gold += y.gold;
        food += y.food;
        prod += y.prod;
        sci += y.sci;
      }
      // Small unit upkeep for large armies
      const militaryCount = this.units.filter(u => u.owner === owner && MiniCiv.UNITS[u.type].atk > 0).length;
      const upkeep = Math.max(0, militaryCount - 2);
      gold -= upkeep;
      return { gold, food, prod, sci, upkeep };
    }

    getFactionScore(owner) {
      const myCities = this.cities.filter(c => c.owner === owner);
      let score = myCities.length * 18;
      for (const c of myCities) {
        score += c.pop * 5 + c.buildings.size * 8;
      }
      score += this.factions[owner].techs.size * 12;
      score += this.factions[owner].battlesWon * 4;
      return score;
    }

    updateVision(owner) {
      // Clear current visibility
      for (let y = 0; y < this.height; y++) {
        for (let x = 0; x < this.width; x++) {
          this.tiles[y][x].visible[owner] = false;
        }
      }

      const reveal = (cx, cy, r) => {
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            const t = this.getTile(cx + dx, cy + dy);
            if (!t) continue;
            if (Math.hypot(dx, dy) <= r + 0.35) {
              t.visible[owner] = true;
              t.explored[owner] = true;
            }
          }
        }
      };

      for (const c of this.cities) {
        if (c.owner !== owner) continue;
        reveal(c.x, c.y, 2);
      }
      for (const u of this.units) {
        if (u.owner !== owner) continue;
        reveal(u.x, u.y, MiniCiv.UNITS[u.type].vision);
      }
    }

    computeUnitRanges(unit) {
      this.reachable = new Map();
      this.movementPaths = new Map();
      this.attackTargets = new Set();
      if (!unit || unit.owner !== 'player') return;

      const def = MiniCiv.UNITS[unit.type];

      // Reachable movement tiles (BFS / Dijkstra)
      if (unit.moves > 0) {
        const best = new Map();
        const queue = [{ x: unit.x, y: unit.y, cost: 0, path: [] }];
        best.set(`${unit.x},${unit.y}`, 0);

        while (queue.length) {
          queue.sort((a, b) => a.cost - b.cost);
          const cur = queue.shift();
          if (cur.cost !== best.get(`${cur.x},${cur.y}`)) continue;
          const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
          for (const [dx, dy] of dirs) {
            const nx = cur.x + dx;
            const ny = cur.y + dy;
            const tile = this.getTile(nx, ny);
            if (!tile) continue;
            const ter = MiniCiv.TERRAIN[tile.terrain];
            if (!ter.passable || tile.obstacle) continue;
            const occUnit = this.getUnitAt(nx, ny);
            if (occUnit) continue;
            const occCity = this.getCityAt(nx, ny);
            if (occCity && occCity.owner !== unit.owner) continue;

            const stepCost = cur.cost === 0 && ter.moveCost > unit.moves ? unit.moves : ter.moveCost;
            const newCost = cur.cost + stepCost;
            if (newCost > unit.moves) continue;

            const key = `${nx},${ny}`;
            if (!best.has(key) || newCost < best.get(key)) {
              const path = [...cur.path, { x: nx, y: ny }];
              best.set(key, newCost);
              this.reachable.set(key, newCost);
              this.movementPaths.set(key, path);
              queue.push({ x: nx, y: ny, cost: newCost, path });
            }
          }
        }
      }

      // Attack targets
      if (!unit.attacked && def.atk > 0 && unit.moves > 0) {
        const range = def.range;
        for (let dy = -range; dy <= range; dy++) {
          for (let dx = -range; dx <= range; dx++) {
            const dist = Math.max(Math.abs(dx), Math.abs(dy));
            if (dist === 0 || dist > range) continue;
            const nx = unit.x + dx;
            const ny = unit.y + dy;
            const tile = this.getTile(nx, ny);
            if (!tile || !tile.visible.player) continue;
            const enemyUnit = this.getUnitAt(nx, ny);
            const enemyCity = this.getCityAt(nx, ny);
            if ((enemyUnit && enemyUnit.owner !== 'player') || (enemyCity && enemyCity.owner !== 'player')) {
              this.attackTargets.add(`${nx},${ny}`);
            }
          }
        }
      }
    }

    selectTile(x, y) {
      if (!this.inBounds(x, y)) return;
      this.selectedTile = { x, y };
      const unit = this.getUnitAt(x, y);
      const city = this.getCityAt(x, y);

      if (unit && unit.owner === 'player') {
        this.selectedUnitId = unit.id;
        this.selectedCityId = city ? city.id : null;
        this.computeUnitRanges(unit);
      } else if (city && city.owner === 'player') {
        this.selectedUnitId = null;
        this.selectedCityId = city.id;
        this.reachable.clear();
        this.movementPaths.clear();
        this.attackTargets.clear();
      } else {
        this.selectedUnitId = unit && this.getTile(x, y).visible.player ? unit.id : null;
        this.selectedCityId = city && this.getTile(x, y).visible.player ? city.id : null;
        this.reachable.clear();
        this.movementPaths.clear();
        this.attackTargets.clear();
      }
      this.emitUI();
    }

    clearSelection() {
      this.selectedTile = null;
      this.selectedUnitId = null;
      this.selectedCityId = null;
      this.pendingBuildingPlacement = null;
      this.reachable.clear();
      this.movementPaths.clear();
      this.attackTargets.clear();
      this.emitUI();
    }

    handleTileClick(x, y) {
      if (this.phase !== 'playing') return;
      if (!this.inBounds(x, y)) return;
      if (this.pendingBuildingPlacement) {
        this.placeBuildingAt(x, y);
        return;
      }

      const key = `${x},${y}`;
      const selUnit = this.selectedUnitId ? this.getUnit(this.selectedUnitId) : null;

      // If clicking an attack target for the currently selected player unit
      if (selUnit && selUnit.owner === 'player' && this.attackTargets.has(key)) {
        this.performAttack(selUnit, x, y);
        if (selUnit.hp > 0) this.computeUnitRanges(selUnit);
        else this.clearSelection();
        this.emitUI();
        return;
      }

      // If clicking a reachable movement tile
      if (selUnit && selUnit.owner === 'player' && this.reachable.has(key)) {
        const cost = this.reachable.get(key);
        const path = this.movementPaths.get(key);
        if (!this.moveUnit(selUnit, x, y, cost, path)) {
          this.toast('That route is blocked. Choose another tile.');
          this.computeUnitRanges(selUnit);
          this.emitUI();
          return;
        }
        this.selectTile(x, y);
        return;
      }

      // Otherwise toggle between unit and city on the same tile when clicking repeatedly
      const unitHere = this.getUnitAt(x, y);
      const cityHere = this.getCityAt(x, y);
      if (unitHere && cityHere && unitHere.owner === 'player' && cityHere.owner === 'player' &&
          this.selectedTile && this.selectedTile.x === x && this.selectedTile.y === y) {
        if (this.selectedUnitId === unitHere.id) {
          this.selectedUnitId = null;
          this.selectedCityId = cityHere.id;
          this.reachable.clear();
          this.movementPaths.clear();
          this.attackTargets.clear();
        } else {
          this.selectedUnitId = unitHere.id;
          this.selectedCityId = null;
          this.computeUnitRanges(unitHere);
        }
        this.sfx.click();
        this.emitUI();
        return;
      }

      this.sfx.click();
      this.selectTile(x, y);
    }

    moveUnit(unit, x, y, cost, path = null) {
      if (!unit || !this.units.includes(unit) || !Number.isFinite(cost)
        || cost <= 0 || cost > unit.moves) return false;
      const movementPath = path || [{ x, y }];
      if (!movementPath.length) return false;

      let previous = { x: unit.x, y: unit.y };
      let pathCost = 0;
      for (const step of movementPath) {
        const tile = this.getTile(step.x, step.y);
        if (Math.abs(step.x - previous.x) + Math.abs(step.y - previous.y) !== 1
          || !tile || !MiniCiv.TERRAIN[tile.terrain].passable || tile.obstacle) return false;
        const occupyingUnit = this.getUnitAt(step.x, step.y);
        const occupyingCity = this.getCityAt(step.x, step.y);
        if ((occupyingUnit && occupyingUnit.id !== unit.id)
          || (occupyingCity && occupyingCity.owner !== unit.owner)) return false;
        const moveCost = MiniCiv.TERRAIN[tile.terrain].moveCost;
        pathCost += pathCost === 0 && moveCost > unit.moves ? unit.moves : moveCost;
        previous = step;
      }

      if (previous.x !== x || previous.y !== y
        || (unit.owner === 'player' && pathCost !== cost)) return false;
      unit.renderPath.push(...movementPath.map(step => ({ x: step.x, y: step.y })));
      unit.x = x;
      unit.y = y;
      unit.moves = Math.max(0, unit.moves - cost);
      this.updateVision(unit.owner);
      if (unit.owner === 'player') {
        this.sfx.move();
      }
      for (const step of movementPath) {
        const hazard = this.hazards.find(current => current.x === step.x && current.y === step.y);
        if (hazard) this.applyHazardCollision(unit, hazard, 18, step);
        if (unit.hp <= 0) break;
      }
      return true;
    }

    applyHazardCollision(unit, hazard, damage, position = unit) {
      if (!unit || unit.hp <= 0) return;
      unit.hp = Math.max(0, unit.hp - damage);
      unit.hitFlash = 0.24;
      this.addFloatingText(position.x, position.y, `-${damage}`, '#ffad4d');
      this.spawnBurst(position.x, position.y, '#ff9c43', 8);

      if (unit.owner === 'player') {
        const unitName = MiniCiv.UNITS[unit.type].name;
        this.toast(`⚠️ ${hazard.name} struck your ${unitName} for ${damage} damage.`);
      }

      if (unit.hp === 0) {
        unit.moves = 0;
        unit.attacked = true;
        this.units = this.units.filter(current => current.id !== unit.id);
        if (this.selectedUnitId === unit.id) {
          this.selectedTile = null;
          this.selectedUnitId = null;
          this.selectedCityId = null;
          this.reachable.clear();
          this.movementPaths.clear();
          this.attackTargets.clear();
        }
        this.updateVision(unit.owner);
        if (unit.owner === 'player') {
          this.toast(`💥 Your ${MiniCiv.UNITS[unit.type].name} was lost to the ${hazard.name}.`);
        }
      }
    }

    advanceHazards() {
      for (const hazard of this.hazards) {
        let nextIndex = hazard.index + hazard.direction;
        if (nextIndex < 0 || nextIndex >= hazard.path.length) {
          hazard.direction *= -1;
          nextIndex = hazard.index + hazard.direction;
        }

        hazard.index = nextIndex;
        const position = hazard.path[hazard.index];
        hazard.x = position.x;
        hazard.y = position.y;
        const unit = this.getUnitAt(position.x, position.y);
        if (unit) this.applyHazardCollision(unit, hazard, 24);
      }
    }

    performAttack(attacker, tx, ty) {
      const aDef = MiniCiv.UNITS[attacker.type];
      const aFaction = this.factions[attacker.owner];
      const targetUnit = this.getUnitAt(tx, ty);
      const targetCity = this.getCityAt(tx, ty);
      const targetTile = this.getTile(tx, ty);
      const terBonus = MiniCiv.TERRAIN[targetTile.terrain].defense / 100;
      const techBonus = aFaction.techs.has('bronzeWorking') ? 1.15 : 1.0;

      const jitter = 0.9 + Math.random() * 0.2;
      attacker.attacked = true;
      attacker.moves = 0;
      const attackLength = Math.hypot(tx - attacker.x, ty - attacker.y) || 1;
      attacker.attackDirX = (tx - attacker.x) / attackLength;
      attacker.attackDirY = (ty - attacker.y) / attackLength;
      attacker.attackAnim = 0.24;

      if (attacker.owner === 'player' || targetTile.visible.player) {
        this.sfx.attack();
        this.spawnBurst(tx, ty, '#ff7361', 10);
      }

      if (targetUnit) {
        const dDef = MiniCiv.UNITS[targetUnit.type];
        const effectiveDef = dDef.def * (1 + terBonus);
        const dmg = Math.max(10, Math.round((aDef.atk * techBonus - effectiveDef * 0.42) * jitter));
        targetUnit.hp -= dmg;
        targetUnit.hitFlash = 0.24;
        this.addFloatingText(tx, ty, `-${dmg}`, '#ff786e');

        if (targetUnit.hp <= 0) {
          this.units = this.units.filter(u => u.id !== targetUnit.id);
          aFaction.battlesWon++;
          if (attacker.owner === 'player') {
            this.toast(`⚔️ Defeated enemy ${dDef.name}!`);
          }
          // Melee attacker advances onto cleared tile if no enemy city stands there
          if (aDef.range === 1 && (!targetCity || targetCity.owner === attacker.owner)) {
            attacker.renderPath.push({ x: tx, y: ty });
            attacker.x = tx;
            attacker.y = ty;
            this.updateVision(attacker.owner);
          }
        } else if (aDef.range === 1 && dDef.def > 0) {
          // Melee counter-attack
          const counter = Math.max(6, Math.round((dDef.def * 0.55 - aDef.def * 0.22) * (0.9 + Math.random() * 0.2)));
          attacker.hp -= counter;
          attacker.hitFlash = 0.24;
          this.addFloatingText(attacker.x, attacker.y, `-${counter}`, '#ffb36b');
          if (attacker.hp <= 0) {
            this.units = this.units.filter(u => u.id !== attacker.id);
            this.factions[targetUnit.owner].battlesWon++;
          }
        }
      } else if (targetCity) {
        const wallBonus = targetCity.buildings.has('walls') ? 0.72 : 1.0;
        const dmg = Math.max(12, Math.round(aDef.atk * techBonus * wallBonus * 1.05 * jitter));
        targetCity.hp -= dmg;
        this.addFloatingText(tx, ty, `-${dmg}`, '#ff946b');

        if (targetCity.hp <= 0) {
          this.captureCity(targetCity, attacker.owner);
          if (aDef.range === 1) {
            attacker.renderPath.push({ x: tx, y: ty });
            attacker.x = tx;
            attacker.y = ty;
          }
        } else if (aDef.range === 1) {
          // City garrison returns fire against melee sieges
          const cityRetal = Math.round((10 + (targetCity.buildings.has('walls') ? 6 : 0)) * (0.85 + Math.random() * 0.3));
          attacker.hp -= cityRetal;
          attacker.hitFlash = 0.24;
          this.addFloatingText(attacker.x, attacker.y, `-${cityRetal}`, '#ffb36b');
          if (attacker.hp <= 0) {
            this.units = this.units.filter(u => u.id !== attacker.id);
          }
        }
      }

      this.updateVision('player');
      this.updateVision('ai');
      this.checkVictory();
      if (this.phase === 'playing') this.emitUI();
    }

    captureCity(city, newOwner) {
      const wasCapital = city.isCapital;
      const oldOwner = city.owner;
      city.owner = newOwner;
      city.hp = Math.round(city.maxHp * 0.5);
      if (city.producing && city.producing.kind === 'building') {
        const site = this.getTile(city.producing.x, city.producing.y);
        if (site && site.constructionId === city.producing.id) {
          site.constructionId = null;
        }
      }
      city.producing = null;
      for (const t of this.getCityTiles(city)) {
        t.owner = newOwner;
      }
      this.factions[newOwner].battlesWon += 2;
      this.addFloatingText(city.x, city.y, 'CAPTURED!', '#ffe07d');
      this.sfx.found();
      this.toast(newOwner === 'player'
        ? `🏆 Captured ${city.name}!`
        : `⚠️ ${city.name} has fallen to the Crimson Empire!`);

      if (wasCapital && newOwner === 'player'
        && this.mapSizeKey !== 'level1' && this.mapSizeKey !== 'level2') {
        this.endGame('victory', `You captured the enemy capital of ${city.name}!`, 'Captured the Crimson capital');
      } else if (wasCapital && oldOwner === 'player') {
        this.endGame('defeat', `Your capital of ${city.name} was captured.`, 'Your capital was captured');
      }
    }

    settleWithSelectedUnit() {
      const u = this.selectedUnitId ? this.getUnit(this.selectedUnitId) : null;
      if (!u || u.owner !== 'player' || !MiniCiv.UNITS[u.type].canSettle) return;
      if (!this.canFoundCityAt(u.x, u.y, 'player')) {
        this.toast('Too close to another city or invalid terrain.');
        return;
      }
      const x = u.x;
      const y = u.y;
      this.units = this.units.filter(unit => unit.id !== u.id);
      this.foundCity(x, y, 'player', false);
      this.selectTile(x, y);
    }

    buildImprovementWithSelected(impId) {
      const u = this.selectedUnitId ? this.getUnit(this.selectedUnitId) : null;
      if (!u || u.owner !== 'player' || !MiniCiv.UNITS[u.type].canImprove) return;
      const tile = this.getTile(u.x, u.y);
      const imp = MiniCiv.IMPROVEMENTS[impId];
      const faction = this.factions.player;
      if (!tile || !imp) return;
      if (tile.obstacle || tile.buildingId || tile.constructionId) return;
      if (tile.owner !== 'player') {
        this.toast('Move Builder onto your own territory first.');
        return;
      }
      if (this.getCityAt(u.x, u.y)) return;
      if (!imp.terrains.includes(tile.terrain)) return;
      if (imp.tech && !faction.techs.has(imp.tech)) return;
      if (faction.gold < imp.costGold) {
        this.toast(`Need ${imp.costGold} Gold to build ${imp.name}.`);
        return;
      }

      faction.gold -= imp.costGold;
      tile.improvement = imp.id;
      u.charges -= 1;
      u.moves = 0;
      this.addFloatingText(u.x, u.y, `+${imp.name}`, '#9be884');
      this.spawnBurst(u.x, u.y, '#f0c45c', 8);
      this.sfx.build();

      if (u.charges <= 0) {
        this.units = this.units.filter(unit => unit.id !== u.id);
        this.toast(`Builder finished ${imp.name} and retired.`);
        this.selectTile(u.x, u.y);
      } else {
        this.computeUnitRanges(u);
      }
      this.emitUI();
    }

    getCollectibleResourceTile(unit) {
      if (!unit || unit.owner !== 'player') return null;
      const tile = this.getTile(unit.x, unit.y);
      if (tile && tile.resource) return tile;

      const shores = [[0, -1], [1, 0], [0, 1], [-1, 0]];
      for (const [dx, dy] of shores) {
        const nearby = this.getTile(unit.x + dx, unit.y + dy);
        if (nearby && nearby.resource === 'fish' && nearby.visible.player) return nearby;
      }
      return null;
    }

    collectResourceWithSelected() {
      const unit = this.selectedUnitId ? this.getUnit(this.selectedUnitId) : null;
      if (!unit || unit.owner !== 'player' || unit.moves <= 0) return;

      const tile = this.getCollectibleResourceTile(unit);
      const resource = tile ? MiniCiv.RESOURCES[tile.resource] : null;
      if (!resource) return;

      this.factions.player.stockpile[resource.id] += 1;
      this.factions.player.collectedResourceTypes.add(resource.id);
      tile.resource = null;
      unit.moves = 0;
      this.addFloatingText(tile.x, tile.y, `+1 ${resource.name}`, '#f7d883');
      this.spawnBurst(unit.x, unit.y, '#f0c45c', 8);
      this.sfx.click();
      this.toast(`Collected ${resource.icon} ${resource.name}.`);
      this.computeUnitRanges(unit);
      this.checkVictory();
      this.emitUI();
    }

    setCityProduction(cityId, kind, id) {
      const city = this.getCity(cityId);
      if (!city || city.owner !== 'player') return;
      if (kind === 'building' && city.buildings.has(id)) return;
      if (city.producing && city.producing.kind === 'building') {
        const oldSite = this.getTile(city.producing.x, city.producing.y);
        if (oldSite && oldSite.constructionId === city.producing.id) {
          oldSite.constructionId = null;
        }
      }
      city.producing = { kind, id, progress: 0 };
      this.sfx.click();
      this.emitUI();
    }

    buyUnitInCity(cityId, unitType) {
      const city = this.getCity(cityId);
      if (!city || city.owner !== 'player') return;
      const def = MiniCiv.UNITS[unitType];
      if (!def) return;
      if (def.tech && !this.factions.player.techs.has(def.tech)) return;
      if (this.factions.player.gold < def.costGold) {
        this.toast(`Need ${def.costGold} Gold to recruit ${def.name}.`);
        return;
      }
      const spawned = this.spawnNear(city.x, city.y, unitType, 'player');
      if (!spawned) {
        this.toast('No free space around city!');
        return;
      }
      this.factions.player.gold -= def.costGold;
      this.addFloatingText(spawned.x, spawned.y, `+${def.name}`, '#8ad0ff');
      this.sfx.build();
      this.updateVision('player');
      this.emitUI();
    }

    selectTech(techId) {
      const faction = this.factions.player;
      const tech = MiniCiv.TECH_MAP[techId];
      if (!tech || faction.techs.has(techId) || faction.currentTech === techId) return;
      const unlocked = MiniCiv.isTechUnlocked(faction, tech);
      if (!unlocked) return;
      if (!faction.fundedTechs.has(techId)) {
        const missingMaterials = MiniCiv.missingResourceCost(faction.stockpile, tech.resourceCost);
        if (missingMaterials) {
          this.toast(`Need ${missingMaterials} to research ${tech.name}.`);
          return;
        }
        MiniCiv.spendResourceCost(faction.stockpile, tech.resourceCost);
        faction.fundedTechs.add(techId);
      }
      faction.currentTech = techId;
      this.sfx.click();
      const materialCost = MiniCiv.formatResourceCost(tech.resourceCost);
      this.toast(`🔬 Researching ${tech.name}${materialCost ? ` · spent ${materialCost}` : ''}`);
      this.emitUI();
    }

    endTurn() {
      if (this.phase !== 'playing') return;
      if (this.pendingBuildingPlacement) {
        this.toast('Choose a building site or cancel placement before ending the turn.');
        return;
      }
      this.sfx.turn();

      this.processFactionTurn('player');
      this.processFactionTurn('ai');
      if (this.phase !== 'playing') return;

      this.runAI();
      this.turnsRemaining = Math.max(0, this.turnsRemaining - 1);
      if (this.phase !== 'playing') {
        this.emitUI();
        return;
      }
      this.checkVictory();
      if (this.phase !== 'playing') return;
      if (this.turnsRemaining === 0) {
        this.endGame(
          'defeat',
          `Your civilization did not achieve victory within ${MiniCiv.TURN_LIMIT} turns.`,
          'The turn limit expired',
        );
        return;
      }

      this.turn += 1;

      // Refresh player unit moves and gentle healing in own territory
      for (const u of this.units) {
        const def = MiniCiv.UNITS[u.type];
        u.moves = def.moves;
        u.attacked = false;
        const tile = this.getTile(u.x, u.y);
        if (tile && tile.owner === u.owner && u.hp < u.maxHp) {
          u.hp = Math.min(u.maxHp, u.hp + 10);
        }
      }

      this.advanceHazards();

      // Regenerate city HP slowly
      for (const c of this.cities) {
        if (c.hp < c.maxHp) c.hp = Math.min(c.maxHp, c.hp + 8);
      }

      this.updateVision('player');
      this.updateVision('ai');

      if (this.selectedUnitId) {
        const u = this.getUnit(this.selectedUnitId);
        if (u) this.computeUnitRanges(u);
        else this.clearSelection();
      }
      this.emitUI();
    }

    processFactionTurn(owner) {
      const faction = this.factions[owner];
      const rates = this.getFactionRates(owner);
      faction.gold = Math.max(0, faction.gold + rates.gold);

      // Science progress
      if (faction.currentTech && rates.sci > 0) {
        faction.techProgress += rates.sci;
        const tech = MiniCiv.TECH_MAP[faction.currentTech];
        if (tech && faction.techProgress >= tech.cost) {
          faction.techProgress -= tech.cost;
          faction.techs.add(tech.id);
          if (owner === 'player') {
            this.sfx.tech();
            this.toast(`✨ Researched ${tech.name}!`);
          }
          // Auto-pick next available tech
          const next = MiniCiv.TECHS.find(t =>
            !faction.techs.has(t.id)
            && MiniCiv.isTechUnlocked(faction, t)
            && (owner !== 'player' || !Object.keys(t.resourceCost || {}).length));
          faction.currentTech = next ? next.id : null;
        }
      }

      // City growth & production
      for (const city of this.cities) {
        if (city.owner !== owner) continue;
        const y = this.getCityYields(city);

        city.food += y.food;
        if (city.food >= city.foodNeed) {
          city.food -= city.foodNeed;
          city.pop += 1;
          city.foodNeed = Math.round(18 + city.pop * 10);
          if (city.pop === 2 || city.pop === 4 || city.pop === 6) {
            this.claimTerritory(city, 2);
          }
          if (owner === 'player') {
            this.addFloatingText(city.x, city.y, `Pop ${city.pop}!`, '#9be884');
          }
        }

        if (city.producing) {
          const item = city.producing;
          const cost = item.kind === 'unit'
            ? MiniCiv.UNITS[item.id].costProd
            : MiniCiv.BUILDINGS[item.id].costProd;
          item.progress += y.prod;
          if (item.progress >= cost) {
            if (item.kind === 'unit') {
              const spawned = this.spawnNear(city.x, city.y, item.id, owner);
              if (spawned && owner === 'player') {
                this.toast(`✅ ${city.name} trained a ${MiniCiv.UNITS[item.id].name}!`);
                this.addFloatingText(spawned.x, spawned.y, `+${MiniCiv.UNITS[item.id].name}`, '#8ad0ff');
              }
            } else {
              const b = MiniCiv.BUILDINGS[item.id];
              const previousBuilding = b.upgradeFrom
                ? MiniCiv.BUILDINGS[b.upgradeFrom]
                : null;
              if (previousBuilding) {
                city.buildings.delete(previousBuilding.id);
                const defenseIncrease = b.defense - previousBuilding.defense;
                city.maxHp += defenseIncrease;
                city.hp = Math.min(city.maxHp, city.hp + defenseIncrease);
              }
              city.buildings.add(item.id);
              const site = this.getTile(item.x, item.y) || this.findBuildingPlacementTile(city);
              if (site) {
                site.buildingId = item.id;
                site.constructionId = null;
              }
              if (b.defense && !previousBuilding) {
                city.maxHp += b.defense;
                city.hp += b.defense;
              }
              if (owner === 'player') {
                this.toast(previousBuilding
                  ? `🏗️ ${city.name} upgraded ${previousBuilding.name} to ${b.name}!`
                  : `🏗️ ${city.name} built ${b.name}!`);
                this.addFloatingText(city.x, city.y, `+${b.name}`, '#f7d883');
              }
            }
            city.producing = null;
          }
        }
      }
    }

    runAI() {
      const ai = this.factions.ai;
      const aiCities = this.cities.filter(c => c.owner === 'ai');
      const aiUnits = this.units.filter(u => u.owner === 'ai');
      const playerCities = this.cities.filter(c => c.owner === 'player');
      const playerCapital = playerCities.find(c => c.isCapital) || playerCities[0];
      const maxUnits = this.difficulty === 'easy' ? 4 : (this.difficulty === 'hard' ? 8 : 6);

      // 1. Choose city production
      for (const city of aiCities) {
        if (!city.producing) {
          const combatCount = aiUnits.filter(u => MiniCiv.UNITS[u.type].atk > 0).length;
          if (combatCount < 2) {
            city.producing = { kind: 'unit', id: 'warrior', progress: 0 };
          } else if (aiCities.length < 2 && this.turn >= 6 && !aiUnits.some(u => u.type === 'settler')) {
            city.producing = { kind: 'unit', id: 'settler', progress: 0 };
          } else if (ai.techs.has('agriculture') && !city.buildings.has('granary')) {
            city.producing = { kind: 'building', id: 'granary', progress: 0 };
          } else if (ai.techs.has('archery') && Math.random() < 0.45 && combatCount < maxUnits) {
            city.producing = { kind: 'unit', id: 'archer', progress: 0 };
          } else if (ai.techs.has('bronzeWorking') && combatCount < maxUnits) {
            city.producing = { kind: 'unit', id: 'knight', progress: 0 };
          } else if (combatCount < maxUnits) {
            city.producing = { kind: 'unit', id: 'warrior', progress: 0 };
          } else if (ai.techs.has('writing') && !city.buildings.has('library')) {
            city.producing = { kind: 'building', id: 'library', progress: 0 };
          } else if (ai.techs.has('masonry') && !city.buildings.has('walls')) {
            city.producing = { kind: 'building', id: 'walls', progress: 0 };
          } else {
            city.producing = { kind: 'unit', id: 'warrior', progress: 0 };
          }
        }
        // AI occasionally buys a defender if player is close
        if (ai.gold >= 55 && aiUnits.length < maxUnits) {
          const threat = this.units.some(u => u.owner === 'player' && Math.hypot(u.x - city.x, u.y - city.y) <= 4);
          if (threat) {
            const spawned = this.spawnNear(city.x, city.y, 'warrior', 'ai');
            if (spawned) ai.gold -= 50;
          }
        }
      }

      // 2. Move AI units
      for (const u of [...aiUnits]) {
        if (u.hp <= 0) continue;
        const def = MiniCiv.UNITS[u.type];

        // Settler logic
        if (def.canSettle) {
          if (this.canFoundCityAt(u.x, u.y, 'ai')) {
            this.units = this.units.filter(x => x.id !== u.id);
            this.foundCity(u.x, u.y, 'ai', false);
            continue;
          }
          // Step away from nearest AI city
          const home = aiCities[0];
          if (home) this.aiStepAway(u, home.x, home.y);
          continue;
        }

        if (def.atk === 0) continue;

        // Check immediate attack target in range
        const target = this.findAITarget(u, def.range);
        if (target) {
          this.performAttack(u, target.x, target.y);
          continue;
        }

        // Move toward nearest player unit or player capital (after early turns on easy/normal)
        const waitTurns = this.difficulty === 'easy' ? 10 : (this.difficulty === 'normal' ? 5 : 2);
        let goal = null;
        if (this.turn >= waitTurns) {
          let bestDist = 999;
          for (const pu of this.units) {
            if (pu.owner !== 'player') continue;
            const d = Math.hypot(pu.x - u.x, pu.y - u.y);
            if (d < bestDist && d <= 8) {
              bestDist = d;
              goal = { x: pu.x, y: pu.y };
            }
          }
          if (!goal && playerCapital) {
            goal = { x: playerCapital.x, y: playerCapital.y };
          }
        } else {
          // Patrol near center/home
          goal = { x: Math.floor(this.width / 2), y: Math.floor(this.height / 2) };
        }

        if (goal) {
          this.aiStepToward(u, goal.x, goal.y);
          // Re-check attack after moving
          const afterTarget = this.findAITarget(u, def.range);
          if (afterTarget && !u.attacked) {
            this.performAttack(u, afterTarget.x, afterTarget.y);
          }
        }
      }
    }

    findAITarget(unit, range) {
      let best = null;
      let bestHp = 9999;
      for (let dy = -range; dy <= range; dy++) {
        for (let dx = -range; dx <= range; dx++) {
          const dist = Math.max(Math.abs(dx), Math.abs(dy));
          if (dist === 0 || dist > range) continue;
          const nx = unit.x + dx;
          const ny = unit.y + dy;
          const pu = this.getUnitAt(nx, ny);
          const pc = this.getCityAt(nx, ny);
          if (pu && pu.owner === 'player' && pu.hp < bestHp) {
            bestHp = pu.hp;
            best = { x: nx, y: ny };
          } else if (pc && pc.owner === 'player' && !best) {
            best = { x: nx, y: ny };
          }
        }
      }
      return best;
    }

    aiStepToward(unit, gx, gy) {
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      let bestTile = null;
      let bestDist = Math.hypot(gx - unit.x, gy - unit.y);
      for (const [dx, dy] of dirs) {
        const nx = unit.x + dx;
        const ny = unit.y + dy;
        const t = this.getTile(nx, ny);
        if (!t || !MiniCiv.TERRAIN[t.terrain].passable || t.obstacle) continue;
        if (this.getUnitAt(nx, ny)) continue;
        const c = this.getCityAt(nx, ny);
        if (c && c.owner !== 'ai') continue;
        const d = Math.hypot(gx - nx, gy - ny);
        if (d < bestDist) {
          bestDist = d;
          bestTile = { x: nx, y: ny };
        }
      }
      if (bestTile) {
        this.moveUnit(unit, bestTile.x, bestTile.y, 1);
      }
    }

    aiStepAway(unit, fx, fy) {
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      let bestTile = null;
      let bestDist = Math.hypot(fx - unit.x, fy - unit.y);
      for (const [dx, dy] of dirs) {
        const nx = unit.x + dx;
        const ny = unit.y + dy;
        const t = this.getTile(nx, ny);
        if (!t || !MiniCiv.TERRAIN[t.terrain].passable || t.obstacle) continue;
        if (this.getUnitAt(nx, ny) || this.getCityAt(nx, ny)) continue;
        const d = Math.hypot(fx - nx, fy - ny);
        if (d > bestDist) {
          bestDist = d;
          bestTile = { x: nx, y: ny };
        }
      }
      if (bestTile) {
        this.moveUnit(unit, bestTile.x, bestTile.y, 1);
      }
    }

    checkVictory() {
      if (this.phase !== 'playing') return;
      const pCities = this.cities.filter(c => c.owner === 'player');
      const aCities = this.cities.filter(c => c.owner === 'ai');

      if (this.mapSizeKey === 'level1') {
        if (pCities.length === 0) {
          this.endGame('defeat', 'Your civilization has fallen.', 'Lost all cities');
        } else if (this.getLevelOneObjectives().every(objective => objective.complete)) {
          this.endGame(
            'victory',
            'Your capital completed every Level 1 settlement development objective!',
            'Completed all five Level 1 objectives',
          );
        }
        return;
      }

      if (this.mapSizeKey === 'level2') {
        if (pCities.length === 0) {
          this.endGame('defeat', 'Your civilization has fallen.', 'Lost all cities');
        } else if (this.getLevelTwoObjectives().every(objective => objective.complete)) {
          this.endGame(
            'victory',
            'You captured the Crimson capital and established an Academy in your own capital!',
            'Captured the Crimson capital and built an Academy',
          );
        }
        return;
      }

      const pScore = this.getFactionScore('player');
      const aScore = this.getFactionScore('ai');
      if (aCities.length === 0) {
        this.endGame('victory', 'The Crimson Empire has been defeated!', 'Defeated the Crimson Empire');
      } else if (pCities.length === 0) {
        this.endGame('defeat', 'Your civilization has fallen.', 'Lost all cities');
      } else if (pScore >= MiniCiv.SCORE_VICTORY) {
        this.endGame('victory', `You achieved a Score Victory (${pScore} Empire Score)!`, 'Reached 200 Empire Score');
      } else if (aScore >= MiniCiv.SCORE_VICTORY) {
        this.endGame(
          'defeat',
          `The Crimson Empire reached ${aScore} Empire Score first.`,
          'The Crimson Empire reached 200 Empire Score first',
        );
      }
    }

    getLevelOneObjectives() {
      const player = this.factions.player;
      const capital = this.cities.find(city => city.owner === 'player' && city.isCapital);
      const resourceTypes = player.collectedResourceTypes.size;
      const population = capital ? capital.pop : 0;
      const hasGranary = !!capital && capital.buildings.has('granary');
      const hasWriting = player.techs.has('writing');
      const hasLibrary = !!capital && capital.buildings.has('library');

      return [
        {
          id: 'resource-types',
          icon: '📦',
          title: 'Gather supplies',
          detail: 'Collect 3 different resource types.',
          progress: Math.min(resourceTypes, 3),
          target: 3,
          complete: resourceTypes >= 3,
        },
        {
          id: 'capital-growth',
          icon: '🌱',
          title: 'Grow the capital',
          detail: 'Reach Population 3 in your capital.',
          progress: Math.min(population, 3),
          target: 3,
          complete: population >= 3,
        },
        {
          id: 'granary',
          icon: '🏺',
          title: 'Build a Granary',
          detail: 'Complete a Granary in your capital.',
          progress: Number(hasGranary),
          target: 1,
          complete: hasGranary,
        },
        {
          id: 'writing',
          icon: '📜',
          title: 'Research Writing',
          detail: 'Complete Stage II Writing research.',
          progress: Number(hasWriting),
          target: 1,
          complete: hasWriting,
        },
        {
          id: 'library',
          icon: '📚',
          title: 'Establish a Library',
          detail: 'Complete a Library in your capital.',
          progress: Number(hasLibrary),
          target: 1,
          complete: hasLibrary,
        },
      ];
    }

    getLevelTwoObjectives() {
      const playerCapital = this.cities.find(city => city.owner === 'player' && city.isCapital);
      const enemyCapital = this.getCity(this.levelTwoEnemyCapitalId);
      const capturedEnemyCapital = !!enemyCapital && enemyCapital.owner === 'player';
      const hasAcademy = !!playerCapital && playerCapital.buildings.has('academy');

      return [
        {
          id: 'capture-capital',
          icon: '⚔️',
          title: 'Capture the Crimson capital',
          detail: 'Take control of the enemy capital.',
          progress: Number(capturedEnemyCapital),
          target: 1,
          complete: capturedEnemyCapital,
        },
        {
          id: 'build-academy',
          icon: '🎓',
          title: 'Establish an Academy',
          detail: 'Complete an Academy in your capital.',
          progress: Number(hasAcademy),
          target: 1,
          complete: hasAcademy,
        },
      ];
    }

    endGame(result, reason, condition) {
      if (this.phase !== 'playing') return;
      this.phase = result;
      this.winner = result === 'victory' ? 'player' : 'ai';
      this.winReason = reason;
      this.endCondition = condition;
      this.emitUI();
    }

    addFloatingText(x, y, text, color = '#fff') {
      this.floatingTexts.push({
        x: (x + 0.5) * MiniCiv.TILE_SIZE,
        y: (y + 0.35) * MiniCiv.TILE_SIZE,
        text,
        color,
        life: 1.3,
        maxLife: 1.3,
      });
    }

    spawnBurst(x, y, color, count) {
      const cx = (x + 0.5) * MiniCiv.TILE_SIZE;
      const cy = (y + 0.5) * MiniCiv.TILE_SIZE;
      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 30 + Math.random() * 80;
        this.particles.push({
          x: cx,
          y: cy,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          color,
          size: 3 + Math.random() * 3,
          life: 0.45 + Math.random() * 0.25,
          maxLife: 0.7,
        });
      }
    }

    toast(message) {
      this.toasts.push({ message, time: performance.now() });
      if (this.onToast) this.onToast(message);
    }

    hasReadyPlayerUnit() {
      return this.units.some(u => u.owner === 'player' && u.moves > 0 && !u.attacked);
    }

    update(dt) {
      // Smooth unit interpolation
      const lerpFactor = Math.min(1, dt * 12);
      for (const u of this.units) {
        u.attackAnim = Math.max(0, u.attackAnim - dt);
        u.hitFlash = Math.max(0, u.hitFlash - dt);
        const waypoint = u.renderPath[0] || { x: u.x, y: u.y };
        u.renderX += (waypoint.x - u.renderX) * lerpFactor;
        u.renderY += (waypoint.y - u.renderY) * lerpFactor;
        if (Math.abs(waypoint.x - u.renderX) < 0.02
          && Math.abs(waypoint.y - u.renderY) < 0.02) {
          u.renderX = waypoint.x;
          u.renderY = waypoint.y;
          if (u.renderPath.length) u.renderPath.shift();
        }
      }

      for (const hazard of this.hazards) {
        hazard.renderX += (hazard.x - hazard.renderX) * lerpFactor;
        hazard.renderY += (hazard.y - hazard.renderY) * lerpFactor;
      }

      // Floating texts
      for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
        const ft = this.floatingTexts[i];
        ft.life -= dt;
        ft.y -= 28 * dt;
        if (ft.life <= 0) this.floatingTexts.splice(i, 1);
      }

      // Particles
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life -= dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.94;
        p.vy *= 0.94;
        if (p.life <= 0) this.particles.splice(i, 1);
      }
    }

    emitUI() {
      if (this.onUIUpdate) this.onUIUpdate();
    }
  }

  MiniCiv.Game = Game;
})();
