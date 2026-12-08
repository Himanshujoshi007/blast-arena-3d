import * as CANNON from 'cannon-es';
import { Server } from 'socket.io';
import { getMapConfig, MapConfig } from '../shared/arena';
import {
  ArenaSnapshot,
  AVATAR_COLORS,
  AvatarConfig,
  GrenadeEntityState,
  GrenadeId,
  GunSlotState,
  HAT_OPTIONS,
  KillFeedItem,
  LobbyInfo,
  MapId,
  PlayerInput,
  PlayerState,
  WeaponId,
  WEAPONS,
} from '../shared/types';

const BOT_NAMES = ['Nova', 'Vortex', 'Blaze', 'Pixel', 'Echo', 'Glitch', 'Spark'];
const MAX_PLAYERS = 8;
const PLAYER_RADIUS = 0.6;
const MATCH_DURATION = 600;
const SCORE_LIMIT = 20;

interface ServerPlayer {
  id: string;
  name: string;
  isBot: boolean;
  avatar: AvatarConfig;
  body: CANNON.Body | null;
  input: PlayerInput;
  hp: number;
  maxHp: number;
  armor: number;
  kills: number;
  deaths: number;
  slots: [GunSlotState, GunSlotState | null];
  activeSlot: 0 | 1;
  reloadTimer: number;
  medkits: number;
  grenades: Record<GrenadeId, number>;
  shootCooldown: number;
  grenadeCooldown: number;
  coyoteTimer: number;
  jumpBuffer: number;
  airJumpsLeft: number;
  wasJumpPressed: boolean;
  hallucinationTimer: number;
  flashedTimer: number;
  shieldTimer: number;
  respawnTimer: number;
  grounded: boolean;
  botThinkTimer: number;
  botGoal: { x: number; z: number };
}

interface ServerProjectile {
  id: string;
  ownerId: string;
  ownerName: string;
  weapon: WeaponId;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
}

interface ServerGrenade {
  id: string;
  ownerId: string;
  ownerName: string;
  kind: GrenadeId;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  fuse: number;
  stuck: boolean;
}

interface ServerLoot {
  id: string;
  kind: 'weapon' | 'medkit' | 'armor' | 'grenade' | 'spore' | 'ammo';
  weapon?: WeaponId;
  grenade?: GrenadeId;
  x: number;
  y: number;
  z: number;
  active: boolean;
  respawnTimer: number;
}

function makeGunSlot(weapon: WeaponId): GunSlotState {
  const def = WEAPONS[weapon];
  return { weapon, mag: def.magSize, reserve: def.startReserve };
}

