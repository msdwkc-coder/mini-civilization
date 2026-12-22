# Mini Civilization 2D

A lightweight, turn-based 2D civilization strategy game built with vanilla **HTML**, **CSS**, **JavaScript**, and **HTML5 Canvas** — no build tools or external dependencies required.

## Features
- Procedural island/continent map generation with coastlines, resources, and a land bridge between rival empires
- Turn-based unit movement (BFS pathfinding), melee & ranged combat, and Fog of War
- City founding, population growth, expanding borders, production queues, and gold recruitment
- Tile improvements built by Builders (`Farm`, `Lumber Mill`, `Mine`, `Trading Post`)
- 8-technology research tree unlocking new units, buildings, and bonuses
- Rival AI civilization (`Crimson Empire`) with Easy, Normal, and Hard difficulty
- Interactive minimap, camera pan/zoom, floating combat/yield text, and procedural Web Audio sound effects

## How to Play
Open `index.html` directly in your web browser, choose a map size and difficulty, and click **Start New Empire**.

### Controls
- **Left Click:** Select a tile, unit, or city; click green tiles to move or red tiles to attack
- **Pan / Zoom:** Drag mouse, `WASD` / Arrow keys, click the minimap, or use the scroll wheel
- **Found City:** `F` (with a Settler selected)
- **Tech Tree:** `T`
- **Help:** `H`
- **Cycle Ready Unit:** `Tab`
- **End Turn:** `Space` / `Enter`
- **Deselect:** `Esc` or Right Click

## Project Structure
```
index.html        # Layout, HUD, modals, and canvas mount
style.css         # UI styling and responsive panels
js/constants.js   # Terrain, resources, units, buildings, factions, tech tree
js/map.js         # Procedural map generator and tile yields
js/game.js        # Core game engine, combat, city logic, AI, audio
js/renderer.js    # 2D Canvas and minimap renderer
js/main.js        # Input handling, DOM UI bindings, animation loop
```
