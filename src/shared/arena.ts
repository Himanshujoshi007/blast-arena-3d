import { GrenadeId, MapId, WeaponId } from './types';

export interface ArenaBox {
  id: string;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  color: string;
  materialKind: 'ground' | 'concrete' | 'container' | 'wood';
}

export interface JumpPadDef {
  id: string;
  x: number;
  y: number;
  z: number;
  radius: number;
  boostY: number;
}

export interface LootDef {
  id: string;
  kind: 'weapon' | 'medkit' | 'armor' | 'grenade' | 'spore' | 'ammo';
  weapon?: WeaponId;
  grenade?: GrenadeId;
  x: number;
  y: number;
  z: number;
}

export interface PropClusterDef {
  kind: 'tree' | 'rock' | 'pillar';
  x: number;
  y: number;
  z: number;
  scale: number;
}

export interface MapConfig {
  id: MapId;
  halfSize: number;
  skyColor: string;
  groundColor: string;
  boxes: ArenaBox[];
  jumpPads: JumpPadDef[];
  loot: LootDef[];
  props: PropClusterDef[];
  spawns: Array<{ x: number; y: number; z: number }>;
}

const WEAPON_POOL: WeaponId[] = [
  'pulse-rifle',
  'scatter-blaster',
  'boom-launcher',
  'bolt-sniper',
  'railgun',
  'mushroom-gun',
];

const GRENADE_POOL: GrenadeId[] = ['frag', 'flash', 'sticky'];

function generateLootField(half: number): LootDef[] {
  const loot: LootDef[] = [];
  let idx = 0;

  // Deterministic pseudo-random spread across the 400x400 map + central armory
  const ringCoords = [
    [-12, -8], [-6, -8], [0, -8], [6, -8], [12, -8],
    [-12, 8], [0, 8], [12, 8],
    [-45, -45], [45, -45], [-45, 45], [45, 45],
    [-85, -30], [85, -30], [-85, 30], [85, 30],
    [0, -90], [0, 90], [-110, 0], [110, 0],
    [-65, -95], [65, -95], [-65, 95], [65, 95],
    [-125, -110], [125, -110], [-125, 110], [125, 110],
  ];

  ringCoords.forEach(([x, z], i) => {
    const mod = i % 5;
    if (mod === 0 || mod === 1) {
      loot.push({
        id: `loot-${idx++}`,
        kind: 'weapon',
        weapon: WEAPON_POOL[i % WEAPON_POOL.length],
        x,
        y: 0.9,
        z,
      });
    } else if (mod === 2) {
      loot.push({ id: `loot-${idx++}`, kind: i % 4 === 2 ? 'ammo' : 'armor', x, y: 0.9, z });
    } else if (mod === 3) {
      loot.push({
        id: `loot-${idx++}`,
        kind: 'grenade',
        grenade: GRENADE_POOL[i % GRENADE_POOL.length],
        x,
        y: 0.9,
        z,
      });
    } else {
      loot.push({
        id: `loot-${idx++}`,
        kind: i % 10 === 4 ? 'spore' : 'medkit',
        x,
        y: 0.9,
        z,
      });
    }
  });

  // Extra sniper rifles & ammo boxes on watchtowers & center
  loot.push(
    { id: `loot-${idx++}`, kind: 'ammo', x: -6, y: 0.9, z: 0 },
    { id: `loot-${idx++}`, kind: 'ammo', x: 6, y: 0.9, z: 0 },
    { id: `loot-${idx++}`, kind: 'weapon', weapon: 'bolt-sniper', x: -75, y: 5.7, z: -75 },
    { id: `loot-${idx++}`, kind: 'weapon', weapon: 'railgun', x: 75, y: 5.7, z: 75 },
    { id: `loot-${idx++}`, kind: 'weapon', weapon: 'mushroom-gun', x: -75, y: 5.7, z: 75 },
    { id: `loot-${idx++}`, kind: 'weapon', weapon: 'boom-launcher', x: 75, y: 5.7, z: -75 }
  );

  void half;
  return loot;
}

function generateProps(kind: 'tree' | 'rock' | 'pillar', count: number, seedOffset: number): PropClusterDef[] {
  const props: PropClusterDef[] = [];
  for (let i = 0; i < count; i++) {
    const a = (i * 137.5 + seedOffset) * (Math.PI / 180);
    const r = 28 + ((i * 29) % 155);
    props.push({
      kind,
      x: Math.round(Math.cos(a) * r),
      y: 0,
      z: Math.round(Math.sin(a) * r),
      scale: 0.9 + ((i * 7) % 6) * 0.18,
    });
  }
  return props;
}

