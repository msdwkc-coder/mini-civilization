window.MiniCiv = window.MiniCiv || {};

(function () {
  class Renderer {
    constructor(canvas, minimapCanvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.mini = minimapCanvas;
      this.mctx = minimapCanvas.getContext('2d');
      this.time = 0;
      this.hoverTile = null;
      this.showGrid = true;
      this.viewW = window.innerWidth;
      this.viewH = window.innerHeight;
      this.resize();
    }

    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.viewW = window.innerWidth;
      this.viewH = window.innerHeight;
      this.canvas.width = Math.round(this.viewW * dpr);
      this.canvas.height = Math.round(this.viewH * dpr);
      this.canvas.style.width = `${this.viewW}px`;
      this.canvas.style.height = `${this.viewH}px`;
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    screenToTile(game, sx, sy) {
      const wx = (sx - this.viewW / 2) / game.cam.zoom + game.cam.x;
      const wy = (sy - this.viewH / 2) / game.cam.zoom + game.cam.y;
      const tx = Math.floor(wx / MiniCiv.TILE_SIZE);
      const ty = Math.floor(wy / MiniCiv.TILE_SIZE);
      return { x: tx, y: ty, wx, wy };
    }

    render(game, dt) {
      this.time += dt;
      const ctx = this.ctx;
      const ts = MiniCiv.TILE_SIZE;

      ctx.fillStyle = '#0f1c29';
      ctx.fillRect(0, 0, this.viewW, this.viewH);

      ctx.save();
      ctx.translate(this.viewW / 2, this.viewH / 2);
      ctx.scale(game.cam.zoom, game.cam.zoom);
      ctx.translate(-game.cam.x, -game.cam.y);

      // Compute visible tile bounds
      const halfW = this.viewW / (2 * game.cam.zoom);
      const halfH = this.viewH / (2 * game.cam.zoom);
      const minX = Math.max(0, Math.floor((game.cam.x - halfW) / ts) - 1);
      const maxX = Math.min(game.width - 1, Math.ceil((game.cam.x + halfW) / ts) + 1);
      const minY = Math.max(0, Math.floor((game.cam.y - halfH) / ts) - 1);
      const maxY = Math.min(game.height - 1, Math.ceil((game.cam.y + halfH) / ts) + 1);

      // 1. Draw tiles
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const tile = game.tiles[y][x];
          if (!tile.explored.player) {
            this.drawUnexplored(ctx, x * ts, y * ts, ts, tile.decorSeed);
            continue;
          }
          this.drawTile(ctx, tile, x * ts, y * ts, ts, game);
        }
      }

      // 2. Subtle grid lines + territory borders
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const tile = game.tiles[y][x];
          if (!tile.explored.player) continue;
          const px = x * ts;
          const py = y * ts;

          if (this.showGrid) {
            ctx.strokeStyle = 'rgba(0, 0, 0, 0.14)';
            ctx.lineWidth = 1;
            ctx.strokeRect(px, py, ts, ts);
          }

          if (tile.owner) {
            const fac = MiniCiv.FACTIONS[tile.owner];
            ctx.fillStyle = tile.owner === 'player'
              ? 'rgba(60, 145, 230, 0.14)'
              : 'rgba(217, 77, 72, 0.14)';
            ctx.fillRect(px, py, ts, ts);

            ctx.strokeStyle = fac.border;
            ctx.lineWidth = 3;
            const n = game.getTile(x, y - 1);
            const s = game.getTile(x, y + 1);
            const w = game.getTile(x - 1, y);
            const e = game.getTile(x + 1, y);
            ctx.beginPath();
            if (!n || n.owner !== tile.owner) { ctx.moveTo(px, py + 1.5); ctx.lineTo(px + ts, py + 1.5); }
            if (!s || s.owner !== tile.owner) { ctx.moveTo(px, py + ts - 1.5); ctx.lineTo(px + ts, py + ts - 1.5); }
            if (!w || w.owner !== tile.owner) { ctx.moveTo(px + 1.5, py); ctx.lineTo(px + 1.5, py + ts); }
            if (!e || e.owner !== tile.owner) { ctx.moveTo(px + ts - 1.5, py); ctx.lineTo(px + ts - 1.5, py + ts); }
            ctx.stroke();
          }
        }
      }

      if (game.pendingBuildingPlacement) {
        for (let y = minY; y <= maxY; y++) {
          for (let x = minX; x <= maxX; x++) {
            const tile = game.getTile(x, y);
            if (!tile.explored.player || !game.canPlaceBuildingAt(
              game.pendingBuildingPlacement.cityId,
              x,
              y,
              game.pendingBuildingPlacement.buildingId,
            )) continue;
            ctx.fillStyle = 'rgba(88, 192, 122, 0.22)';
            ctx.fillRect(x * ts + 3, y * ts + 3, ts - 6, ts - 6);
            ctx.strokeStyle = 'rgba(146, 240, 171, 0.9)';
            ctx.lineWidth = 2;
            ctx.strokeRect(x * ts + 4, y * ts + 4, ts - 8, ts - 8);
          }
        }
      }

      // 3. Highlights (reachable, attack targets, hover, selection)
      for (const key of game.reachable.keys()) {
        const [x, y] = key.split(',').map(Number);
        ctx.fillStyle = 'rgba(88, 212, 128, 0.28)';
        ctx.fillRect(x * ts + 2, y * ts + 2, ts - 4, ts - 4);
        ctx.strokeStyle = 'rgba(130, 245, 165, 0.78)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x * ts + 3, y * ts + 3, ts - 6, ts - 6);
      }

      const pulse = 0.55 + Math.sin(this.time * 6) * 0.25;
      for (const key of game.attackTargets) {
        const [x, y] = key.split(',').map(Number);
        ctx.fillStyle = `rgba(235, 78, 68, ${pulse * 0.45})`;
        ctx.fillRect(x * ts + 2, y * ts + 2, ts - 4, ts - 4);
        ctx.strokeStyle = `rgba(255, 120, 110, ${pulse})`;
        ctx.lineWidth = 3;
        ctx.strokeRect(x * ts + 3, y * ts + 3, ts - 6, ts - 6);
      }

      if (this.hoverTile && game.inBounds(this.hoverTile.x, this.hoverTile.y)) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
        ctx.lineWidth = 2;
        ctx.strokeRect(this.hoverTile.x * ts + 1, this.hoverTile.y * ts + 1, ts - 2, ts - 2);
      }

      if (game.selectedTile) {
        ctx.strokeStyle = '#ffe07d';
        ctx.lineWidth = 3;
        ctx.strokeRect(game.selectedTile.x * ts + 2, game.selectedTile.y * ts + 2, ts - 4, ts - 4);
      }

      if (game.pendingBuildingPlacement && this.hoverTile
        && game.inBounds(this.hoverTile.x, this.hoverTile.y)
        && game.canPlaceBuildingAt(
          game.pendingBuildingPlacement.cityId,
          this.hoverTile.x,
          this.hoverTile.y,
          game.pendingBuildingPlacement.buildingId,
        )) {
        this.drawPlacedBuilding(
          ctx,
          game.getTile(this.hoverTile.x, this.hoverTile.y),
          game.pendingBuildingPlacement.buildingId,
          true,
        );
      }

      // 4. Cities
      for (const city of game.cities) {
        const t = game.getTile(city.x, city.y);
        if (!t || !t.explored.player) continue;
        this.drawCity(ctx, game, city, ts);
      }

      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const tile = game.getTile(x, y);
          if (!tile.explored.player) continue;
          if (tile.buildingId) {
            this.drawPlacedBuilding(ctx, tile, tile.buildingId);
          }
          if (tile.constructionId) {
            this.drawPlacedBuilding(ctx, tile, tile.constructionId, true);
          }
        }
      }

      // 5. Dimmed shroud for explored-but-unseen tiles
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const tile = game.tiles[y][x];
          if (tile.explored.player && !tile.visible.player) {
            ctx.fillStyle = 'rgba(12, 18, 28, 0.44)';
            ctx.fillRect(x * ts, y * ts, ts, ts);
          }
        }
      }

      for (const hazard of game.hazards) {
        this.drawHazard(ctx, hazard, ts);
      }

      // 6. Units (visible ones)
      for (const unit of game.units) {
        const t = game.getTile(unit.x, unit.y);
        if (unit.owner !== 'player' && (!t || !t.visible.player)) continue;
        this.drawUnit(ctx, game, unit, ts);
      }

      // 7. Particles
      for (const p of game.particles) {
        const alpha = Math.max(0, p.life / p.maxLife);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // 8. Floating texts
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = 'bold 16px "Segoe UI", system-ui, sans-serif';
      for (const ft of game.floatingTexts) {
        const alpha = Math.min(1, (ft.life / ft.maxLife) * 1.4);
        ctx.globalAlpha = alpha;
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(0,0,0,0.75)';
        ctx.strokeText(ft.text, ft.x, ft.y);
        ctx.fillStyle = ft.color;
        ctx.fillText(ft.text, ft.x, ft.y);
      }
      ctx.globalAlpha = 1;

      ctx.restore();

      // Render minimap
      this.renderMinimap(game);
    }

    drawUnexplored(ctx, px, py, ts, seed) {
      ctx.fillStyle = '#1b2430';
      ctx.fillRect(px, py, ts, ts);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
      if (seed > 0.45) {
        ctx.beginPath();
        ctx.arc(px + ts * 0.5, py + ts * 0.5, ts * 0.42, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    drawTile(ctx, tile, px, py, ts, game) {
      const ter = MiniCiv.TERRAIN[tile.terrain];
      ctx.fillStyle = ter.color;
      ctx.fillRect(px, py, ts, ts);

      const s = tile.decorSeed;
      const random = index => {
        const value = Math.sin((s + 1) * 127.1 + index * 311.7) * 43758.5453;
        return value - Math.floor(value);
      };

      if (tile.terrain === 'deepWater' || tile.terrain === 'water') {
        const waveShift = Math.sin(this.time * 1.7 + tile.x * 0.9 + tile.y * 0.6) * 4;
        ctx.strokeStyle = ter.accent;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(px + 12 + waveShift, py + ts * 0.36);
        ctx.quadraticCurveTo(px + 24 + waveShift, py + ts * 0.3, px + 36 + waveShift, py + ts * 0.36);
        ctx.moveTo(px + 20 - waveShift, py + ts * 0.68);
        ctx.quadraticCurveTo(px + 32 - waveShift, py + ts * 0.62, px + 44 - waveShift, py + ts * 0.68);
        ctx.stroke();
      } else if (tile.terrain === 'grass' || tile.terrain === 'plains') {
        for (let i = 0; i < 7; i++) {
          const gx = px + 7 + random(i * 2) * 50;
          const gy = py + 8 + random(i * 2 + 1) * 46;
          ctx.strokeStyle = i % 3 === 0 ? ter.accent : 'rgba(207, 220, 129, 0.42)';
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.moveTo(gx, gy + 3);
          ctx.lineTo(gx - 1.5, gy - 2);
          ctx.moveTo(gx, gy + 3);
          ctx.lineTo(gx + 2, gy - 1);
          ctx.stroke();

          if (tile.terrain === 'grass' && random(i + 19) > 0.82) {
            ctx.fillStyle = '#f1d78d';
            ctx.beginPath();
            ctx.arc(gx + 2, gy - 2, 1.4, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else if (tile.terrain === 'forest') {
        const trees = [];
        for (let i = 0; i < 5; i++) {
          trees.push({
            x: px + 10 + random(i * 3) * 44,
            y: py + 15 + random(i * 3 + 1) * 37,
            size: 7 + random(i * 3 + 2) * 3,
          });
        }
        trees.sort((a, b) => a.y - b.y);
        for (const tree of trees) {
          const { x, y, size } = tree;
          ctx.fillStyle = 'rgba(17, 36, 24, 0.24)';
          ctx.beginPath();
          ctx.ellipse(x + 2, y + size, size * 0.9, size * 0.4, 0, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = '#62462e';
          ctx.fillRect(x - 1.5, y, 3, size);
          ctx.fillStyle = random(y) > 0.5 ? '#254a2b' : '#2b5430';
          ctx.beginPath();
          ctx.arc(x, y - size * 0.35, size, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#44783b';
          ctx.beginPath();
          ctx.arc(x - size * 0.25, y - size * 0.55, size * 0.62, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(173, 202, 105, 0.22)';
          ctx.beginPath();
          ctx.arc(x - size * 0.35, y - size * 0.72, size * 0.28, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (tile.terrain === 'hills') {
        ctx.fillStyle = ter.accent;
        ctx.beginPath();
        ctx.moveTo(px + 8, py + 48);
        ctx.quadraticCurveTo(px + 24, py + 20, px + 42, py + 48);
        ctx.moveTo(px + 28, py + 52);
        ctx.quadraticCurveTo(px + 44, py + 26, px + 58, py + 52);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.beginPath();
        ctx.moveTo(px + 14, py + 42);
        ctx.quadraticCurveTo(px + 24, py + 26, px + 32, py + 42);
        ctx.fill();
        this.drawBoulder(ctx, px + 18 + random(30) * 23, py + 39 + random(31) * 11, 5 + random(32) * 3);
        this.drawBoulder(ctx, px + 39 + random(33) * 12, py + 48 + random(34) * 6, 3.5);
      } else if (tile.terrain === 'mountain') {
        // Shadow side
        ctx.fillStyle = '#565d66';
        ctx.beginPath();
        ctx.moveTo(px + 32, py + 10);
        ctx.lineTo(px + 56, py + 54);
        ctx.lineTo(px + 32, py + 54);
        ctx.closePath();
        ctx.fill();
        // Lit side
        ctx.fillStyle = '#8d949e';
        ctx.beginPath();
        ctx.moveTo(px + 32, py + 10);
        ctx.lineTo(px + 8, py + 54);
        ctx.lineTo(px + 32, py + 54);
        ctx.closePath();
        ctx.fill();
        // Snow cap
        ctx.fillStyle = '#f2f6fa';
        ctx.beginPath();
        ctx.moveTo(px + 32, py + 10);
        ctx.lineTo(px + 23, py + 26);
        ctx.lineTo(px + 30, py + 23);
        ctx.lineTo(px + 35, py + 28);
        ctx.lineTo(px + 41, py + 25);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = 'rgba(53, 59, 66, 0.6)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(px + 25, py + 33);
        ctx.lineTo(px + 20, py + 42);
        ctx.moveTo(px + 39, py + 36);
        ctx.lineTo(px + 44, py + 45);
        ctx.stroke();
        this.drawBoulder(ctx, px + 13, py + 51, 4);
      }

      if (MiniCiv.TERRAIN[tile.terrain].passable) {
        const north = game.getTile(tile.x, tile.y - 1);
        const south = game.getTile(tile.x, tile.y + 1);
        const west = game.getTile(tile.x - 1, tile.y);
        const east = game.getTile(tile.x + 1, tile.y);
        ctx.strokeStyle = 'rgba(240, 218, 157, 0.48)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        if (north && (north.terrain === 'water' || north.terrain === 'deepWater')) {
          ctx.moveTo(px + 2, py + 2);
          ctx.lineTo(px + ts - 2, py + 2);
        }
        if (south && (south.terrain === 'water' || south.terrain === 'deepWater')) {
          ctx.moveTo(px + 2, py + ts - 2);
          ctx.lineTo(px + ts - 2, py + ts - 2);
        }
        if (west && (west.terrain === 'water' || west.terrain === 'deepWater')) {
          ctx.moveTo(px + 2, py + 2);
          ctx.lineTo(px + 2, py + ts - 2);
        }
        if (east && (east.terrain === 'water' || east.terrain === 'deepWater')) {
          ctx.moveTo(px + ts - 2, py + 2);
          ctx.lineTo(px + ts - 2, py + ts - 2);
        }
        ctx.stroke();
      }

      if (tile.obstacle) {
        this.drawStaticObstacle(ctx, tile, px, py, ts);
      }

      // Resource badge (corner pill)
      if (tile.resource && !tile.cityId) {
        const res = MiniCiv.RESOURCES[tile.resource];
        ctx.fillStyle = 'rgba(18, 24, 32, 0.72)';
        ctx.beginPath();
        ctx.arc(px + ts - 14, py + 14, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = '13px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(res.icon, px + ts - 14, py + 15);
      }

      // Improvement badge
      if (tile.improvement) {
        const imp = MiniCiv.IMPROVEMENTS[tile.improvement];
        ctx.fillStyle = 'rgba(240, 196, 92, 0.85)';
        ctx.beginPath();
        ctx.arc(px + 15, py + ts - 15, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#33250c';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.font = '13px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(imp.icon, px + 15, py + ts - 14);
      }
    }

    drawBoulder(ctx, x, y, size) {
      ctx.fillStyle = 'rgba(32, 38, 40, 0.24)';
      ctx.beginPath();
      ctx.ellipse(x + 2, y + size * 0.55, size * 1.2, size * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#737970';
      ctx.beginPath();
      ctx.moveTo(x - size, y + size * 0.3);
      ctx.lineTo(x - size * 0.55, y - size * 0.65);
      ctx.lineTo(x + size * 0.2, y - size);
      ctx.lineTo(x + size, y - size * 0.2);
      ctx.lineTo(x + size * 0.75, y + size * 0.55);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = 'rgba(224, 224, 205, 0.48)';
      ctx.beginPath();
      ctx.moveTo(x - size * 0.55, y - size * 0.55);
      ctx.lineTo(x + size * 0.2, y - size);
      ctx.lineTo(x + size * 0.05, y - size * 0.1);
      ctx.lineTo(x - size * 0.75, y + size * 0.15);
      ctx.closePath();
      ctx.fill();
    }

    drawStaticObstacle(ctx, tile, px, py, ts) {
      if (tile.obstacle === 'rock') {
        this.drawBoulder(ctx, px + ts / 2, py + ts * 0.62, 14);
        return;
      }
      ctx.fillStyle = 'rgba(20, 33, 22, 0.32)';
      ctx.beginPath();
      ctx.ellipse(px + ts / 2 + 2, py + ts * 0.76, 17, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#62462e';
      ctx.fillRect(px + ts / 2 - 3, py + ts * 0.48, 6, 15);
      ctx.fillStyle = '#21452a';
      ctx.beginPath();
      ctx.arc(px + ts / 2, py + ts * 0.39, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#397141';
      ctx.beginPath();
      ctx.arc(px + ts * 0.43, py + ts * 0.3, 10, 0, Math.PI * 2);
      ctx.arc(px + ts * 0.59, py + ts * 0.35, 10, 0, Math.PI * 2);
      ctx.fill();
    }

    drawHazard(ctx, hazard, ts) {
      let nextIndex = hazard.index + hazard.direction;
      if (nextIndex < 0 || nextIndex >= hazard.path.length) {
        nextIndex = hazard.index - hazard.direction;
      }
      const next = hazard.path[nextIndex];
      if (next) {
        ctx.fillStyle = 'rgba(255, 115, 48, 0.12)';
        ctx.fillRect(next.x * ts + 4, next.y * ts + 4, ts - 8, ts - 8);
        ctx.strokeStyle = 'rgba(255, 176, 88, 0.8)';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.strokeRect(next.x * ts + 5, next.y * ts + 5, ts - 10, ts - 10);
        ctx.setLineDash([]);
      }

      const cx = (hazard.renderX + 0.5) * ts;
      const cy = (hazard.renderY + 0.5) * ts;
      const pulse = 0.72 + Math.sin(this.time * 6) * 0.18;
      ctx.save();
      ctx.globalAlpha = pulse;
      ctx.fillStyle = 'rgba(134, 51, 24, 0.8)';
      ctx.beginPath();
      ctx.arc(cx, cy, 21, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffc16b';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, 23 + Math.sin(this.time * 5) * 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = '25px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('🌪️', cx, cy + 1);
      ctx.restore();
    }

    drawCity(ctx, game, city, ts) {
      const px = city.x * ts;
      const py = city.y * ts;
      const cx = px + ts / 2;
      const cy = py + ts / 2;
      const fac = MiniCiv.FACTIONS[city.owner];

      // Dirt lanes meet at the central square and connect the settlement to its edges.
      ctx.fillStyle = 'rgba(70, 60, 42, 0.42)';
      ctx.fillRect(px, cy - 3, ts, 7);
      ctx.fillRect(cx - 3, py, 7, ts);
      ctx.fillStyle = 'rgba(203, 179, 126, 0.82)';
      ctx.fillRect(px, cy - 2, ts, 4);
      ctx.fillRect(cx - 2, py, 4, ts);

      ctx.fillStyle = '#c9b47d';
      ctx.beginPath();
      ctx.arc(cx, cy, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(92, 75, 48, 0.6)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Stone wall ring if constructed
      if (city.buildings.has('walls')) {
        ctx.strokeStyle = '#d4d0c5';
        ctx.lineWidth = 3;
        ctx.setLineDash([6, 3]);
        ctx.strokeRect(px + 4, py + 4, ts - 8, ts - 8);
        ctx.setLineDash([]);
      }

      const houses = [
        [cx - 23, cy - 19, 13, 13],
        [cx + 10, cy - 19, 13, 13],
        [cx - 23, cy + 5, 13, 13],
        [cx + 10, cy + 5, 13, 13],
      ];
      const visibleHouses = Math.min(houses.length, Math.max(2, city.pop + 1));
      for (let i = 0; i < houses.length; i++) {
        if (i >= visibleHouses) continue;
        this.drawSettlementBuilding(ctx, ...houses[i], fac.color, '#e8dfd1');
      }

      // Central hall anchors the settlement and grows taller for the capital.
      this.drawSettlementBuilding(
        ctx,
        cx - 8,
        cy - (city.isCapital ? 15 : 12),
        16,
        city.isCapital ? 24 : 20,
        fac.color,
        '#eee5d5',
      );
      ctx.fillStyle = '#745637';
      ctx.fillRect(cx - 2, cy + 3, 4, 8);

      // Capital star
      if (city.isCapital) {
        ctx.font = '11px "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffe07d';
        ctx.fillText('★', cx, cy - 27);
      }

      // City nameplate banner
      const label = `${city.name}`;
      ctx.font = 'bold 11px "Segoe UI", system-ui, sans-serif';
      const tw = ctx.measureText(label).width;
      const bw = tw + 30;
      const bh = 18;
      const bx = cx - bw / 2;
      const by = py + ts - 4;

      ctx.fillStyle = 'rgba(16, 22, 30, 0.92)';
      this.roundRect(ctx, bx, by, bw, bh, 6);
      ctx.fill();
      ctx.strokeStyle = fac.border;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Population badge
      ctx.fillStyle = fac.color;
      ctx.beginPath();
      ctx.arc(bx + 10, by + bh / 2, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 10px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(city.pop), bx + 10, by + bh / 2 + 0.5);

      ctx.fillStyle = '#f4efe4';
      ctx.font = 'bold 11px "Segoe UI", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(label, bx + 22, by + bh / 2 + 0.5);

      // HP bar if damaged
      if (city.hp < city.maxHp) {
        const pct = Math.max(0, city.hp / city.maxHp);
        ctx.fillStyle = 'rgba(0,0,0,0.7)';
        ctx.fillRect(bx, by - 6, bw, 4);
        ctx.fillStyle = pct > 0.5 ? '#58c07a' : (pct > 0.25 ? '#f0c45c' : '#e05a52');
        ctx.fillRect(bx, by - 6, bw * pct, 4);
      }
    }

    drawPlacedBuilding(ctx, tile, buildingId, underConstruction = false) {
      const building = MiniCiv.BUILDINGS[buildingId];
      if (!building) return;

      const ts = MiniCiv.TILE_SIZE;
      const px = tile.x * ts;
      const py = tile.y * ts;
      const faction = MiniCiv.FACTIONS[tile.owner] || MiniCiv.FACTIONS.player;
      ctx.save();
      if (underConstruction) ctx.globalAlpha = 0.62;

      if (buildingId === 'walls' || buildingId === 'citadel') {
        ctx.fillStyle = '#837e70';
        const wallInset = buildingId === 'citadel' ? 10 : 14;
        ctx.fillRect(px + wallInset, py + 18, ts - wallInset * 2, 29);
        ctx.strokeStyle = '#d7d0bc';
        ctx.lineWidth = 3;
        ctx.strokeRect(px + wallInset, py + 18, ts - wallInset * 2, 29);
        ctx.fillStyle = '#b7b2a3';
        const towerCount = buildingId === 'citadel' ? 5 : 4;
        for (let i = 0; i < towerCount; i++) {
          ctx.fillRect(px + wallInset + 2 + i * ((ts - wallInset * 2 - 6) / (towerCount - 1)), py + 14, 6, 6);
        }
        ctx.fillStyle = '#5c4a36';
        ctx.fillRect(px + 28, py + 36, 8, 11);
      } else {
        this.drawSettlementBuilding(
          ctx,
          px + 17,
          py + 17,
          30,
          34,
          faction.color,
          '#eee5d5',
          buildingId,
        );
      }

      ctx.fillStyle = 'rgba(18, 24, 32, 0.88)';
      ctx.beginPath();
      ctx.arc(px + ts - 10, py + 10, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = '12px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fff';
      ctx.fillText(building.icon, px + ts - 10, py + 10);

      if (underConstruction) {
        ctx.strokeStyle = '#ffe07d';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 3]);
        ctx.strokeRect(px + 5, py + 5, ts - 10, ts - 10);
        ctx.setLineDash([]);
      }
      ctx.restore();
    }

    drawSettlementBuilding(ctx, x, y, w, h, roofColor, wallColor, type = 'house') {
      ctx.fillStyle = 'rgba(17, 23, 24, 0.34)';
      ctx.beginPath();
      ctx.ellipse(x + w / 2 + 1, y + h, w * 0.58, 3, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = wallColor;
      ctx.fillRect(x + 1, y + h * 0.35, w - 2, h * 0.58);
      if (type === 'granary') {
        ctx.fillStyle = '#b79b68';
        ctx.beginPath();
        ctx.ellipse(x + w / 2, y + h * 0.38, w * 0.48, h * 0.3, 0, Math.PI, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#92784f';
        ctx.fillRect(x + w * 0.28, y + h * 0.55, 1, h * 0.3);
        ctx.fillRect(x + w * 0.7, y + h * 0.55, 1, h * 0.3);
      } else {
        ctx.fillStyle = roofColor;
        ctx.beginPath();
        ctx.moveTo(x - 1, y + h * 0.4);
        ctx.lineTo(x + w / 2, y);
        ctx.lineTo(x + w + 1, y + h * 0.4);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
        ctx.beginPath();
        ctx.moveTo(x + 1, y + h * 0.37);
        ctx.lineTo(x + w / 2, y + 1);
        ctx.lineTo(x + w / 2, y + h * 0.34);
        ctx.closePath();
        ctx.fill();

        if (type === 'workshop') {
          ctx.fillStyle = '#67584b';
          ctx.fillRect(x + w * 0.69, y - 2, Math.max(2, w * 0.18), h * 0.4);
          ctx.fillStyle = 'rgba(222, 222, 207, 0.58)';
          ctx.beginPath();
          ctx.arc(x + w * 0.8, y - 3, 2, 0, Math.PI * 2);
          ctx.fill();
        } else if (type === 'market') {
          ctx.strokeStyle = '#f2d89a';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(x + w * 0.25, y + h * 0.47);
          ctx.lineTo(x + w * 0.25, y + h * 0.62);
          ctx.moveTo(x + w * 0.55, y + h * 0.47);
          ctx.lineTo(x + w * 0.55, y + h * 0.62);
          ctx.stroke();
        } else if (type === 'library') {
          ctx.fillStyle = '#b7d0cf';
          ctx.fillRect(x + w * 0.39, y + h * 0.5, Math.max(2, w * 0.22), h * 0.23);
          ctx.strokeStyle = '#6e5c46';
          ctx.lineWidth = 1;
          ctx.strokeRect(x + w * 0.39, y + h * 0.5, Math.max(2, w * 0.22), h * 0.23);
        }
      }

      if (type !== 'granary') {
        ctx.fillStyle = '#72533a';
        ctx.fillRect(x + w * 0.42, y + h * 0.62, Math.max(2, w * 0.18), h * 0.31);
        if (type === 'house') {
          ctx.fillStyle = '#b7d0cf';
          ctx.fillRect(x + w * 0.16, y + h * 0.54, Math.max(2, w * 0.16), Math.max(2, h * 0.14));
        }
      }
    }

    drawUnit(ctx, game, unit, ts) {
      const def = MiniCiv.UNITS[unit.type];
      const fac = MiniCiv.FACTIONS[unit.owner];
      const attackLunge = unit.attackAnim > 0
        ? Math.sin((1 - unit.attackAnim / 0.24) * Math.PI) * 6
        : 0;
      const movementBob = unit.renderPath.length ? Math.sin(this.time * 18) * 2 : 0;
      const cx = (unit.renderX + 0.5) * ts + unit.attackDirX * attackLunge;
      const cy = (unit.renderY + 0.5) * ts - movementBob + unit.attackDirY * attackLunge;
      const isSelected = game.selectedUnitId === unit.id;
      const ready = unit.owner === 'player' && unit.moves > 0 && !unit.attacked;

      // Ground shadow
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.ellipse(cx, cy + 16, 15, 6, 0, 0, Math.PI * 2);
      ctx.fill();

      // Selection / ready halo
      if (isSelected) {
        ctx.strokeStyle = '#ffe07d';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(cx, cy, 22, 0, Math.PI * 2);
        ctx.stroke();
      } else if (ready) {
        ctx.strokeStyle = 'rgba(130, 245, 165, 0.75)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, cy, 20, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Medallion
      ctx.fillStyle = ready || unit.owner !== 'player' ? fac.color : fac.colorDark;
      ctx.beginPath();
      ctx.arc(cx, cy, 17, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = isSelected ? '#fff' : fac.border;
      ctx.lineWidth = 2;
      ctx.stroke();
      if (unit.hitFlash > 0) {
        ctx.strokeStyle = `rgba(255, 238, 214, ${Math.min(1, unit.hitFlash / 0.24)})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(cx, cy, 22, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (unit.owner === 'player') {
        this.drawPlayerSprite(ctx, cx, cy, unit);
      } else {
        ctx.font = '18px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(def.icon, cx, cy + 1);
      }

      // HP bar
      const pct = Math.max(0, unit.hp / unit.maxHp);
      const bw = 30;
      ctx.fillStyle = 'rgba(0,0,0,0.75)';
      ctx.fillRect(cx - bw / 2, cy - 25, bw, 5);
      ctx.fillStyle = pct > 0.5 ? '#58c07a' : (pct > 0.25 ? '#f0c45c' : '#e05a52');
      ctx.fillRect(cx - bw / 2 + 1, cy - 24, (bw - 2) * pct, 3);

      // Builder charges indicator
      if (def.canImprove && unit.charges > 0) {
        ctx.fillStyle = '#f0c45c';
        ctx.beginPath();
        ctx.arc(cx + 14, cy + 12, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#1b1407';
        ctx.font = 'bold 10px "Segoe UI", sans-serif';
        ctx.fillText(String(unit.charges), cx + 14, cy + 12.5);
      }
    }

    drawPlayerSprite(ctx, cx, cy, unit) {
      ctx.save();
      ctx.translate(cx, cy);

      // Cloak and tunic
      ctx.fillStyle = unit.isLeader ? '#164d7b' : '#1c3e60';
      ctx.strokeStyle = '#9bd5ff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-10, -5);
      ctx.lineTo(-7, -9);
      ctx.lineTo(0, -6);
      ctx.lineTo(7, -9);
      ctx.lineTo(10, -5);
      ctx.lineTo(8, 10);
      ctx.lineTo(0, 15);
      ctx.lineTo(-8, 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#3c91e6';
      ctx.beginPath();
      ctx.moveTo(-6, -4);
      ctx.lineTo(6, -4);
      ctx.lineTo(5, 8);
      ctx.lineTo(-5, 8);
      ctx.closePath();
      ctx.fill();

      // Boots, arms, and face
      ctx.strokeStyle = '#242b34';
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-3, 10);
      ctx.lineTo(-4, 14);
      ctx.moveTo(3, 10);
      ctx.lineTo(4, 14);
      ctx.stroke();

      ctx.strokeStyle = '#d8ad83';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-7, -3);
      ctx.lineTo(-10, 4);
      ctx.moveTo(7, -3);
      ctx.lineTo(10, 3);
      ctx.stroke();

      ctx.fillStyle = '#e9bd91';
      ctx.beginPath();
      ctx.arc(0, -10, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#493528';
      ctx.beginPath();
      ctx.arc(0, -12, 5.5, Math.PI, Math.PI * 2);
      ctx.lineTo(5, -10);
      ctx.lineTo(-5, -10);
      ctx.closePath();
      ctx.fill();

      // Unit equipment gives each player unit its own silhouette.
      ctx.strokeStyle = '#e8e5d7';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      if (unit.type === 'archer') {
        ctx.beginPath();
        ctx.arc(11, -1, 6, -Math.PI / 2, Math.PI / 2);
        ctx.moveTo(11, -7);
        ctx.lineTo(11, 5);
        ctx.stroke();
      } else if (unit.type === 'builder') {
        ctx.strokeStyle = '#8b5a2b';
        ctx.beginPath();
        ctx.moveTo(10, 4);
        ctx.lineTo(13, -9);
        ctx.stroke();
        ctx.strokeStyle = '#d8d1bd';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(10, -8);
        ctx.lineTo(16, -8);
        ctx.stroke();
      } else if (unit.type === 'settler') {
        ctx.strokeStyle = '#d9c58f';
        ctx.beginPath();
        ctx.moveTo(11, 5);
        ctx.lineTo(11, -13);
        ctx.stroke();
        ctx.fillStyle = '#f0c45c';
        ctx.beginPath();
        ctx.moveTo(12, -13);
        ctx.lineTo(17, -10);
        ctx.lineTo(12, -7);
        ctx.closePath();
        ctx.fill();
      } else if (unit.type === 'knight') {
        ctx.fillStyle = '#c9d7e2';
        ctx.strokeStyle = '#e8e5d7';
        ctx.fillRect(9, -4, 7, 9);
        ctx.strokeRect(9, -4, 7, 9);
      } else if (unit.type === 'scout') {
        ctx.strokeStyle = '#9bd5ff';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(-2, -15);
        ctx.quadraticCurveTo(3, -21, 7, -16);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(10, 4);
        ctx.lineTo(15, -12);
        ctx.moveTo(12, -1);
        ctx.lineTo(8, -4);
        ctx.stroke();
      }

      if (unit.isLeader) {
        ctx.fillStyle = '#ffe07d';
        ctx.beginPath();
        ctx.moveTo(-5, -16);
        ctx.lineTo(-4, -20);
        ctx.lineTo(-1, -17);
        ctx.lineTo(1, -21);
        ctx.lineTo(4, -17);
        ctx.lineTo(5, -16);
        ctx.closePath();
        ctx.fill();
      }

      ctx.restore();
    }

    renderMinimap(game) {
      const mctx = this.mctx;
      const mw = this.mini.width;
      const mh = this.mini.height;
      const cw = mw / game.width;
      const ch = mh / game.height;

      mctx.fillStyle = '#111923';
      mctx.fillRect(0, 0, mw, mh);

      for (let y = 0; y < game.height; y++) {
        for (let x = 0; x < game.width; x++) {
          const t = game.tiles[y][x];
          if (!t.explored.player) continue;
          mctx.fillStyle = MiniCiv.TERRAIN[t.terrain].color;
          mctx.fillRect(x * cw, y * ch, Math.ceil(cw), Math.ceil(ch));
          if (t.owner) {
            mctx.fillStyle = t.owner === 'player'
              ? 'rgba(60, 145, 230, 0.48)'
              : 'rgba(217, 77, 72, 0.48)';
            mctx.fillRect(x * cw, y * ch, Math.ceil(cw), Math.ceil(ch));
          }
          if (!t.visible.player) {
            mctx.fillStyle = 'rgba(0,0,0,0.35)';
            mctx.fillRect(x * cw, y * ch, Math.ceil(cw), Math.ceil(ch));
          }
        }
      }

      for (const c of game.cities) {
        const t = game.getTile(c.x, c.y);
        if (!t || !t.explored.player) continue;
        mctx.fillStyle = MiniCiv.FACTIONS[c.owner].border;
        mctx.fillRect(c.x * cw - 1, c.y * ch - 1, cw + 2, ch + 2);
      }

      for (const hazard of game.hazards) {
        mctx.fillStyle = '#ffae4a';
        mctx.fillRect(hazard.x * cw - 1, hazard.y * ch - 1, Math.max(3, cw + 2), Math.max(3, ch + 2));
      }

      // Camera viewport box
      const ts = MiniCiv.TILE_SIZE;
      const viewWorldW = this.viewW / game.cam.zoom;
      const viewWorldH = this.viewH / game.cam.zoom;
      const vx = ((game.cam.x - viewWorldW / 2) / (game.width * ts)) * mw;
      const vy = ((game.cam.y - viewWorldH / 2) / (game.height * ts)) * mh;
      const vw = (viewWorldW / (game.width * ts)) * mw;
      const vh = (viewWorldH / (game.height * ts)) * mh;

      mctx.strokeStyle = 'rgba(255, 235, 160, 0.9)';
      mctx.lineWidth = 1.5;
      mctx.strokeRect(vx, vy, vw, vh);
    }

    roundRect(ctx, x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w - r, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, y + h - r);
      ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      ctx.lineTo(x + r, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();
    }
  }

  MiniCiv.Renderer = Renderer;
})();
