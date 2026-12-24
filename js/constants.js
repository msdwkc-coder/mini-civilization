window.MiniCiv = window.MiniCiv || {};

MiniCiv.TILE_SIZE = 64;

MiniCiv.MAP_SIZES = {
  small: { w: 22, h: 14 },
  medium: { w: 28, h: 18 },
  large: { w: 36, h: 22 },
};

MiniCiv.SCORE_VICTORY = 200;
MiniCiv.TURN_LIMIT = 50;

MiniCiv.OBSTACLES = {
  tree: { id: 'tree', name: 'Dense Trees', icon: '🌲' },
  rock: { id: 'rock', name: 'Boulder', icon: '🪨' },
};

MiniCiv.FACTIONS = {
  player: {
    id: 'player',
    name: 'Azure Republic',
    color: '#3c91e6',
    colorDark: '#1c4d82',
    border: '#6ec0ff',
    text: '#d7eeff',
    cityNames: ['Aurelia', 'Valenport', 'Solis', 'Cresthaven', 'Meridian', 'Aldermoor', 'Dawnspire', 'Highwatch'],
  },
  ai: {
    id: 'ai',
    name: 'Crimson Empire',
    color: '#d94d48',
    colorDark: '#7a2220',
    border: '#ff8580',
    text: '#ffd9d6',
    cityNames: ['Draven', 'Ironhold', 'Cinderfall', 'Redspire', 'Bastion', 'Ashgate', 'Vaelor', 'Bloodcrest'],
  },
};

MiniCiv.TERRAIN = {
  deepWater: {
    id: 'deepWater', name: 'Deep Ocean', color: '#1b4f78', accent: '#164266',
    passable: false, moveCost: 99, defense: 0, food: 0, prod: 0, gold: 0,
  },
  water: {
    id: 'water', name: 'Coast', color: '#2b709c', accent: '#3c86b3',
    passable: false, moveCost: 99, defense: 0, food: 1, prod: 0, gold: 1,
  },
  grass: {
    id: 'grass', name: 'Grassland', color: '#5f9e4c', accent: '#508b3f',
    passable: true, moveCost: 1, defense: 0, food: 2, prod: 0, gold: 1,
  },
  plains: {
    id: 'plains', name: 'Plains', color: '#9ab057', accent: '#879c49',
    passable: true, moveCost: 1, defense: 0, food: 1, prod: 1, gold: 1,
  },
  forest: {
    id: 'forest', name: 'Forest', color: '#3f763b', accent: '#2f5c2d',
    passable: true, moveCost: 2, defense: 25, food: 1, prod: 2, gold: 0,
  },
  hills: {
    id: 'hills', name: 'Hills', color: '#8f845c', accent: '#756b48',
    passable: true, moveCost: 2, defense: 30, food: 0, prod: 2, gold: 1,
  },
  mountain: {
    id: 'mountain', name: 'Mountain', color: '#787e85', accent: '#595f66',
    passable: false, moveCost: 99, defense: 0, food: 0, prod: 0, gold: 0,
  },
};

MiniCiv.RESOURCES = {
  wheat: { id: 'wheat', name: 'Wheat', icon: '🌾', food: 2, prod: 0, gold: 0, terrains: ['grass', 'plains'] },
  goldOre: { id: 'goldOre', name: 'Gold Vein', icon: '💰', food: 0, prod: 0, gold: 3, terrains: ['hills', 'plains'] },
  timber: { id: 'timber', name: 'Fine Timber', icon: '🪵', food: 0, prod: 2, gold: 0, terrains: ['forest'] },
  stone: { id: 'stone', name: 'Stone Quarry', icon: '🪨', food: 0, prod: 2, gold: 1, terrains: ['hills'] },
  fish: { id: 'fish', name: 'Fish Shoal', icon: '🐟', food: 2, prod: 0, gold: 1, terrains: ['water'] },
};

MiniCiv.hasResourceCost = function (stockpile, cost) {
  return Object.entries(cost || {}).every(([id, amount]) => stockpile[id] >= amount);
};

MiniCiv.spendResourceCost = function (stockpile, cost) {
  if (!MiniCiv.hasResourceCost(stockpile, cost)) return false;
  for (const [id, amount] of Object.entries(cost || {})) {
    stockpile[id] -= amount;
  }
  return true;
};

