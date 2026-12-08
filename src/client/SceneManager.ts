import * as THREE from 'three';
import { getMapConfig } from '../shared/arena';
import { ArenaSnapshot, CameraMode, MapId, WeaponId, WEAPONS } from '../shared/types';
import { AvatarRig, buildGunMesh, createAvatarRig } from './AvatarBuilder';
import { soundMgr } from './SoundManager';

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
}

function makeLabelSprite(text: string, color: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
  ctx.beginPath();
  ctx.roundRect(12, 10, 232, 44, 16);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.font = 'bold 24px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(text, 128, 32);
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true })
  );
  sprite.scale.set(2.8, 0.7, 1);
  return sprite;
}

export class SceneManager {
  public scene: THREE.Scene;
  public camera: THREE.PerspectiveCamera;
  public renderer: THREE.WebGLRenderer;
  public cameraMode: CameraMode = 'tpp-shoulder';
  public graphicsQuality: 'low' | 'medium' | 'high' = 'high';

  private fppGunGroup = new THREE.Group();
  private fppWeaponId: WeaponId | null = null;

  private worldGroup = new THREE.Group();
  private builtMapId: MapId | null = null;
  private avatars = new Map<string, { rig: AvatarRig; targetPos: THREE.Vector3; targetYaw: number; speed: number }>();
  private projectiles = new Map<string, THREE.Mesh>();
  private grenades = new Map<string, THREE.Mesh>();
  private lootMeshes = new Map<string, THREE.Object3D>();
  private particles: Particle[] = [];
  private hallucinationIllusions: Array<{ mesh: THREE.Group; angle: number; dist: number; speed: number }> = [];
  private hallucinationMoons: THREE.Mesh[] = [];
  private camPivot = new THREE.Vector3(0, 1.5, 0);
  private clock = new THREE.Clock();

  private aimLine: THREE.Line;
  private aimRing: THREE.Mesh;
  private centerRaycaster = new THREE.Raycaster();
  private localTracers: Array<{ line: THREE.Line; life: number }> = [];

  constructor(canvas: HTMLCanvasElement) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#38bdf8');
    this.scene.fog = new THREE.FogExp2('#38bdf8', 0.0022);

