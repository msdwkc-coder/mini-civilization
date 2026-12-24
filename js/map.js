window.MiniCiv = window.MiniCiv || {};

(function () {
  // Simple smooth 2D value noise
  function createNoise(seed) {
    function hash(x, y) {
      let n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
      return n - Math.floor(n);
    }
    function lerp(a, b, t) {
      return a + (b - a) * t;
    }
    function smooth(t) {
      return t * t * (3 - 2 * t);
    }
    return function noise(x, y) {
      const ix = Math.floor(x);
      const iy = Math.floor(y);
      const fx = smooth(x - ix);
      const fy = smooth(y - iy);
      const a = hash(ix, iy);
      const b = hash(ix + 1, iy);
      const c = hash(ix, iy + 1);
      const d = hash(ix + 1, iy + 1);
      return lerp(lerp(a, b, fx), lerp(c, d, fx), fy);
    };
  }

  function fbm(noise, x, y) {
    let val = 0;
    let amp = 0.5;
    let freq = 1;
    for (let i = 0; i < 4; i++) {
      val += noise(x * freq, y * freq) * amp;
      freq *= 2;
      amp *= 0.5;
    }
    return val;
  }

  MiniCiv.generateMap = function (width, height) {
    const seed = Math.random() * 10000;
    const elevNoise = createNoise(seed);
    const moistNoise = createNoise(seed + 137.5);
    const tiles = [];

    for (let y = 0; y < height; y++) {
      const row = [];
      for (let x = 0; x < width; x++) {
        // Gentle continent falloff toward edges so map feels like a rich island world
        const nx = (x / (width - 1)) * 2 - 1;
        const ny = (y / (height - 1)) * 2 - 1;
        const edgeDist = Math.max(Math.abs(nx), Math.abs(ny));
        const radial = Math.sqrt(nx * nx * 0.85 + ny * ny * 1.1);
        const falloff = Math.max(0, radial - 0.55) * 0.95 + Math.max(0, edgeDist - 0.82) * 1.2;

        const elev = fbm(elevNoise, x * 0.16, y * 0.16) - falloff * 0.65;
        const moist = fbm(moistNoise, x * 0.19, y * 0.19);

        let terrain = 'grass';
        if (elev < 0.17) terrain = 'deepWater';
        else if (elev < 0.27) terrain = 'water';
        else if (elev > 0.72) terrain = 'mountain';
        else if (elev > 0.60) terrain = 'hills';
        else if (moist > 0.56) terrain = 'forest';
        else if (moist < 0.41) terrain = 'plains';
        else terrain = 'grass';

        // Keep absolute border water
        if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
          terrain = 'deepWater';
        }

        row.push({
          x,
          y,
          terrain,
          obstacle: null,
          resource: null,
          improvement: null,
          buildingId: null,
          constructionId: null,
          owner: null, // 'player' | 'ai' | null
          cityId: null,
          explored: { player: false, ai: false },
          visible: { player: false, ai: false },
          decorSeed: Math.random(),
        });
      }
      tiles.push(row);
    }

    // Place shallow water around land for pretty coastlines
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const t = tiles[y][x];
        if (t.terrain === 'deepWater') {
          let touchesLand = false;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const nt = tiles[y + dy][x + dx];
              if (nt.terrain !== 'deepWater' && nt.terrain !== 'water') {
                touchesLand = true;
              }
            }
          }
          if (touchesLand) t.terrain = 'water';
        }
      }
    }

    // Carve a guaranteed fertile land bridge across the middle so both empires can always reach each other
    const midY = Math.floor(height / 2);
    for (let x = 4; x < width - 4; x++) {
      for (let dy = -1; dy <= 1; dy++) {
        const y = midY + dy + Math.round(Math.sin(x * 0.45) * 1.1);
        if (y >= 2 && y < height - 2) {
          const t = tiles[y][x];
          if (t.terrain === 'water' || t.terrain === 'deepWater' || t.terrain === 'mountain') {
            t.terrain = Math.random() < 0.55 ? 'grass' : (Math.random() < 0.7 ? 'plains' : 'forest');
          }
        }
      }
    }

    // Ensure starting regions (west & east) are fertile & clear
    const pStart = findBestStart(tiles, width, height, Math.floor(width * 0.2), Math.floor(height * 0.5));
    const aStart = findBestStart(
      tiles,
      width,
      height,
      Math.floor(width * 0.8),
      Math.floor(height * 0.5),
      pStart,
    );
    clearStartArea(tiles, pStart.x, pStart.y, width, height);
    clearStartArea(tiles, aStart.x, aStart.y, width, height);

    // Scatter resources
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const t = tiles[y][x];
        if (t.terrain === 'deepWater' || t.terrain === 'mountain') continue;
        if ((x === pStart.x && y === pStart.y) || (x === aStart.x && y === aStart.y)) continue;
        if (Math.random() > 0.17) continue;

        const candidates = Object.values(MiniCiv.RESOURCES).filter(r => r.terrains.includes(t.terrain));
        if (candidates.length) {
          t.resource = candidates[Math.floor(Math.random() * candidates.length)].id;
        }
      }
    }

    // Seed early construction and research materials beside both capitals.
    seedStarterResources(tiles, pStart.x, pStart.y, width, height);
    seedStarterResources(tiles, aStart.x, aStart.y, width, height);

    return { width, height, tiles, pStart, aStart };
  };

  MiniCiv.generateLevelOneMap = function () {
    const mapData = MiniCiv.generateMap(22, 14);
    placeLevelOneObstacles(mapData);
    return mapData;
  };

  MiniCiv.generateLevelTwoMap = function () {
    const mapData = MiniCiv.generateMap(28, 18);
    placeLevelTwoObstacles(mapData);
    return mapData;
  };

  function placeLevelTwoObstacles(mapData) {
    const planned = [
      [7, 4, 'tree'], [8, 4, 'tree'], [9, 5, 'rock'], [10, 4, 'tree'],
      [12, 5, 'rock'], [14, 4, 'tree'], [15, 5, 'rock'], [17, 4, 'tree'],
      [18, 5, 'tree'], [19, 4, 'rock'],
      [7, 13, 'rock'], [8, 12, 'tree'], [9, 13, 'rock'], [10, 12, 'tree'],
      [12, 13, 'tree'], [14, 12, 'rock'], [15, 13, 'tree'], [17, 12, 'rock'],
      [18, 13, 'tree'], [19, 12, 'rock'],
    ];
    const starts = [mapData.pStart, mapData.aStart];
    let placed = 0;
    const midY = Math.floor(mapData.height / 2);

    const place = (x, y, kind) => {
      const tile = mapData.tiles[y] && mapData.tiles[y][x];
      if (!tile || !MiniCiv.TERRAIN[tile.terrain].passable || tile.resource || tile.obstacle
        || Math.abs(y - midY) <= 2
        || starts.some(start => Math.hypot(x - start.x, y - start.y) < 3.5)) return false;
      tile.obstacle = kind;
      if (!hasLandRoute(mapData)) {
        tile.obstacle = null;
        return false;
      }
      placed++;
      return true;
    };

    for (const [x, y, kind] of planned) place(x, y, kind);

    for (let y = 2; y < mapData.height - 2 && placed < 22; y++) {
      for (let x = 2; x < mapData.width - 2 && placed < 22; x++) {
        if (Math.abs(y - midY) <= 2) continue;
        const tile = mapData.tiles[y][x];
        place(x, y, tile.terrain === 'forest' ? 'tree' : 'rock');
      }
    }
  }

  function placeLevelOneObstacles(mapData) {
    const planned = [
      [8, 3, 'tree'], [9, 3, 'tree'], [8, 4, 'rock'],
      [12, 3, 'tree'], [13, 3, 'tree'], [13, 4, 'rock'],
      [8, 9, 'rock'], [9, 9, 'rock'], [10, 10, 'tree'],
      [12, 10, 'tree'], [13, 9, 'rock'], [14, 9, 'tree'],
    ];
    const starts = [mapData.pStart, mapData.aStart];
    let placed = 0;

    const place = (x, y, kind) => {
      const tile = mapData.tiles[y] && mapData.tiles[y][x];
      if (!tile || !MiniCiv.TERRAIN[tile.terrain].passable || tile.resource || tile.obstacle
        || starts.some(start => Math.hypot(x - start.x, y - start.y) < 3.5)) return false;
      tile.obstacle = kind;
      if (!hasLandRoute(mapData)) {
        tile.obstacle = null;
        return false;
      }
      placed++;
      return true;
    };

    for (const [x, y, kind] of planned) place(x, y, kind);

    for (let y = 2; y < mapData.height - 2 && placed < 12; y++) {
      for (let x = 2; x < mapData.width - 2 && placed < 12; x++) {
        const tile = mapData.tiles[y][x];
        place(x, y, tile.terrain === 'forest' ? 'tree' : 'rock');
      }
    }
  }

  function hasLandRoute(mapData) {
    const queue = [mapData.pStart];
    const visited = new Set([`${mapData.pStart.x},${mapData.pStart.y}`]);
    for (let i = 0; i < queue.length; i++) {
      const current = queue[i];
      if (current.x === mapData.aStart.x && current.y === mapData.aStart.y) return true;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = current.x + dx;
        const y = current.y + dy;
        const tile = mapData.tiles[y] && mapData.tiles[y][x];
        const key = `${x},${y}`;
        if (!tile || tile.obstacle || !MiniCiv.TERRAIN[tile.terrain].passable || visited.has(key)) continue;
        visited.add(key);
        queue.push({ x, y });
      }
    }
    return false;
  }

  function findBestStart(tiles, width, height, targetX, targetY, avoid = null) {
    let best = { x: targetX, y: targetY, score: -9999 };
    for (let y = 3; y < height - 3; y++) {
      for (let x = 3; x < width - 3; x++) {
        const t = tiles[y][x];
        if (t.terrain === 'water' || t.terrain === 'deepWater' || t.terrain === 'mountain') continue;
        // Keep the capitals' guaranteed resource deposits separate.
        if (avoid && Math.hypot(x - avoid.x, y - avoid.y) < 6) continue;
        const dist = Math.hypot(x - targetX, y - targetY);
        let score = -dist * 2;
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const nt = tiles[y + dy][x + dx];
            if (!nt) continue;
            if (nt.terrain === 'grass') score += 3;
            else if (nt.terrain === 'plains') score += 2;
            else if (nt.terrain === 'forest') score += 2;
            else if (nt.terrain === 'hills') score += 2;
            else if (nt.terrain === 'water') score -= 1;
            else if (nt.terrain === 'mountain') score -= 2;
          }
        }
        if (score > best.score) best = { x, y, score };
      }
    }
    return { x: best.x, y: best.y };
  }

  function clearStartArea(tiles, cx, cy, width, height) {
    tiles[cy][cx].terrain = 'grass';
    const ring = [
      [-1, 0, 'grass'], [1, 0, 'plains'], [0, -1, 'forest'], [0, 1, 'hills'],
      [-1, -1, 'grass'], [1, -1, 'plains'], [-1, 1, 'plains'], [1, 1, 'grass'],
    ];
    for (const [dx, dy, ter] of ring) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx > 0 && ny > 0 && nx < width - 1 && ny < height - 1) {
        const t = tiles[ny][nx];
        if (t.terrain === 'deepWater' || t.terrain === 'water' || t.terrain === 'mountain') {
          t.terrain = ter;
        }
      }
    }
  }

  function seedStarterResources(tiles, cx, cy, width, height) {
    const starterDeposits = [
      { dx: -1, dy: 0, terrain: 'grass', resource: 'wheat' },
      { dx: 0, dy: -1, terrain: 'forest', resource: 'timber' },
      { dx: 0, dy: 1, terrain: 'hills', resource: 'stone' },
      { dx: 1, dy: 0, terrain: 'plains', resource: 'goldOre' },
    ];
    for (const deposit of starterDeposits) {
      const tile = tiles[cy + deposit.dy] && tiles[cy + deposit.dy][cx + deposit.dx];
      if (!tile) continue;
      tile.terrain = deposit.terrain;
      tile.resource = deposit.resource;
    }
  }

  MiniCiv.getTileYield = function (tile, factionTechs) {
    const base = MiniCiv.TERRAIN[tile.terrain];
    let food = base.food;
    let prod = base.prod;
    let gold = base.gold;

    if (tile.resource) {
      const r = MiniCiv.RESOURCES[tile.resource];
      food += r.food;
      prod += r.prod;
      gold += r.gold;
    }

    if (tile.improvement) {
      const imp = MiniCiv.IMPROVEMENTS[tile.improvement];
      food += imp.food;
      prod += imp.prod;
      gold += imp.gold;
      if (tile.improvement === 'farm' && factionTechs && factionTechs.has('agriculture')) {
        food += 1;
      }
    }

    return { food, prod, gold };
  };
})();