function sanitizeName(raw: string): string {
  return (raw || 'Striker').replace(/[<>&"'`]/g, '').trim().slice(0, 14) || 'Striker';
}

function sanitizeAvatar(raw?: Partial<AvatarConfig>): AvatarConfig {
  const color = raw?.color && AVATAR_COLORS.includes(raw.color) ? raw.color : AVATAR_COLORS[0];
  const hat = raw?.hat && HAT_OPTIONS.some((h) => h.id === raw.hat) ? raw.hat : 'visor';
  const weapon = raw?.weapon && WEAPONS[raw.weapon] ? raw.weapon : 'pulse-rifle';
  return { color, hat, weapon };
}

export class GameRoom {
  public readonly roomCode: string;
  public hostId: string;
  public fillBots = true;
  public mapId: MapId = 'desert-valley';

  private io: Server;
  private mapConfig: MapConfig = getMapConfig('desert-valley');
  private phase: 'lobby' | 'playing' | 'match-end' = 'lobby';
  private timer = MATCH_DURATION;
  private winnerName: string | null = null;

  private players = new Map<string, ServerPlayer>();
  private projectiles: ServerProjectile[] = [];
  private grenades: ServerGrenade[] = [];
  private loot: ServerLoot[] = [];
  private killFeed: KillFeedItem[] = [];
  private recentHits: Array<{ attackerId: string; x: number; y: number; z: number; kill: boolean }> = [];

  private world: CANNON.World;
  private playerMat: CANNON.Material;
  private worldMat: CANNON.Material;
  private loopHandle: NodeJS.Timeout | null = null;
  private lastTick = Date.now();
  private broadcastAccum = 0;
  private seqCounter = 0;

  constructor(roomCode: string, hostId: string, io: Server) {
    this.roomCode = roomCode;
    this.hostId = hostId;
    this.io = io;

    this.world = new CANNON.World({
      gravity: new CANNON.Vec3(0, -30, 0),
    });
    this.world.broadphase = new CANNON.SAPBroadphase(this.world);
    this.playerMat = new CANNON.Material('player');
    this.worldMat = new CANNON.Material('world');

    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.playerMat, this.worldMat, {
        friction: 0.04,
        restitution: 0.02,
      })
    );
  }

  public get humanCount(): number {
    let c = 0;
    for (const p of this.players.values()) if (!p.isBot) c++;
    return c;
  }

  public setMap(mapId: MapId): void {
    this.mapId = mapId;
    this.emitLobbyInfo();
  }

  public updateAvatar(id: string, avatar: AvatarConfig): void {
    const p = this.players.get(id);
    if (!p) return;
    p.avatar = sanitizeAvatar(avatar);
    this.emitLobbyInfo();
  }

  public addHumanPlayer(id: string, name: string, avatar?: Partial<AvatarConfig>): void {
    if (this.players.has(id)) return;
    const safeAvatar = sanitizeAvatar(avatar);
    const color = avatar?.color ? safeAvatar.color : AVATAR_COLORS[this.players.size % AVATAR_COLORS.length];

    this.players.set(id, {
      id,
      name: sanitizeName(name),
      isBot: false,
      avatar: { ...safeAvatar, color },
      body: null,
      input: {
        moveX: 0,
        moveZ: 0,
        aimYaw: 0,
        aimPitch: 0,
        jump: false,
        sprint: false,
        shoot: false,
      },
      hp: 100,
      maxHp: 100,
      armor: 25,
      kills: 0,
      deaths: 0,
      slots: [makeGunSlot(safeAvatar.weapon), makeGunSlot('bolt-sniper')],
      activeSlot: 0,
      reloadTimer: 0,
      medkits: 1,
      grenades: { frag: 1, flash: 1, sticky: 1 },
      shootCooldown: 0,
      grenadeCooldown: 0,
      coyoteTimer: 0,
      jumpBuffer: 0,
      airJumpsLeft: 1,
      wasJumpPressed: false,
      hallucinationTimer: 0,
      flashedTimer: 0,
      shieldTimer: 3,
      respawnTimer: 0,
      grounded: false,
      botThinkTimer: 0,
      botGoal: { x: 0, z: 0 },
    });

    if (this.phase === 'playing') {
      this.spawnPlayerBody(this.players.get(id)!);
    }
    this.emitLobbyInfo();
  }

  public removePlayer(id: string): void {
    const p = this.players.get(id);
    if (!p) return;
    if (p.body) this.world.removeBody(p.body);
    this.players.delete(id);
    if (this.hostId === id) {
      const next = Array.from(this.players.values()).find((x) => !x.isBot);
      if (next) this.hostId = next.id;
    }
    this.emitLobbyInfo();
  }

  public setFillBots(fill: boolean): void {
    this.fillBots = fill;
    this.emitLobbyInfo();
  }

  public handleInstantShoot(id: string, aimYaw: number, aimPitch: number): void {
    const p = this.players.get(id);
    if (!p || p.isBot || !p.body || p.respawnTimer > 0 || this.phase !== 'playing') return;
    p.input.aimYaw = aimYaw;
    p.input.aimPitch = aimPitch;
    if (p.shootCooldown <= 0 && p.reloadTimer <= 0) {
      this.fireWeapon(p);
    }
  }

  public handleInput(id: string, input: PlayerInput): void {
    const p = this.players.get(id);
    if (!p || p.isBot) return;
    p.input = input;

    if (input.activeSlot === 0 || input.activeSlot === 1) {
      if (p.slots[input.activeSlot]) {
        p.activeSlot = input.activeSlot;
        p.reloadTimer = 0;
      }
    }
    if (input.reload && p.reloadTimer <= 0) {
      this.startReload(p);
    }
    if (input.jump) p.jumpBuffer = 0.12;
    if (input.useMedkit && p.medkits > 0 && p.hp < p.maxHp && Boolean(p.body)) {
      p.medkits--;
      p.hp = Math.min(p.maxHp, p.hp + 60);
    }
    if (input.throwGrenade && p.grenadeCooldown <= 0 && p.body && p.grenades[input.throwGrenade] > 0) {
      this.throwGrenade(p, input.throwGrenade);
    }
  }

  public startMatch(requesterId: string): void {
    if (requesterId !== this.hostId) return;
    if (this.phase === 'playing') return;

    this.mapConfig = getMapConfig(this.mapId);

    for (const [id, p] of Array.from(this.players.entries())) {
      if (p.isBot) {
        if (p.body) this.world.removeBody(p.body);
        this.players.delete(id);
      } else {
        p.kills = 0;
        p.deaths = 0;
        p.slots = [makeGunSlot(p.avatar.weapon), makeGunSlot('bolt-sniper')];
        p.activeSlot = 0;
        p.reloadTimer = 0;
        p.medkits = 1;
        p.grenades = { frag: 1, flash: 1, sticky: 1 };
      }
    }

    if (this.fillBots) {
      const weaponKeys: WeaponId[] = ['pulse-rifle', 'scatter-blaster', 'boom-launcher', 'bolt-sniper'];
      let i = 0;
      while (this.players.size < MAX_PLAYERS) {
        const botId = `bot-${i}-${Date.now().toString(36).slice(-3)}`;
        const w = weaponKeys[i % weaponKeys.length];
        const hat = HAT_OPTIONS[(i + 1) % HAT_OPTIONS.length].id;
        const color = AVATAR_COLORS[this.players.size % AVATAR_COLORS.length];
        this.players.set(botId, {
          id: botId,
          name: BOT_NAMES[i % BOT_NAMES.length],
          isBot: true,
          avatar: { color, hat, weapon: w },
          body: null,
          input: {
            moveX: 0,
            moveZ: 0,
            aimYaw: 0,
            aimPitch: 0,
            jump: false,
            sprint: false,
            shoot: false,
          },
          hp: 100,
          maxHp: 100,
          armor: 20,
          kills: 0,
          deaths: 0,
          slots: [makeGunSlot(w), null],
          activeSlot: 0,
          reloadTimer: 0,
          medkits: 0,
          grenades: { frag: 0, flash: 0, sticky: 0 },
          shootCooldown: 0,
          grenadeCooldown: 0,
          coyoteTimer: 0,
          jumpBuffer: 0,
          airJumpsLeft: 1,
          wasJumpPressed: false,
          hallucinationTimer: 0,
          flashedTimer: 0,
          shieldTimer: 2,
          respawnTimer: 0,
          grounded: false,
          botThinkTimer: Math.random() * 0.4,
          botGoal: { x: 0, z: 0 },
        });
        i++;
      }
    }

    this.buildArenaWorld();
    this.phase = 'playing';
    this.timer = MATCH_DURATION;
    this.winnerName = null;
    this.killFeed = [];
    this.projectiles = [];
    this.grenades = [];

    for (const p of this.players.values()) {
      this.spawnPlayerBody(p);
    }

    this.startLoop();
    this.broadcastSnapshot();
  }

  private buildArenaWorld(): void {
    for (const b of [...this.world.bodies]) {
      this.world.removeBody(b);
    }

    for (const box of this.mapConfig.boxes) {
      const body = new CANNON.Body({
        mass: 0,
        material: this.worldMat,
        position: new CANNON.Vec3(box.x, box.y, box.z),
      });
      body.addShape(new CANNON.Box(new CANNON.Vec3(box.w / 2, box.h / 2, box.d / 2)));
      this.world.addBody(body);
    }

    this.loot = this.mapConfig.loot.map((l) => ({
      ...l,
      active: true,
      respawnTimer: 0,
    }));
  }

  private spawnPlayerBody(p: ServerPlayer): void {
    if (p.body) this.world.removeBody(p.body);
    const sp = this.mapConfig.spawns[Math.floor(Math.random() * this.mapConfig.spawns.length)];
    const body = new CANNON.Body({
      mass: 1,
      material: this.playerMat,
      position: new CANNON.Vec3(sp.x, sp.y, sp.z),
      linearDamping: 0.14,
      fixedRotation: true,
    });
    body.addShape(new CANNON.Sphere(PLAYER_RADIUS));
    this.world.addBody(body);
    p.body = body;
    p.hp = p.maxHp;
    p.armor = 25;
    p.hallucinationTimer = 0;
    p.flashedTimer = 0;
    p.shieldTimer = 3.0;
    p.respawnTimer = 0;
  }

  private startLoop(): void {
    if (this.loopHandle) return;
    this.lastTick = Date.now();
    this.loopHandle = setInterval(() => this.tick(), 1000 / 60);
  }

  public stopLoop(): void {
    if (this.loopHandle) {
      clearInterval(this.loopHandle);
      this.loopHandle = null;
    }
  }

  private tick(): void {
    const now = Date.now();
    const dt = Math.min(0.05, (now - this.lastTick) / 1000);
    this.lastTick = now;

    if (this.phase === 'lobby') return;
    this.timer -= dt;

    if (this.phase === 'match-end') {
      if (this.timer <= 0) {
        this.phase = 'lobby';
        this.stopLoop();
        this.emitLobbyInfo();
        this.broadcastSnapshot();
      } else {
        this.broadcastAccum += dt;
        if (this.broadcastAccum >= 1 / 20) {
          this.broadcastAccum = 0;
          this.broadcastSnapshot();
        }
      }
      return;
    }

    for (const l of this.loot) {
      if (!l.active) {
        l.respawnTimer -= dt;
        if (l.respawnTimer <= 0) l.active = true;
      }
    }

    for (const p of this.players.values()) {
      if (p.respawnTimer > 0) {
        p.respawnTimer -= dt;
        if (p.respawnTimer <= 0) this.spawnPlayerBody(p);
        continue;
      }
      if (!p.body) continue;
      if (p.isBot) this.updateBotAI(p, dt);
      this.stepPlayer(p, dt);
    }

    this.world.step(1 / 60, dt, 2);
    this.stepProjectiles(dt);
    this.stepGrenades(dt);

    if (this.timer <= 0) this.endMatch();

    this.broadcastAccum += dt;
    if (this.broadcastAccum >= 1 / 45) {
      this.broadcastAccum = 0;
      this.broadcastSnapshot();
    }
  }

  private stepPlayer(p: ServerPlayer, dt: number): void {
    const body = p.body!;
    if (p.shootCooldown > 0) p.shootCooldown -= dt;
    if (p.grenadeCooldown > 0) p.grenadeCooldown -= dt;
    if (p.reloadTimer > 0) {
      p.reloadTimer -= dt;
      if (p.reloadTimer <= 0) {
        this.finishReload(p);
      }
    }
    if (p.hallucinationTimer > 0) p.hallucinationTimer -= dt;
    if (p.flashedTimer > 0) p.flashedTimer -= dt;
    if (p.shieldTimer > 0) p.shieldTimer -= dt;
    if (p.jumpBuffer > 0) p.jumpBuffer -= dt;

    const from = new CANNON.Vec3(body.position.x, body.position.y, body.position.z);
    const to = new CANNON.Vec3(body.position.x, body.position.y - PLAYER_RADIUS - 0.22, body.position.z);
    const res = new CANNON.RaycastResult();
    this.world.raycastClosest(from, to, { skipBackfaces: true }, res);
    p.grounded = res.hasHit && res.body !== body;

    if (p.grounded) {
      p.coyoteTimer = 0.14;
      p.airJumpsLeft = 1;
    } else if (p.coyoteTimer > 0) {
      p.coyoteTimer -= dt;
    }

    const maxSpeed = p.input.sprint ? 17.5 : 12.2;
    const mx = p.input.moveX;
    const mz = p.input.moveZ;
    const len = Math.hypot(mx, mz);

    if (len > 0.05) {
      const nx = mx / Math.max(1, len);
      const nz = mz / Math.max(1, len);
      const accel = p.grounded ? 0.3 : 0.18;
      body.velocity.x += (nx * maxSpeed - body.velocity.x) * accel;
      body.velocity.z += (nz * maxSpeed - body.velocity.z) * accel;
    } else if (p.grounded) {
      body.velocity.x *= 0.78;
      body.velocity.z *= 0.78;
    }

    const jumpJustPressed = p.input.jump && !p.wasJumpPressed;
    p.wasJumpPressed = p.input.jump;

    if ((p.input.jump || p.jumpBuffer > 0) && p.coyoteTimer > 0) {
      body.velocity.y = 19.5;
      p.coyoteTimer = 0;
      p.jumpBuffer = 0;
      p.grounded = false;
    } else if (jumpJustPressed && !p.grounded && p.airJumpsLeft > 0) {
      body.velocity.y = 18.0;
      p.airJumpsLeft--;
    }

    if (p.input.shoot && p.shootCooldown <= 0 && p.reloadTimer <= 0) {
      this.fireWeapon(p);
    }

    // Jump Pads
    for (const jp of this.mapConfig.jumpPads) {
      if (Math.hypot(body.position.x - jp.x, body.position.z - jp.z) < jp.radius && Math.abs(body.position.y - jp.y) < 1.5) {
        body.velocity.y = jp.boostY;
      }
    }

    // Ground Loot Pickups
    for (const l of this.loot) {
      if (!l.active) continue;
      if (Math.hypot(body.position.x - l.x, body.position.y - l.y, body.position.z - l.z) < 1.8) {
        l.active = false;
        l.respawnTimer = 6.0;
        if (l.kind === 'medkit') {
          p.medkits++;
          p.hp = Math.min(p.maxHp, p.hp + 35);
        } else if (l.kind === 'armor') {
          p.armor = Math.min(100, p.armor + 50);
        } else if (l.kind === 'grenade' && l.grenade) {
          p.grenades[l.grenade]++;
        } else if (l.kind === 'spore') {
          p.hallucinationTimer = 10.0;
        } else if (l.kind === 'ammo') {
          for (const slot of p.slots) {
            if (slot) slot.reserve += WEAPONS[slot.weapon].magSize * 2;
          }
        } else if (l.kind === 'weapon' && l.weapon) {
          const newSlot = makeGunSlot(l.weapon);
          if (!p.slots[1] && p.slots[0].weapon !== l.weapon) {
            p.slots[1] = newSlot;
            p.activeSlot = 1;
          } else {
            p.slots[p.activeSlot] = newSlot;
          }
          p.reloadTimer = 0;
        }
      }
    }
  }

  private getActiveSlot(p: ServerPlayer): GunSlotState {
    return p.slots[p.activeSlot] || p.slots[0];
  }

  private startReload(p: ServerPlayer): void {
    const slot = this.getActiveSlot(p);
    const def = WEAPONS[slot.weapon];
    if (slot.mag >= def.magSize || slot.reserve <= 0) return;
    p.reloadTimer = def.reloadTime;
  }

  private finishReload(p: ServerPlayer): void {
    const slot = this.getActiveSlot(p);
    const def = WEAPONS[slot.weapon];
    const needed = def.magSize - slot.mag;
    const take = Math.min(needed, slot.reserve);
    slot.mag += take;
    slot.reserve -= take;
  }

  private fireWeapon(p: ServerPlayer): void {
    const slot = this.getActiveSlot(p);
    const weaponId = slot.weapon;
    if (!p.isBot) {
      if (slot.mag <= 0) {
        this.startReload(p);
        return;
      }
      slot.mag--;
      if (slot.mag === 0 && slot.reserve > 0) {
        this.startReload(p);
      }
    }

    const def = WEAPONS[weaponId];
    p.shootCooldown = def.cooldown;
    const body = p.body!;

    const yaw = p.input.aimYaw;
    const pitch = Math.max(-0.9, Math.min(0.9, p.input.aimPitch));
    const dirX = -Math.sin(yaw) * Math.cos(pitch);
    const dirY = Math.sin(pitch);
    const dirZ = -Math.cos(yaw) * Math.cos(pitch);

    // Instant pinpoint hitscan for Snipers (0ms bullet travel lag!)
    if (def.isSniper) {
      const startX = body.position.x + dirX * 0.9;
      const startY = body.position.y + 0.5 + dirY * 0.5;
      const startZ = body.position.z + dirZ * 0.9;
      let bestT = 220;
      let hitTarget: ServerPlayer | null = null;

      for (const target of this.players.values()) {
        if (target.id === p.id || !target.body || target.respawnTimer > 0) continue;
        const tx = target.body.position.x - startX;
        const ty = target.body.position.y + 0.3 - startY;
        const tz = target.body.position.z - startZ;
        const proj = tx * dirX + ty * dirY + tz * dirZ;
        if (proj <= 0 || proj >= bestT) continue;
        const perpSq = tx * tx + ty * ty + tz * tz - proj * proj;
        if (perpSq < 1.15 * 1.15) {
          bestT = proj;
          hitTarget = target;
        }
      }

      if (hitTarget) {
        const hx = startX + dirX * bestT;
        const hy = startY + dirY * bestT;
        const hz = startZ + dirZ * bestT;
        this.damagePlayer(hitTarget, def.damage, p.id, p.name, def.name);
        this.recentHits.push({
          attackerId: p.id,
          x: hx,
          y: hy,
          z: hz,
          kill: hitTarget.hp <= 0,
        });
      }
    }

    for (let i = 0; i < def.pellets; i++) {
      const sx = dirX + (Math.random() - 0.5) * def.spread;
      const sy = dirY + (Math.random() - 0.5) * def.spread;
      const sz = dirZ + (Math.random() - 0.5) * def.spread;
      const slen = Math.hypot(sx, sy, sz) || 1;

      this.projectiles.push({
        id: `pr-${this.seqCounter++}`,
        ownerId: p.id,
        ownerName: p.name,
        weapon: weaponId,
        x: body.position.x + (sx / slen) * 0.9,
        y: body.position.y + 0.45 + (sy / slen) * 0.5,
        z: body.position.z + (sz / slen) * 0.9,
        vx: (sx / slen) * def.speed,
        vy: (sy / slen) * def.speed + (weaponId === 'boom-launcher' ? 4 : 0),
        vz: (sz / slen) * def.speed,
        life: 2.2,
      });
    }
  }

  private throwGrenade(p: ServerPlayer, kind: GrenadeId): void {
    p.grenades[kind]--;
    p.grenadeCooldown = 0.7;
    const body = p.body!;
    const yaw = p.input.aimYaw;
    const dirX = -Math.sin(yaw);
    const dirZ = -Math.cos(yaw);

    this.grenades.push({
      id: `gr-${this.seqCounter++}`,
      ownerId: p.id,
      ownerName: p.name,
      kind,
      x: body.position.x + dirX * 0.9,
      y: body.position.y + 0.8,
      z: body.position.z + dirZ * 0.9,
      vx: dirX * 22,
      vy: 9.5,
      vz: dirZ * 22,
      fuse: kind === 'flash' ? 1.1 : kind === 'sticky' ? 2.5 : 1.6,
      stuck: false,
    });
  }

  private stepGrenades(dt: number): void {
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.fuse -= dt;

      if (!g.stuck) {
        g.vy -= 26 * dt;
        g.x += g.vx * dt;
        g.y += g.vy * dt;
        g.z += g.vz * dt;
        if (g.y <= 0.25) {
          g.y = 0.25;
          if (g.kind === 'sticky') {
            g.stuck = true;
            g.vx = 0;
            g.vy = 0;
            g.vz = 0;
          } else {
            g.vy = Math.abs(g.vy) * 0.45;
            g.vx *= 0.65;
            g.vz *= 0.65;
          }
        }
      }

      if (g.fuse <= 0) {
        if (g.kind === 'flash') {
          for (const target of this.players.values()) {
            if (!target.body || target.respawnTimer > 0) continue;
            if (Math.hypot(target.body.position.x - g.x, target.body.position.z - g.z) < 12) {
              target.flashedTimer = 3.5;
            }
          }
        } else {
          const dmg = g.kind === 'sticky' ? 95 : 75;
          this.applyExplosion(g.x, g.y, g.z, 7.0, dmg, 20, g.ownerId, g.ownerName, g.kind.toUpperCase());
        }
        this.grenades.splice(i, 1);
      }
    }
  }

  private stepProjectiles(dt: number): void {
    const half = this.mapConfig.halfSize;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      const def = WEAPONS[pr.weapon];
      pr.life -= dt;
      pr.vy -= def.gravity * dt;
      pr.x += pr.vx * dt;
      pr.y += pr.vy * dt;
      pr.z += pr.vz * dt;

      let hit = false;
      if (pr.y < 0 || Math.abs(pr.x) > half || Math.abs(pr.z) > half) hit = true;

      if (!hit) {
        for (const target of this.players.values()) {
          if (target.id === pr.ownerId || !target.body || target.respawnTimer > 0) continue;
          const d = Math.hypot(
            pr.x - target.body.position.x,
            pr.y - (target.body.position.y + 0.2),
            pr.z - target.body.position.z
          );
          if (d < 1.05) {
            hit = true;
            if (def.triggersHallucination) {
              target.hallucinationTimer = 10.0;
            }
            if (def.splashRadius <= 0 && !def.isSniper) {
              const len = Math.hypot(pr.vx, pr.vz) || 1;
              target.body.velocity.x += (pr.vx / len) * def.knockback;
              target.body.velocity.z += (pr.vz / len) * def.knockback;
              target.body.velocity.y += 3;
              this.damagePlayer(target, def.damage, pr.ownerId, pr.ownerName, def.name);
              this.recentHits.push({
                attackerId: pr.ownerId,
                x: pr.x,
                y: pr.y,
                z: pr.z,
                kill: target.hp <= 0,
              });
            }
            break;
          }
        }
      }

      if (hit && def.splashRadius > 0) {
        this.applyExplosion(pr.x, pr.y, pr.z, def.splashRadius, def.damage, def.knockback, pr.ownerId, pr.ownerName, def.name);
      }
      if (hit || pr.life <= 0) this.projectiles.splice(i, 1);
    }
  }

  private applyExplosion(
    ex: number,
    ey: number,
    ez: number,
    radius: number,
    maxDmg: number,
    knockback: number,
    ownerId: string,
    ownerName: string,
    weaponName: string
  ): void {
    for (const target of this.players.values()) {
      if (!target.body || target.respawnTimer > 0) continue;
      const dx = target.body.position.x - ex;
      const dy = target.body.position.y - ey;
      const dz = target.body.position.z - ez;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < radius) {
        const falloff = 1 - dist / radius;
        const len = Math.hypot(dx, dz) || 1;
        target.body.velocity.x += (dx / len) * knockback * falloff;
        target.body.velocity.z += (dz / len) * knockback * falloff;
        target.body.velocity.y += 9 * falloff;
        this.damagePlayer(target, Math.round(maxDmg * falloff), ownerId, ownerName, weaponName);
      }
    }
  }

  private damagePlayer(
    victim: ServerPlayer,
    amount: number,
    attackerId: string,
    attackerName: string,
    weaponName: string
  ): void {
    if (victim.shieldTimer > 0 || victim.respawnTimer > 0) return;
    let dmg = amount;
    if (victim.armor > 0) {
      const absorbed = Math.min(victim.armor, Math.round(dmg * 0.6));
      victim.armor -= absorbed;
      dmg -= absorbed;
    }
    victim.hp -= dmg;
    if (victim.hp <= 0) {
      victim.hp = 0;
      victim.deaths += 1;
      victim.respawnTimer = 2.5;
      if (victim.body) {
        this.world.removeBody(victim.body);
        victim.body = null;
      }
      const attacker = this.players.get(attackerId);
      if (attacker && attacker.id !== victim.id) {
        attacker.kills += 1;
        if (attacker.kills >= SCORE_LIMIT) this.endMatch();
      }
      this.killFeed.unshift({
        id: `${Date.now()}-${Math.random()}`,
        killer: attackerName,
        victim: victim.name,
        weapon: weaponName,
      });
      this.killFeed = this.killFeed.slice(0, 4);
    }
  }

  private updateBotAI(bot: ServerPlayer, dt: number): void {
    const body = bot.body!;
    bot.botThinkTimer -= dt;
    let nearest: ServerPlayer | null = null;
    let bestDist = Infinity;
    for (const other of this.players.values()) {
      if (other.id === bot.id || !other.body || other.respawnTimer > 0) continue;
      const d = Math.hypot(other.body.position.x - body.position.x, other.body.position.z - body.position.z);
      if (d < bestDist) {
        bestDist = d;
        nearest = other;
      }
    }

    if (bot.botThinkTimer <= 0) {
      bot.botThinkTimer = 0.7 + Math.random() * 0.6;
      if (nearest && bestDist > 22) {
        bot.botGoal = { x: nearest.body!.position.x, z: nearest.body!.position.z };
      } else {
        bot.botGoal = {
          x: (Math.random() - 0.5) * 140,
          z: (Math.random() - 0.5) * 140,
        };
      }
    }

    const dx = bot.botGoal.x - body.position.x;
    const dz = bot.botGoal.z - body.position.z;
    const len = Math.hypot(dx, dz) || 1;
    bot.input.moveX = len > 1.2 ? dx / len : 0;
    bot.input.moveZ = len > 1.2 ? dz / len : 0;
    bot.input.jump = bot.grounded && Math.random() < 0.02;

    if (nearest && nearest.body && bestDist < 32) {
      const tx = nearest.body.position.x - body.position.x;
      const ty = nearest.body.position.y - body.position.y;
      const tz = nearest.body.position.z - body.position.z;
      const jitter = Math.sin(performance.now() * 0.004 + bot.id.length) * 0.16;
      bot.input.aimYaw = Math.atan2(-tx, -tz) + jitter;
      bot.input.aimPitch = Math.atan2(ty, Math.hypot(tx, tz));
      bot.input.shoot = bot.shootCooldown <= -0.4;
    } else {
      bot.input.shoot = false;
    }
  }

  private endMatch(): void {
    this.phase = 'match-end';
    this.timer = 6.0;
    const sorted = Array.from(this.players.values()).sort((a, b) => b.kills - a.kills);
    this.winnerName = sorted[0]?.name || 'Champion';
    this.broadcastSnapshot();
  }

  public emitLobbyInfo(): void {
    const info: LobbyInfo = {
      roomCode: this.roomCode,
      mapId: this.mapId,
      hostId: this.hostId,
      fillBots: this.fillBots,
      players: Array.from(this.players.values()).map((p) => ({
        id: p.id,
        name: p.name,
        isBot: p.isBot,
        avatar: p.avatar,
      })),
    };
    this.io.to(this.roomCode).emit('lobby:info', info);
  }

  private broadcastSnapshot(): void {
    const players: PlayerState[] = Array.from(this.players.values()).map((p) => ({
      id: p.id,
      name: p.name,
      isBot: p.isBot,
      avatar: p.avatar,
      x: p.body ? Number(p.body.position.x.toFixed(2)) : 0,
      y: p.body ? Number(p.body.position.y.toFixed(2)) : -20,
      z: p.body ? Number(p.body.position.z.toFixed(2)) : 0,
      vx: p.body ? Number(p.body.velocity.x.toFixed(2)) : 0,
      vy: p.body ? Number(p.body.velocity.y.toFixed(2)) : 0,
      vz: p.body ? Number(p.body.velocity.z.toFixed(2)) : 0,
      yaw: Number(p.input.aimYaw.toFixed(2)),
      pitch: Number(p.input.aimPitch.toFixed(2)),
      hp: p.hp,
      maxHp: p.maxHp,
      armor: p.armor,
      kills: p.kills,
      deaths: p.deaths,
      slots: p.slots,
      activeSlot: p.activeSlot,
      reloading: p.reloadTimer > 0,
      medkits: p.medkits,
      grenades: p.grenades,
      hallucinating: p.hallucinationTimer > 0,
      flashed: p.flashedTimer > 0,
      shielded: p.shieldTimer > 0,
      dead: p.respawnTimer > 0,
    }));

    const grenades: GrenadeEntityState[] = this.grenades.map((g) => ({
      id: g.id,
      kind: g.kind,
      x: Number(g.x.toFixed(2)),
      y: Number(g.y.toFixed(2)),
      z: Number(g.z.toFixed(2)),
    }));

    const snapshot: ArenaSnapshot = {
      roomCode: this.roomCode,
      mapId: this.mapId,
      phase: this.phase,
      timer: Math.max(0, Number(this.timer.toFixed(1))),
      hostId: this.hostId,
      winnerName: this.winnerName,
      players,
      projectiles: this.projectiles.map((pr) => ({
        id: pr.id,
        ownerId: pr.ownerId,
        weapon: pr.weapon,
        x: Number(pr.x.toFixed(2)),
        y: Number(pr.y.toFixed(2)),
        z: Number(pr.z.toFixed(2)),
      })),
      grenades,
      loot: this.loot.map((l) => ({
        id: l.id,
        kind: l.kind,
        weapon: l.weapon,
        grenade: l.grenade,
        x: l.x,
        y: l.y,
        z: l.z,
        active: l.active,
      })),
      killFeed: this.killFeed,
      recentHits: this.recentHits,
    };

    this.io.to(this.roomCode).emit('game:snapshot', snapshot);
    this.recentHits = [];
  }
}