    this.camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.1, 450);
    this.camera.position.set(0, 18, 18);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;

    this.scene.add(new THREE.HemisphereLight('#e0f2fe', '#334155', 0.95));
    const sun = new THREE.DirectionalLight('#fff7ed', 1.7);
    sun.position.set(60, 110, 50);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const d = 140;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    this.scene.add(sun);

    const lineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(0, 1, -10),
    ]);
    this.aimLine = new THREE.Line(
      lineGeo,
      new THREE.LineBasicMaterial({ color: '#00f5d4', transparent: true, opacity: 0.7 })
    );
    this.scene.add(this.aimLine);

    this.aimRing = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 0.65, 24),
      new THREE.MeshBasicMaterial({ color: '#00f5d4', side: THREE.DoubleSide })
    );
    this.aimRing.rotation.x = -Math.PI / 2;
    this.scene.add(this.aimRing);

    this.scene.add(this.worldGroup);
    this.scene.add(this.camera);
    this.camera.add(this.fppGunGroup);
    this.fppGunGroup.visible = false;
    this.buildMap('desert-valley');
    this.buildIllusionPool();

    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });
  }

  public setGraphicsQuality(q: 'low' | 'medium' | 'high'): void {
    this.graphicsQuality = q;
    this.renderer.shadowMap.enabled = q !== 'low';
    this.renderer.setPixelRatio(q === 'low' ? 1 : q === 'medium' ? 1.5 : Math.min(window.devicePixelRatio, 2));
  }

  public buildMap(mapId: MapId): void {
    if (this.builtMapId === mapId) return;
    this.builtMapId = mapId;

    while (this.worldGroup.children.length > 0) {
      this.worldGroup.remove(this.worldGroup.children[0]);
    }
    this.lootMeshes.clear();

    const cfg = getMapConfig(mapId);
    this.scene.background = new THREE.Color(cfg.skyColor);
    this.scene.fog = new THREE.FogExp2(cfg.skyColor, 0.0022);

    // Boxes
    for (const b of cfg.boxes) {
      const mat = new THREE.MeshStandardMaterial({
        color: b.color,
        roughness: b.materialKind === 'container' ? 0.45 : 0.85,
        metalness: b.materialKind === 'container' ? 0.3 : 0.05,
      });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), mat);
      mesh.position.set(b.x, b.y, b.z);
      mesh.receiveShadow = true;
      mesh.castShadow = b.id !== 'floor';
      this.worldGroup.add(mesh);
    }

    // Jump Pads
    for (const jp of cfg.jumpPads) {
      const pad = new THREE.Mesh(
        new THREE.CylinderGeometry(jp.radius, jp.radius * 1.1, 0.25, 24),
        new THREE.MeshStandardMaterial({ color: '#06d6a0', emissive: '#06d6a0', emissiveIntensity: 0.65 })
      );
      pad.position.set(jp.x, jp.y, jp.z);
      this.worldGroup.add(pad);
    }

    // Instanced Trees / Rocks / Pillars for 60fps on 400x400 map
    const trees = cfg.props.filter((p) => p.kind === 'tree');
    if (trees.length > 0) {
      const trunkInst = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.4, 0.55, 4, 8),
        new THREE.MeshStandardMaterial({ color: '#78350f', roughness: 0.9 }),
        trees.length
      );
      const leafInst = new THREE.InstancedMesh(
        new THREE.ConeGeometry(2.4, 5.5, 8),
        new THREE.MeshStandardMaterial({ color: '#15803d', roughness: 0.8 }),
        trees.length
      );
      const dummy = new THREE.Object3D();
      trees.forEach((tr, i) => {
        dummy.position.set(tr.x, 2 * tr.scale, tr.z);
        dummy.scale.setScalar(tr.scale);
        dummy.updateMatrix();
        trunkInst.setMatrixAt(i, dummy.matrix);
        dummy.position.set(tr.x, 5.5 * tr.scale, tr.z);
        dummy.updateMatrix();
        leafInst.setMatrixAt(i, dummy.matrix);
      });
      this.worldGroup.add(trunkInst, leafInst);
    }

    const rocks = cfg.props.filter((p) => p.kind === 'rock' || p.kind === 'pillar');
    if (rocks.length > 0) {
      const rockGeo = rocks[0].kind === 'pillar'
        ? new THREE.BoxGeometry(2.4, 8, 2.4)
        : new THREE.DodecahedronGeometry(2.1, 0);
      const rockMat = new THREE.MeshStandardMaterial({
        color: rocks[0].kind === 'pillar' ? '#334155' : '#78716c',
        emissive: rocks[0].kind === 'pillar' ? '#3a86ff' : '#000000',
        emissiveIntensity: rocks[0].kind === 'pillar' ? 0.25 : 0,
        roughness: 0.85,
      });
      const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rocks.length);
      const dummy = new THREE.Object3D();
      rocks.forEach((rk, i) => {
        dummy.position.set(rk.x, rk.kind === 'pillar' ? 4 : 1.1 * rk.scale, rk.z);
        dummy.scale.setScalar(rk.scale);
        dummy.updateMatrix();
        rockInst.setMatrixAt(i, dummy.matrix);
      });
      this.worldGroup.add(rockInst);
    }

    // Ground Loot Pads
    for (const l of cfg.loot) {
      const g = new THREE.Group();
      let color = '#06d6a0';
      let labelText = 'LOOT';
      if (l.kind === 'weapon' && l.weapon) {
        color = WEAPONS[l.weapon].color;
        labelText = WEAPONS[l.weapon].name.toUpperCase();
        const gun = buildGunMesh(l.weapon);
        gun.scale.setScalar(1.35);
        g.add(gun);
      } else if (l.kind === 'armor') {
        color = '#38bdf8';
        labelText = 'ARMOR +50';
        g.add(new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.8, 0.4), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.4 })));
      } else if (l.kind === 'medkit') {
        color = '#22c55e';
        labelText = 'MEDKIT';
        g.add(new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.5, 0.7), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.4 })));
      } else if (l.kind === 'grenade') {
        color = '#f97316';
        labelText = `${l.grenade?.toUpperCase()} BOMB`;
        g.add(new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 10), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.5 })));
      } else if (l.kind === 'ammo') {
        color = '#fbbf24';
        labelText = 'AMMO BOX';
        g.add(new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.45, 0.55), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.45 })));
      } else if (l.kind === 'spore') {
        color = '#d946ef';
        labelText = 'TRIPPY SPORE';
        g.add(new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.7, 8), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.7 })));
      }

      const pad = new THREE.Mesh(
        new THREE.CylinderGeometry(1.0, 1.1, 0.1, 16),
        new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.45 })
      );
      pad.position.y = -0.5;
      g.add(pad);

      const label = makeLabelSprite(labelText, color);
      label.position.y = 1.0;
      g.add(label);

      g.position.set(l.x, l.y, l.z);
      this.worldGroup.add(g);
      this.lootMeshes.set(l.id, g);
    }
  }

  private buildIllusionPool(): void {
    // 3 Giant Glowing Trippy Moons in the sky
    const moonColors = ['#fde047', '#f472b6', '#38bdf8'];
    for (let m = 0; m < 3; m++) {
      const moon = new THREE.Mesh(
        new THREE.SphereGeometry(4.5 + m * 1.2, 16, 16),
        new THREE.MeshBasicMaterial({ color: moonColors[m] })
      );
      moon.visible = false;
      this.scene.add(moon);
      this.hallucinationMoons.push(moon);
    }

    // 12 Clowns & Dwarfs rushing from different directions and popping into blasts!
    const colors = ['#ff006e', '#ffbe0b', '#d946ef', '#00f5d4', '#fb5607'];
    for (let i = 0; i < 12; i++) {
      const g = new THREE.Group();
      const c = colors[i % colors.length];
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.35, 0.7, 10),
        new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.45 })
      );
      const head = new THREE.Mesh(
        new THREE.SphereGeometry(0.26, 10, 10),
        new THREE.MeshStandardMaterial({ color: '#fde68a' })
      );
      head.position.y = 0.52;
      const nose = new THREE.Mesh(
        new THREE.SphereGeometry(0.08, 8, 8),
        new THREE.MeshBasicMaterial({ color: '#ef4444' })
      );
      nose.position.set(0, 0.52, -0.25);
      const hat = new THREE.Mesh(
        new THREE.ConeGeometry(0.24, 0.48, 8),
        new THREE.MeshStandardMaterial({ color: colors[(i + 2) % colors.length] })
      );
      hat.position.y = 0.9;
      g.add(body, head, nose, hat);
      g.visible = false;
      this.scene.add(g);
      this.hallucinationIllusions.push({
        mesh: g,
        angle: Math.random() * Math.PI * 2,
        dist: 12 + Math.random() * 16,
        speed: 5 + Math.random() * 6,
      });
    }
  }

  public getMyWorldPos(myId: string): THREE.Vector3 | null {
    const entry = this.avatars.get(myId);
    return entry ? entry.rig.root.position : null;
  }

  public getCrosshairAim(
    myId: string,
    fallbackYaw: number,
    fallbackPitch: number
  ): { yaw: number; pitch: number; point: THREE.Vector3 } {
    const myEntry = this.avatars.get(myId);
    if (!myEntry) {
      return { yaw: fallbackYaw, pitch: fallbackPitch, point: new THREE.Vector3() };
    }

    this.centerRaycaster.setFromCamera(new THREE.Vector2(0, 0), this.camera);
    const targets: THREE.Object3D[] = [this.worldGroup];
    for (const [id, entry] of this.avatars.entries()) {
      if (id !== myId && entry.rig.root.visible) {
        targets.push(entry.rig.root);
      }
    }

    const hits = this.centerRaycaster.intersectObjects(targets, true);
    let point: THREE.Vector3;
    if (hits.length > 0 && hits[0].distance > 1.5) {
      point = hits[0].point;
    } else {
      point = this.centerRaycaster.ray.origin
        .clone()
        .addScaledVector(this.centerRaycaster.ray.direction, 200);
    }

    const muzzleY = myEntry.rig.root.position.y + 0.45;
    const dx = point.x - myEntry.rig.root.position.x;
    const dy = point.y - muzzleY;
    const dz = point.z - myEntry.rig.root.position.z;
    const horiz = Math.hypot(dx, dz) || 1;

    return {
      yaw: Math.atan2(-dx, -dz),
      pitch: Math.atan2(dy, horiz),
      point,
    };
  }

  public spawnLocalTracer(myId: string, targetPoint: THREE.Vector3, color: string): void {
    const myEntry = this.avatars.get(myId);
    if (!myEntry) return;
    const start = myEntry.rig.root.position.clone().add(new THREE.Vector3(0, 0.5, 0));
    const geo = new THREE.BufferGeometry().setFromPoints([start, targetPoint]);
    const line = new THREE.Line(
      geo,
      new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 })
    );
    this.scene.add(line);
    this.localTracers.push({ line, life: 0.09 });
  }

  public syncSnapshot(snap: ArenaSnapshot, myId: string): void {
    this.buildMap(snap.mapId);

    for (const l of snap.loot) {
      const m = this.lootMeshes.get(l.id);
      if (m) m.visible = l.active;
    }

    const liveIds = new Set(snap.players.map((p) => p.id));
    for (const [id, entry] of this.avatars.entries()) {
      if (!liveIds.has(id)) {
        this.scene.remove(entry.rig.root);
        this.avatars.delete(id);
      }
    }

    for (const p of snap.players) {
      let entry = this.avatars.get(p.id);
      if (!entry) {
        const rig = createAvatarRig(p.name, p.avatar);
        this.scene.add(rig.root);
        entry = {
          rig,
          targetPos: new THREE.Vector3(p.x, p.y, p.z),
          targetYaw: p.yaw,
          speed: 0,
        };
        this.avatars.set(p.id, entry);
      }

      const hideSelfInFpp = p.id === myId && (this.cameraMode === 'fpp' || this.camera.fov < 45);
      entry.rig.root.visible = !p.dead && !hideSelfInFpp;
      entry.targetPos.set(p.x, p.y, p.z);
      entry.targetYaw = p.yaw;
      entry.speed = Math.hypot(p.vx, p.vz);

      entry.rig.rightArm.rotation.x = p.pitch;
      entry.rig.shieldMesh.visible = p.shielded;
      entry.rig.hpBarFill.scale.x = Math.max(0.01, p.hp / p.maxHp);

      const activeWeapon = (p.slots[p.activeSlot] || p.slots[0]).weapon;
      if (p.id === myId && this.fppWeaponId !== activeWeapon) {
        this.fppWeaponId = activeWeapon;
        while (this.fppGunGroup.children.length > 0) {
          this.fppGunGroup.remove(this.fppGunGroup.children[0]);
        }
        const vm = buildGunMesh(activeWeapon);
        vm.position.set(0.32, -0.28, -0.58);
        this.fppGunGroup.add(vm);
      }
      if (entry.rig.currentWeapon !== activeWeapon) {
        entry.rig.currentWeapon = activeWeapon;
        entry.rig.rightArm.remove(entry.rig.gunMesh);
        entry.rig.gunMesh = buildGunMesh(activeWeapon);
        entry.rig.gunMesh.position.set(0, -0.1, -0.5);
        entry.rig.rightArm.add(entry.rig.gunMesh);
      }
    }

    // Projectiles
    const projIds = new Set(snap.projectiles.map((pr) => pr.id));
    for (const [id, mesh] of this.projectiles.entries()) {
      if (!projIds.has(id)) {
        this.spawnExplosion(mesh.position.clone(), '#00f5d4', 5);
        this.scene.remove(mesh);
        this.projectiles.delete(id);
      }
    }

    for (const pr of snap.projectiles) {
      let mesh = this.projectiles.get(pr.id);
      if (!mesh) {
        const color = WEAPONS[pr.weapon].color;
        mesh = new THREE.Mesh(
          new THREE.SphereGeometry(pr.weapon === 'boom-launcher' ? 0.3 : 0.16, 8, 8),
          new THREE.MeshBasicMaterial({ color })
        );
        this.scene.add(mesh);
        this.projectiles.set(pr.id, mesh);
        if (pr.ownerId === myId) soundMgr.playShoot(pr.weapon);
      }
      mesh.position.set(pr.x, pr.y, pr.z);
    }

    // Grenades
    const grIds = new Set(snap.grenades.map((g) => g.id));
    for (const [id, mesh] of this.grenades.entries()) {
      if (!grIds.has(id)) {
        this.spawnExplosion(mesh.position.clone(), '#fb5607', 20);
        soundMgr.playExplosion();
        this.scene.remove(mesh);
        this.grenades.delete(id);
      }
    }
    for (const g of snap.grenades) {
      let mesh = this.grenades.get(g.id);
      if (!mesh) {
        const color = g.kind === 'flash' ? '#ffffff' : g.kind === 'sticky' ? '#ef4444' : '#f97316';
        mesh = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 10), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.6 }));
        this.scene.add(mesh);
        this.grenades.set(g.id, mesh);
      }
      mesh.position.set(g.x, g.y, g.z);
    }
  }

  private spawnExplosion(pos: THREE.Vector3, color: string, count: number): void {
    const geo = new THREE.BoxGeometry(0.24, 0.24, 0.24);
    const mat = new THREE.MeshBasicMaterial({ color });
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(geo, mat);
      m.position.copy(pos);
      this.scene.add(m);
      this.particles.push({
        mesh: m,
        vel: new THREE.Vector3((Math.random() - 0.5) * 14, Math.random() * 9 + 1, (Math.random() - 0.5) * 14),
        life: 0.45 + Math.random() * 0.25,
      });
    }
  }

  public renderFrame(
    myId: string,
    localAimYaw: number,
    localAimPitch: number,
    aimPoint: THREE.Vector3,
    isPlaying: boolean,
    isHallucinating: boolean,
    scopeZoom: number
  ): void {
    const dt = Math.min(0.05, this.clock.getDelta());
    const smooth = 1 - Math.exp(-26 * dt);
    const t = performance.now() * 0.008;

    for (const [id, entry] of this.avatars.entries()) {
      entry.rig.root.position.lerp(entry.targetPos, smooth);
      entry.rig.root.rotation.y = id === myId && isPlaying ? localAimYaw : entry.targetYaw;

      if (entry.speed > 0.8) {
        entry.rig.leftLeg.rotation.x = Math.sin(t * 2) * 0.65;
        entry.rig.rightLeg.rotation.x = -Math.sin(t * 2) * 0.65;
      } else {
        entry.rig.leftLeg.rotation.x *= 0.8;
        entry.rig.rightLeg.rotation.x *= 0.8;
      }
    }

    // Scope FOV zoom
    const targetFov = scopeZoom > 1 ? 58 / scopeZoom : 58;
    if (Math.abs(this.camera.fov - targetFov) > 0.2) {
      this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-15 * dt));
      this.camera.updateProjectionMatrix();
    }

    const myEntry = this.avatars.get(myId);
    if (isPlaying && myEntry) {
      const p = myEntry.rig.root.position;

      // Update Trippy Moons, Charging Clowns/Dwarfs & Psychedelic Blasts!
      this.hallucinationMoons.forEach((moon, idx) => {
        moon.visible = isHallucinating;
        if (isHallucinating) {
          const a = t * 0.12 + idx * 2.1;
          moon.position.set(p.x + Math.cos(a) * 35, 22 + Math.sin(t * 0.5 + idx) * 4, p.z + Math.sin(a) * 35);
        }
      });

      this.hallucinationIllusions.forEach((ill, idx) => {
        ill.mesh.visible = isHallucinating;
        if (isHallucinating) {
          ill.dist -= ill.speed * dt;
          if (ill.dist < 2.2) {
            this.spawnExplosion(ill.mesh.position.clone(), '#d946ef', 12);
            ill.angle = Math.random() * Math.PI * 2;
            ill.dist = 18 + Math.random() * 14;
          }
          ill.mesh.position.set(
            p.x + Math.cos(ill.angle) * ill.dist,
            0.5 + Math.abs(Math.sin(t * 2 + idx)) * 1.4,
            p.z + Math.sin(ill.angle) * ill.dist
          );
          ill.mesh.lookAt(p.x, ill.mesh.position.y, p.z);
        }
      });

      this.fppGunGroup.visible = this.cameraMode === 'fpp' && scopeZoom <= 1;

      if (this.cameraMode === 'fpp' || scopeZoom > 1) {
        this.aimLine.visible = false;
        this.aimRing.visible = false;
        this.camera.position.set(p.x, p.y + 0.95, p.z);
        const look = new THREE.Vector3(
          p.x - Math.sin(localAimYaw) * Math.cos(localAimPitch) * 20,
          p.y + 0.95 + Math.sin(localAimPitch) * 20,
          p.z - Math.cos(localAimYaw) * Math.cos(localAimPitch) * 20
        );
        this.camera.lookAt(look);
      } else if (this.cameraMode === 'tpp-shoulder' || this.cameraMode === 'tpp-far') {
        this.aimLine.visible = false;
        this.aimRing.visible = false;
        const dist = this.cameraMode === 'tpp-shoulder' ? 5.6 : 11.0;
        const height = this.cameraMode === 'tpp-shoulder' ? 2.4 : 4.6;
        const rightOffset = this.cameraMode === 'tpp-shoulder' ? 1.05 : 0.0;
        const sinY = Math.sin(localAimYaw);
        const cosY = Math.cos(localAimYaw);

        this.camPivot.lerp(new THREE.Vector3(p.x, p.y + 1.0, p.z), 1 - Math.exp(-20 * dt));
        const camX = this.camPivot.x + sinY * dist + cosY * rightOffset;
        const camY = this.camPivot.y + height - Math.sin(localAimPitch) * 2.5;
        const camZ = this.camPivot.z + cosY * dist - sinY * rightOffset;
        this.camera.position.lerp(new THREE.Vector3(camX, camY, camZ), 1 - Math.exp(-20 * dt));

        const lookTarget = new THREE.Vector3(
          this.camPivot.x - sinY * 18,
          this.camPivot.y + 0.5 + Math.sin(localAimPitch) * 18,
          this.camPivot.z - cosY * 18
        );
        this.camera.lookAt(lookTarget);
      } else {
        // tpp-top
        this.aimLine.visible = myEntry.rig.root.visible;
        this.aimRing.visible = myEntry.rig.root.visible;
        const posAttr = this.aimLine.geometry.getAttribute('position') as THREE.BufferAttribute;
        posAttr.setXYZ(0, p.x, p.y + 0.55, p.z);
        posAttr.setXYZ(1, aimPoint.x, p.y + 0.2, aimPoint.z);
        posAttr.needsUpdate = true;
        this.aimRing.position.set(aimPoint.x, 0.06, aimPoint.z);

        this.camPivot.lerp(new THREE.Vector3(p.x, p.y + 1.0, p.z), 1 - Math.exp(-18 * dt));
        const desiredCam = new THREE.Vector3(this.camPivot.x, this.camPivot.y + 18, this.camPivot.z + 17);
        this.camera.position.lerp(desiredCam, 1 - Math.exp(-16 * dt));
        this.camera.lookAt(this.camPivot.x, this.camPivot.y, this.camPivot.z - 2);
      }
    } else {
      this.fppGunGroup.visible = false;
      this.aimLine.visible = false;
      this.aimRing.visible = false;
    }

    for (const l of this.lootMeshes.values()) l.rotation.y += dt * 1.8;

    for (let i = this.localTracers.length - 1; i >= 0; i--) {
      const tr = this.localTracers[i];
      tr.life -= dt;
      if (tr.life <= 0) {
        this.scene.remove(tr.line);
        this.localTracers.splice(i, 1);
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      pt.vel.y -= 20 * dt;
      pt.mesh.position.addScaledVector(pt.vel, dt);
      pt.mesh.scale.setScalar(Math.max(0.01, pt.life * 1.5));
      if (pt.life <= 0) {
        this.scene.remove(pt.mesh);
        this.particles.splice(i, 1);
      }
    }

    this.renderer.render(this.scene, this.camera);
  }
}