MiniCiv.formatResourceCost = function (cost) {
  return Object.entries(cost || {})
    .map(([id, amount]) => `${amount}${MiniCiv.RESOURCES[id].icon}`)
    .join(' ');
};

MiniCiv.missingResourceCost = function (stockpile, cost) {
  return Object.entries(cost || {})
    .filter(([id, amount]) => stockpile[id] < amount)
    .map(([id, amount]) => `${amount - stockpile[id]} ${MiniCiv.RESOURCES[id].name}`)
    .join(', ');
};

MiniCiv.IMPROVEMENTS = {
  farm: {
    id: 'farm', name: 'Farm', icon: '🌾', costGold: 15,
    terrains: ['grass', 'plains'],
    food: 2, prod: 0, gold: 0, tech: null,
  },
  lumberMill: {
    id: 'lumberMill', name: 'Lumber Mill', icon: '🪓', costGold: 20,
    terrains: ['forest'],
    food: 0, prod: 2, gold: 1, tech: null,
  },
  mine: {
    id: 'mine', name: 'Mine', icon: '⛏️', costGold: 25,
    terrains: ['hills'],
    food: 0, prod: 2, gold: 2, tech: 'mining',
  },
  marketPost: {
    id: 'marketPost', name: 'Trading Post', icon: '🏪', costGold: 25,
    terrains: ['grass', 'plains'],
    food: 0, prod: 0, gold: 3, tech: 'currency',
  },
};

MiniCiv.UNITS = {
  settler: {
    id: 'settler', name: 'Settler', icon: '⛺',
    costProd: 36, costGold: 85,
    hp: 40, atk: 0, def: 4, moves: 2, range: 0, vision: 2,
    canSettle: true, canImprove: false, tech: null,
    desc: 'Founds a new city on open land.',
  },
  builder: {
    id: 'builder', name: 'Builder', icon: '🔨',
    costProd: 24, costGold: 55,
    hp: 40, atk: 0, def: 4, moves: 2, range: 0, vision: 2,
    canSettle: false, canImprove: true, charges: 3, tech: null,
    desc: 'Constructs Farms, Mines, and Mills (3 charges).',
  },
  scout: {
    id: 'scout', name: 'Scout', icon: '🧭',
    costProd: 16, costGold: 38,
    hp: 55, atk: 12, def: 8, moves: 3, range: 1, vision: 3,
    tech: null,
    desc: 'Fast explorer with wide vision range.',
  },
  warrior: {
    id: 'warrior', name: 'Warrior', icon: '⚔️',
    costProd: 22, costGold: 50,
    hp: 80, atk: 24, def: 18, moves: 2, range: 1, vision: 2,
    tech: null,
    desc: 'Sturdy melee infantry.',
  },
  archer: {
    id: 'archer', name: 'Archer', icon: '🏹',
    costProd: 28, costGold: 65,
    hp: 60, atk: 26, def: 10, moves: 2, range: 2, vision: 2,
    tech: 'archery',
    desc: 'Ranged attacker (range 2, no counter-damage).',
  },
  knight: {
    id: 'knight', name: 'Knight', icon: '🛡️',
    costProd: 42, costGold: 95,
    hp: 110, atk: 36, def: 26, moves: 3, range: 1, vision: 2,
    tech: 'bronzeWorking',
    desc: 'Elite armored shock unit.',
  },
};