export function getMapConfig(mapId: MapId): MapConfig {
  const halfSize = 195;

  const commonBuildings: ArenaBox[] = [
    // Perimeter walls
    { id: 'wall-n', x: 0, y: 4, z: -200, w: 404, h: 9, d: 2, color: '#475569', materialKind: 'concrete' },
    { id: 'wall-s', x: 0, y: 4, z: 200, w: 404, h: 9, d: 2, color: '#475569', materialKind: 'concrete' },
    { id: 'wall-e', x: 200, y: 4, z: 0, w: 2, h: 9, d: 404, color: '#475569', materialKind: 'concrete' },
    { id: 'wall-w', x: -200, y: 4, z: 0, w: 2, h: 9, d: 404, color: '#475569', materialKind: 'concrete' },

    // Central Compound Bunkers & Armory
    { id: 'center-pad', x: 0, y: 0.2, z: 0, w: 32, h: 0.4, d: 24, color: '#334155', materialKind: 'concrete' },
    { id: 'bunker-n', x: 0, y: 1.4, z: -28, w: 14, h: 2.8, d: 3, color: '#64748b', materialKind: 'concrete' },
    { id: 'bunker-s', x: 0, y: 1.4, z: 28, w: 14, h: 2.8, d: 3, color: '#64748b', materialKind: 'concrete' },
    { id: 'bunker-w', x: -32, y: 1.4, z: 0, w: 3, h: 2.8, d: 14, color: '#64748b', materialKind: 'concrete' },
    { id: 'bunker-e', x: 32, y: 1.4, z: 0, w: 3, h: 2.8, d: 14, color: '#64748b', materialKind: 'concrete' },

    // Shipping Containers (Hiding places!)
    { id: 'c1', x: -45, y: 2.0, z: -45, w: 5, h: 4, d: 12, color: '#c2410c', materialKind: 'container' },
    { id: 'c2', x: 45, y: 2.0, z: -45, w: 5, h: 4, d: 12, color: '#0369a1', materialKind: 'container' },
    { id: 'c3', x: -45, y: 2.0, z: 45, w: 5, h: 4, d: 12, color: '#15803d', materialKind: 'container' },
    { id: 'c4', x: 45, y: 2.0, z: 45, w: 5, h: 4, d: 12, color: '#b91c1c', materialKind: 'container' },
    { id: 'c5', x: -95, y: 2.0, z: 0, w: 12, h: 4, d: 5, color: '#ca8a04', materialKind: 'container' },
    { id: 'c6', x: 95, y: 2.0, z: 0, w: 12, h: 4, d: 5, color: '#4338ca', materialKind: 'container' },

    // 4 Sniper Watchtowers
    { id: 'tw-nw', x: -75, y: 4.5, z: -75, w: 14, h: 1, d: 14, color: '#475569', materialKind: 'concrete' },
    { id: 'tw-ne', x: 75, y: 4.5, z: -75, w: 14, h: 1, d: 14, color: '#475569', materialKind: 'concrete' },
    { id: 'tw-sw', x: -75, y: 4.5, z: 75, w: 14, h: 1, d: 14, color: '#475569', materialKind: 'concrete' },
    { id: 'tw-se', x: 75, y: 4.5, z: 75, w: 14, h: 1, d: 14, color: '#475569', materialKind: 'concrete' },
  ];

  const jumpPads: JumpPadDef[] = [
    { id: 'jp-nw', x: -62, y: 0.12, z: -62, radius: 2.4, boostY: 26 },
    { id: 'jp-ne', x: 62, y: 0.12, z: -62, radius: 2.4, boostY: 26 },
    { id: 'jp-sw', x: -62, y: 0.12, z: 62, radius: 2.4, boostY: 26 },
    { id: 'jp-se', x: 62, y: 0.12, z: 62, radius: 2.4, boostY: 26 },
  ];

  const spawns = [
    { x: -24, y: 1.5, z: -20 },
    { x: 24, y: 1.5, z: -20 },
    { x: -24, y: 1.5, z: 20 },
    { x: 24, y: 1.5, z: 20 },
    { x: -60, y: 1.5, z: 0 },
    { x: 60, y: 1.5, z: 0 },
    { x: 0, y: 1.5, z: -60 },
    { x: 0, y: 1.5, z: 60 },
  ];

  if (mapId === 'cyber-city') {
    return {
      id: 'cyber-city',
      halfSize,
      skyColor: '#070b1a',
      groundColor: '#111827',
      boxes: [
        { id: 'floor', x: 0, y: -0.5, z: 0, w: 400, h: 1, d: 400, color: '#111827', materialKind: 'ground' },
        ...commonBuildings,
      ],
      jumpPads,
      loot: generateLootField(halfSize),
      props: generateProps('pillar', 55, 17),
      spawns,
    };
  }

  if (mapId === 'forest-outpost') {
    return {
      id: 'forest-outpost',
      halfSize,
      skyColor: '#38bdf8',
      groundColor: '#2f6829',
      boxes: [
        { id: 'floor', x: 0, y: -0.5, z: 0, w: 400, h: 1, d: 400, color: '#2f6829', materialKind: 'ground' },
        ...commonBuildings,
      ],
      jumpPads,
      loot: generateLootField(halfSize),
      props: [...generateProps('tree', 70, 5), ...generateProps('rock', 35, 91)],
      spawns,
    };
  }

  // desert-valley (Rich Golden-Hour Tactical Theme)
  return {
    id: 'desert-valley',
    halfSize,
    skyColor: '#0284c7',
    groundColor: '#d6b47e',
    boxes: [
      { id: 'floor', x: 0, y: -0.5, z: 0, w: 400, h: 1, d: 400, color: '#d6b47e', materialKind: 'ground' },
      ...commonBuildings,
    ],
    jumpPads,
    loot: generateLootField(halfSize),
    props: generateProps('rock', 60, 42),
    spawns,
  };
}
