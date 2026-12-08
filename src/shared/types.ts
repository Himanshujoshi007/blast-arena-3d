export type WeaponId =
  | 'pulse-rifle'
  | 'scatter-blaster'
  | 'boom-launcher'
  | 'bolt-sniper'
  | 'railgun'
  | 'mushroom-gun';

export type GrenadeId = 'frag' | 'flash' | 'sticky';

export type MapId = 'desert-valley' | 'cyber-city' | 'forest-outpost';

export type HatId = 'none' | 'visor' | 'horns' | 'crown' | 'propeller' | 'ninja';

export type CameraMode = 'tpp-shoulder' | 'tpp-far' | 'tpp-top' | 'fpp';

export interface WeaponDef {
  id: WeaponId;
  name: string;
  color: string;
  cooldown: number;
  damage: number;
  speed: number;
  pellets: number;
  spread: number;
  knockback: number;
  splashRadius: number;
  magSize: number;
  startReserve: number;
  reloadTime: number;
  isSniper?: boolean;
  scopeZoom?: number;
  triggersHallucination?: boolean;
  gravity: number;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  'pulse-rifle': {
    id: 'pulse-rifle',
    name: 'Pulse Rifle',
    color: '#00F5D4',
    cooldown: 0.13,
    damage: 18,
    speed: 95,
    pellets: 1,
    spread: 0.012,
    knockback: 3,
    splashRadius: 0,
    magSize: 30,
    startReserve: 120,
    reloadTime: 1.2,
    gravity: 0,
  },
  'scatter-blaster': {
    id: 'scatter-blaster',
    name: 'Scatter Shotgun',
    color: '#FF006E',
    cooldown: 0.58,
    damage: 16,
    speed: 75,
    pellets: 6,
    spread: 0.13,
    knockback: 8,
    splashRadius: 0,
    magSize: 8,
    startReserve: 32,
    reloadTime: 1.4,
    gravity: 0,
  },
  'boom-launcher': {
    id: 'boom-launcher',
    name: 'Boom Launcher',
    color: '#FB5607',
    cooldown: 0.8,
    damage: 65,
    speed: 52,
    pellets: 1,
    spread: 0.01,
    knockback: 20,
    splashRadius: 6.0,
    magSize: 4,
    startReserve: 12,
    reloadTime: 1.6,
    gravity: 9.0,
  },
  'bolt-sniper': {
    id: 'bolt-sniper',
    name: 'Bolt Sniper',
    color: '#A3E635',
    cooldown: 1.0,
    damage: 200,
    speed: 180,
    pellets: 1,
    spread: 0.0005,
    knockback: 14,
    splashRadius: 0,
    magSize: 5,
    startReserve: 20,
    reloadTime: 1.6,
    isSniper: true,
    scopeZoom: 2.6,
    gravity: 0,
  },
  railgun: {
    id: 'railgun',
    name: 'Railgun Sniper',
    color: '#FEE440',
    cooldown: 1.1,
    damage: 200,
    speed: 220,
    pellets: 1,
    spread: 0.0005,
    knockback: 16,
    splashRadius: 0,
    magSize: 4,
    startReserve: 16,
    reloadTime: 1.7,
    isSniper: true,
    scopeZoom: 3.4,
    gravity: 0,
  },
  'mushroom-gun': {
    id: 'mushroom-gun',
    name: 'Mushroom Gun',
    color: '#D946EF',
    cooldown: 0.5,
    damage: 12,
    speed: 72,
    pellets: 1,
    spread: 0.015,
    knockback: 5,
    splashRadius: 0,
    magSize: 3,
    startReserve: 0,
    reloadTime: 1.2,
    triggersHallucination: true,
    gravity: 0,
  },
};

export const AVATAR_COLORS = [
  '#3A86FF',
  '#FF006E',
  '#06D6A0',
  '#FFBE0B',
  '#8338EC',
  '#FB5607',
  '#00F5D4',
  '#FF4D6D',
];

export const HAT_OPTIONS: Array<{ id: HatId; label: string }> = [
  { id: 'none', label: 'None' },
  { id: 'visor', label: 'Cyber Visor' },
  { id: 'horns', label: 'Viking Horns' },
  { id: 'crown', label: 'Royal Crown' },
  { id: 'propeller', label: 'Propeller Cap' },
  { id: 'ninja', label: 'Ninja Band' },
];

export const MAP_OPTIONS: Array<{ id: MapId; name: string; desc: string }> = [
  { id: 'desert-valley', name: 'Desert Valley (400m)', desc: 'Open dunes, sniper towers, bunkers & containers' },
  { id: 'cyber-city', name: 'Cyber City (400m)', desc: 'Neon compounds, rooftops, portals & jump pads' },
  { id: 'forest-outpost', name: 'Forest Outpost (400m)', desc: 'Dense trees, rocks, stealth cover & cabins' },
];

export interface AvatarConfig {
  color: string;
  hat: HatId;
  weapon: WeaponId;
}

export interface PlayerInput {
  moveX: number;
  moveZ: number;
  aimYaw: number;
  aimPitch: number;
  jump: boolean;
  sprint: boolean;
  shoot: boolean;
  reload?: boolean;
  activeSlot?: 0 | 1;
  throwGrenade?: GrenadeId;
  useMedkit?: boolean;
}

export interface GunSlotState {
  weapon: WeaponId;
  mag: number;
  reserve: number;
}

export interface PlayerState {
  id: string;
  name: string;
  isBot: boolean;
  avatar: AvatarConfig;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  hp: number;
  maxHp: number;
  armor: number;
  kills: number;
  deaths: number;
  slots: [GunSlotState, GunSlotState | null];
  activeSlot: 0 | 1;
  reloading: boolean;
  medkits: number;
  grenades: Record<GrenadeId, number>;
  hallucinating: boolean;
  flashed: boolean;
  shielded: boolean;
  dead: boolean;
}

export interface ProjectileState {
  id: string;
  ownerId: string;
  weapon: WeaponId;
  x: number;
  y: number;
  z: number;
}

export interface GrenadeEntityState {
  id: string;
  kind: GrenadeId;
  x: number;
  y: number;
  z: number;
}

export interface LootState {
  id: string;
  kind: 'weapon' | 'medkit' | 'armor' | 'grenade' | 'spore' | 'ammo';
  weapon?: WeaponId;
  grenade?: GrenadeId;
  x: number;
  y: number;
  z: number;
  active: boolean;
}

export interface KillFeedItem {
  id: string;
  killer: string;
  victim: string;
  weapon: string;
}

export interface ArenaSnapshot {
  roomCode: string;
  mapId: MapId;
  phase: 'lobby' | 'playing' | 'match-end';
  timer: number;
  hostId: string;
  winnerName: string | null;
  players: PlayerState[];
  projectiles: ProjectileState[];
  grenades: GrenadeEntityState[];
  loot: LootState[];
  killFeed: KillFeedItem[];
  recentHits: Array<{ attackerId: string; x: number; y: number; z: number; kill: boolean }>;
}

export interface LobbyInfo {
  roomCode: string;
  mapId: MapId;
  hostId: string;
  fillBots: boolean;
  players: Array<{
    id: string;
    name: string;
    isBot: boolean;
    avatar: AvatarConfig;
  }>;
}