MiniCiv.BUILDINGS = {
  granary: {
    id: 'granary', name: 'Granary', icon: '🏺', costProd: 26,
    food: 3, prod: 0, gold: 0, sci: 0, defense: 0, tech: 'agriculture', resourceCost: { wheat: 1 },
    desc: '+3 Food per turn.',
  },
  workshop: {
    id: 'workshop', name: 'Workshop', icon: '⚙️', costProd: 32,
    food: 0, prod: 3, gold: 0, sci: 0, defense: 0, tech: 'mining', resourceCost: { timber: 1 },
    desc: '+3 Production per turn.',
  },
  library: {
    id: 'library', name: 'Library', icon: '📚', costProd: 34,
    food: 0, prod: 0, gold: 0, sci: 4, defense: 0, tech: 'writing', resourceCost: { timber: 1 },
    desc: '+4 Science per turn.',
  },
  academy: {
    id: 'academy', name: 'Academy', icon: '🎓', costProd: 44,
    food: 0, prod: 0, gold: 0, sci: 7, defense: 0, tech: 'writing', resourceCost: { timber: 2, goldOre: 1 },
    upgradeFrom: 'library', desc: 'Upgrades a Library to +7 Science per turn.',
  },
  market: {
    id: 'market', name: 'Market', icon: '🪙', costProd: 30,
    food: 0, prod: 0, gold: 5, sci: 0, defense: 0, tech: 'currency', resourceCost: { goldOre: 1 },
    desc: '+5 Gold per turn.',
  },
  bank: {
    id: 'bank', name: 'Bank', icon: '🏦', costProd: 42,
    food: 0, prod: 0, gold: 8, sci: 0, defense: 0, tech: 'currency', resourceCost: { goldOre: 2, fish: 1 },
    upgradeFrom: 'market', desc: 'Upgrades a Market to +8 Gold per turn.',
  },
  walls: {
    id: 'walls', name: 'Stone Walls', icon: '🧱', costProd: 36,
    food: 0, prod: 0, gold: 0, sci: 0, defense: 50, tech: 'masonry', resourceCost: { stone: 2 },
    desc: '+50 City Max HP & stronger defense.',
  },
  citadel: {
    id: 'citadel', name: 'Citadel', icon: '🏰', costProd: 50,
    food: 0, prod: 0, gold: 0, sci: 0, defense: 80, tech: 'masonry', resourceCost: { stone: 3, goldOre: 1 },
    upgradeFrom: 'walls', desc: 'Upgrades Stone Walls to +80 City Max HP & stronger defense.',
  },
};

MiniCiv.TECH_STAGES = {
  1: 'Stage I · Settlement Foundations',
  2: 'Stage II · Civic Development',
  3: 'Stage III · Advanced Craft',
};

MiniCiv.TECHS = [
  {
    id: 'agriculture', name: 'Agriculture', cost: 16, req: [], stage: 1,
    icon: '🌾', effect: 'Unlocks Granary. +1 Food per city and from Farms.',
  },
  {
    id: 'mining', name: 'Mining', cost: 18, req: [], stage: 1,
    icon: '⛏️', effect: 'Unlocks Mine & Workshop.',
  },
  {
    id: 'archery', name: 'Archery', cost: 22, req: [], stage: 1,
    icon: '🏹', effect: 'Unlocks Archer ranged unit.',
  },
  {
    id: 'writing', name: 'Writing', cost: 28, req: ['agriculture'], stage: 2,
    icon: '📜', resourceCost: { timber: 1 }, effect: 'Unlocks Library (+4 Science) and Academy (+7 Science upgrade).',
  },
  {
    id: 'currency', name: 'Currency', cost: 32, req: ['mining'], stage: 2,
    icon: '🪙', resourceCost: { goldOre: 1 }, effect: 'Unlocks Market, Trading Post, and Bank (+8 Gold upgrade).',
  },
  {
    id: 'masonry', name: 'Masonry', cost: 34, req: ['mining'], stage: 2,
    icon: '🧱', resourceCost: { stone: 1 }, effect: 'Unlocks Stone Walls and Citadel (+80 City Max HP upgrade).',
  },
  {
    id: 'bronzeWorking', name: 'Bronze Working', cost: 42, req: ['archery', 'mining'], stage: 3,
    icon: '🛡️', effect: 'Unlocks Knight. +15% unit attack.',
  },
  {
    id: 'engineering', name: 'Engineering', cost: 52, req: ['masonry', 'writing'], stage: 3,
    icon: '⚙️', effect: '+2 Production & +2 Science per city.',
  },
];

MiniCiv.TECH_STAGE_REQUIREMENTS = {
  2: ['agriculture', 'mining', 'archery'],
  3: ['writing', 'currency', 'masonry'],
};

MiniCiv.isTechUnlocked = function (faction, tech) {
  const stageRequirements = MiniCiv.TECH_STAGE_REQUIREMENTS[tech.stage] || [];
  return tech.req.every(id => faction.techs.has(id))
    && stageRequirements.every(id => faction.techs.has(id));
};

MiniCiv.TECH_MAP = {};
MiniCiv.TECHS.forEach(t => { MiniCiv.TECH_MAP[t.id] = t; });
