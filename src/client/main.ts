import './style.css';
import * as THREE from 'three';
import { Capacitor } from '@capacitor/core';
import { io } from 'socket.io-client';
import {
  ArenaSnapshot,
  AVATAR_COLORS,
  AvatarConfig,
  CameraMode,
  GrenadeId,
  HAT_OPTIONS,
  HatId,
  LobbyInfo,
  MAP_OPTIONS,
  MapId,
  WeaponId,
  WEAPONS,
} from '../shared/types';
import { SceneManager } from './SceneManager';
import { soundMgr } from './SoundManager';

const CAMERA_ORDER: CameraMode[] = ['tpp-shoulder', 'tpp-far', 'tpp-top', 'fpp'];

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const sceneMgr = new SceneManager(canvas);
const SERVER_URL = Capacitor.isNativePlatform() ? 'https://blast-arena-3d.onrender.com' : undefined;
const socket = SERVER_URL ? io(SERVER_URL) : io();

let myId = '';
let aimYaw = 0;
let aimPitch = 0;
let isShooting = false;
let isScoping = false;
let customScopeZoom = 3.0;
let pendingSlot: 0 | 1 | undefined;
let pendingReload = false;
let pendingGrenade: GrenadeId | undefined;
let pendingMedkit = false;
let myCurrentWeapon: WeaponId = 'pulse-rifle';
let isHallucinating = false;
let lastMouseX: number | null = null;
let lastMouseY: number | null = null;
const keys = new Set<string>();

const raycaster = new THREE.Raycaster();
const mouseNdc = new THREE.Vector2(0, 0);
const aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.0);
const aimPoint = new THREE.Vector3(0, 1, -8);

const myAvatar: AvatarConfig = {
  color: AVATAR_COLORS[0],
  hat: 'visor',
  weapon: 'pulse-rifle',
};

// DOM Elements
const menuOverlay = document.getElementById('menu-overlay')!;
const lobbyOverlay = document.getElementById('lobby-overlay')!;
const settingsOverlay = document.getElementById('settings-overlay')!;
const hud = document.getElementById('hud')!;
const matchEndOverlay = document.getElementById('match-end-overlay')!;
const hallucinationFx = document.getElementById('hallucination-fx')!;
const flashbangFx = document.getElementById('flashbang-fx')!;
const sniperScope = document.getElementById('sniper-scope')!;
const scopeZoomLabel = document.getElementById('scope-zoom-label')!;
const fppCrosshair = document.getElementById('fpp-crosshair')!;
const hitMarker = document.getElementById('hit-marker')!;
let hitMarkerTimer: number | undefined;

const playerNameInput = document.getElementById('player-name') as HTMLInputElement;
const colorSwatches = document.getElementById('color-swatches')!;
const hatSelect = document.getElementById('hat-select') as HTMLSelectElement;
const weaponSelect = document.getElementById('weapon-select') as HTMLSelectElement;
const mapSelect = document.getElementById('map-select') as HTMLSelectElement;

const roomCodeInput = document.getElementById('room-code-input') as HTMLInputElement;
const btnQuickPlay = document.getElementById('btn-quick-play')!;
const btnCreateRoom = document.getElementById('btn-create-room')!;
const btnJoinRoom = document.getElementById('btn-join-room')!;
const btnGoogleLogin = document.getElementById('btn-google-login')!;
const btnOpenSettings = document.getElementById('btn-open-settings')!;
const btnCloseSettings = document.getElementById('btn-close-settings')!;

const settingGraphics = document.getElementById('setting-graphics') as HTMLSelectElement;
const settingCamera = document.getElementById('setting-camera') as HTMLSelectElement;
const settingVolume = document.getElementById('setting-volume') as HTMLInputElement;
const settingTouch = document.getElementById('setting-touch') as HTMLInputElement;

const lobbyRoomCode = document.getElementById('lobby-room-code')!;
const lobbyPlayerCount = document.getElementById('lobby-player-count')!;
const lobbyPlayers = document.getElementById('lobby-players')!;
const toggleBots = document.getElementById('toggle-bots') as HTMLInputElement;
const btnStartGame = document.getElementById('btn-start-game')!;
const lobbyWaitingMsg = document.getElementById('lobby-waiting-msg')!;
const btnCopyCode = document.getElementById('btn-copy-code')!;

const hudTimer = document.getElementById('hud-timer')!;
const hudKills = document.getElementById('hud-kills')!;
const hudLeader = document.getElementById('hud-leader')!;
const killFeedEl = document.getElementById('kill-feed')!;
const respawnBanner = document.getElementById('respawn-banner')!;
const hpBarFill = document.getElementById('hp-bar-fill')!;
const hpText = document.getElementById('hp-text')!;
const armorBarFill = document.getElementById('armor-bar-fill')!;
const armorText = document.getElementById('armor-text')!;
const reloadBanner = document.getElementById('reload-banner')!;
const slot0Btn = document.getElementById('slot-0-btn')!;
const slot1Btn = document.getElementById('slot-1-btn')!;
const cntMed = document.getElementById('cnt-med')!;
const cntFrag = document.getElementById('cnt-frag')!;
const cntFlash = document.getElementById('cnt-flash')!;
const cntSticky = document.getElementById('cnt-sticky')!;
const btnToggleCam = document.getElementById('btn-toggle-cam')!;
const btnHudInv = document.getElementById('btn-hud-inv')!;
const btnHudSettings = document.getElementById('btn-hud-settings')!;
const inventoryModal = document.getElementById('inventory-modal')!;
const invDetails = document.getElementById('inv-details')!;
const touchControls = document.getElementById('touch-controls')!;
const matchWinner = document.getElementById('match-winner')!;

// Populate UI selectors
AVATAR_COLORS.forEach((col, idx) => {
  const btn = document.createElement('button');
  btn.className = `swatch${idx === 0 ? ' active' : ''}`;
  btn.style.background = col;
  btn.addEventListener('click', () => {
    document.querySelectorAll('.swatch').forEach((s) => s.classList.remove('active'));
    btn.classList.add('active');
    myAvatar.color = col;
  });
  colorSwatches.appendChild(btn);
});

HAT_OPTIONS.forEach((h) => {
  const opt = document.createElement('option');
  opt.value = h.id;
  opt.textContent = h.label;
  if (h.id === myAvatar.hat) opt.selected = true;
  hatSelect.appendChild(opt);
});
hatSelect.addEventListener('change', () => (myAvatar.hat = hatSelect.value as HatId));

(Object.keys(WEAPONS) as WeaponId[]).forEach((wId) => {
  const opt = document.createElement('option');
  opt.value = wId;
  opt.textContent = WEAPONS[wId].name;
  weaponSelect.appendChild(opt);
});
weaponSelect.addEventListener('change', () => (myAvatar.weapon = weaponSelect.value as WeaponId));

MAP_OPTIONS.forEach((m) => {
  const opt = document.createElement('option');
  opt.value = m.id;
  opt.textContent = `${m.name} — ${m.desc}`;
  mapSelect.appendChild(opt);
});
mapSelect.addEventListener('change', () => socket.emit('room:map', mapSelect.value as MapId));

// Settings & Google Account
btnGoogleLogin.addEventListener('click', () => {
  const gName = prompt('Enter Google Account Display Name (connects OAuth when Client ID is set):', playerNameInput.value);
  if (gName && gName.trim()) {
    playerNameInput.value = gName.trim().slice(0, 14);
    btnGoogleLogin.textContent = `G ${playerNameInput.value}`;
  }
});

btnOpenSettings.addEventListener('click', () => settingsOverlay.classList.remove('hidden'));
btnHudSettings.addEventListener('click', () => settingsOverlay.classList.remove('hidden'));
btnCloseSettings.addEventListener('click', () => {
  sceneMgr.setGraphicsQuality(settingGraphics.value as 'low' | 'medium' | 'high');
  setCameraMode(settingCamera.value as CameraMode);
  soundMgr.volume = Number(settingVolume.value) / 100;
  touchControls.classList.toggle('hidden', !settingTouch.checked);
  settingsOverlay.classList.add('hidden');
});

function setCameraMode(mode: CameraMode): void {
  sceneMgr.cameraMode = mode;
  settingCamera.value = mode;
  btnToggleCam.textContent = `${mode.toUpperCase()} (V)`;
  fppCrosshair.classList.toggle('hidden', mode === 'tpp-top');
}
setCameraMode('tpp-shoulder');

btnToggleCam.addEventListener('click', () => {
  const idx = CAMERA_ORDER.indexOf(sceneMgr.cameraMode);
  setCameraMode(CAMERA_ORDER[(idx + 1) % CAMERA_ORDER.length]);
});

btnHudInv.addEventListener('click', () => inventoryModal.classList.toggle('hidden'));

// Menu / Lobby Actions
btnQuickPlay.addEventListener('click', () => socket.emit('room:join', { name: playerNameInput.value, avatar: myAvatar }));
btnCreateRoom.addEventListener('click', () => socket.emit('room:create', { name: playerNameInput.value, avatar: myAvatar }));
btnJoinRoom.addEventListener('click', () => {
  const code = roomCodeInput.value.trim().toUpperCase();
  if (code) socket.emit('room:join', { roomCode: code, name: playerNameInput.value, avatar: myAvatar });
});
btnCopyCode.addEventListener('click', () => {
  navigator.clipboard.writeText(lobbyRoomCode.textContent || '');
  btnCopyCode.textContent = 'Copied!';
  setTimeout(() => (btnCopyCode.textContent = 'Copy'), 1200);
});
toggleBots.addEventListener('change', () => socket.emit('room:fillBots', toggleBots.checked));
btnStartGame.addEventListener('click', () => socket.emit('game:start'));

// Loadout / Item buttons
slot0Btn.addEventListener('click', () => (pendingSlot = 0));
slot1Btn.addEventListener('click', () => (pendingSlot = 1));
document.getElementById('btn-reload')!.addEventListener('click', () => (pendingReload = true));
document.getElementById('btn-medkit')!.addEventListener('click', () => (pendingMedkit = true));
document.getElementById('btn-frag')!.addEventListener('click', () => (pendingGrenade = 'frag'));
document.getElementById('btn-flash')!.addEventListener('click', () => (pendingGrenade = 'flash'));
document.getElementById('btn-sticky')!.addEventListener('click', () => (pendingGrenade = 'sticky'));

// Touch Controls
document.querySelectorAll('.dpad button[data-key]').forEach((btn) => {
  const k = (btn as HTMLElement).dataset.key!;
  btn.addEventListener('touchstart', (e) => { e.preventDefault(); keys.add(k); });
  btn.addEventListener('touchend', () => keys.delete(k));
});
document.getElementById('touch-jump')!.addEventListener('touchstart', (e) => { e.preventDefault(); keys.add('Space'); });
document.getElementById('touch-jump')!.addEventListener('touchend', () => keys.delete('Space'));
document.getElementById('touch-shoot')!.addEventListener('touchstart', (e) => { e.preventDefault(); isShooting = true; });
document.getElementById('touch-shoot')!.addEventListener('touchend', () => (isShooting = false));

// Smooth Mouse & Keyboard Input (Works with or without Pointer Lock!)
window.addEventListener('mousemove', (e) => {
  mouseNdc.x = (e.clientX / window.innerWidth) * 2 - 1;
  mouseNdc.y = -(e.clientY / window.innerHeight) * 2 + 1;

  if (!hud.classList.contains('hidden') && sceneMgr.cameraMode !== 'tpp-top') {
    const zoomScale = isScoping && WEAPONS[myCurrentWeapon]?.isSniper ? 1 / customScopeZoom : 1;
    if (document.pointerLockElement === canvas) {
      aimYaw -= e.movementX * 0.0026 * zoomScale;
      aimPitch = Math.max(-0.65, Math.min(0.65, aimPitch - e.movementY * 0.0022 * zoomScale));
    } else if (lastMouseX !== null && lastMouseY !== null) {
      const dx = e.clientX - lastMouseX;
      const dy = e.clientY - lastMouseY;
      aimYaw -= dx * 0.0045 * zoomScale;
      aimPitch = Math.max(-0.55, Math.min(0.55, aimPitch - dy * 0.003 * zoomScale));
    }
  }
  lastMouseX = e.clientX;
  lastMouseY = e.clientY;
});

canvas.addEventListener('mousedown', (e) => {
  if (hud.classList.contains('hidden')) return;
  if (e.button === 0) {
    isShooting = true;

    // Zero-latency instant shot using pinpoint crosshair raycast!
    if (sceneMgr.cameraMode !== 'tpp-top') {
      const aim = sceneMgr.getCrosshairAim(myId, aimYaw, aimPitch);
      socket.emit('player:shoot', { aimYaw: aim.yaw, aimPitch: aim.pitch });
      sceneMgr.spawnLocalTracer(myId, aim.point, WEAPONS[myCurrentWeapon].color);
    } else {
      socket.emit('player:shoot', { aimYaw, aimPitch: 0 });
      sceneMgr.spawnLocalTracer(myId, aimPoint, WEAPONS[myCurrentWeapon].color);
    }

    if (sceneMgr.cameraMode !== 'tpp-top') {
      try {
        const res = canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
        if (res && typeof res.catch === 'function') res.catch(() => {});
      } catch {
        // fallback already active
      }
    }
  }
  if (e.button === 2) isScoping = true;
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) isShooting = false;
  if (e.button === 2) isScoping = false;
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('wheel', (e) => {
  if (isScoping && WEAPONS[myCurrentWeapon]?.isSniper) {
    customScopeZoom = Math.max(1.8, Math.min(8.0, customScopeZoom + (e.deltaY < 0 ? 0.45 : -0.45)));
  }
});

window.addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.code === 'Space' && !hud.classList.contains('hidden')) soundMgr.playJump();
  if (e.code === 'Digit1') pendingSlot = 0;
  if (e.code === 'Digit2') pendingSlot = 1;
  if (e.code === 'KeyR') pendingReload = true;
  if (e.code === 'KeyV' && !hud.classList.contains('hidden')) {
    const idx = CAMERA_ORDER.indexOf(sceneMgr.cameraMode);
    setCameraMode(CAMERA_ORDER[(idx + 1) % CAMERA_ORDER.length]);
  }
  if (e.code === 'KeyZ') isScoping = true;
  if (e.code === 'KeyH') pendingMedkit = true;
  if (e.code === 'KeyG') pendingGrenade = 'frag';
  if (e.code === 'KeyB') pendingGrenade = 'flash';
  if (e.code === 'KeyT') pendingGrenade = 'sticky';
  if (e.code === 'KeyI') inventoryModal.classList.toggle('hidden');
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
  if (e.code === 'KeyZ') isScoping = false;
});

// Socket events
socket.on('connect', () => (myId = socket.id || ''));

socket.on('lobby:info', (info: LobbyInfo) => {
  menuOverlay.classList.add('hidden');
  matchEndOverlay.classList.add('hidden');
  hud.classList.add('hidden');
  lobbyOverlay.classList.remove('hidden');

  lobbyRoomCode.textContent = info.roomCode;
  lobbyPlayerCount.textContent = `${info.players.length} / 8`;
  toggleBots.checked = info.fillBots;
  mapSelect.value = info.mapId;

  const isHost = info.hostId === myId;
  toggleBots.disabled = !isHost;
  mapSelect.disabled = !isHost;
  btnStartGame.classList.toggle('hidden', !isHost);
  lobbyWaitingMsg.classList.toggle('hidden', isHost);

  lobbyPlayers.innerHTML = info.players
    .map(
      (p) => `
      <div class="player-chip">
        <span class="player-dot" style="background:${escapeHtml(p.avatar.color)}"></span>
        <span>${escapeHtml(p.name)}${p.id === info.hostId ? ' 👑' : ''}</span>
      </div>
    `
    )
    .join('');
});

socket.on('game:snapshot', (snap: ArenaSnapshot) => {
  if (snap.phase === 'lobby') {
    hud.classList.add('hidden');
    matchEndOverlay.classList.add('hidden');
    lobbyOverlay.classList.remove('hidden');
    return;
  }

  menuOverlay.classList.add('hidden');
  lobbyOverlay.classList.add('hidden');

  if (snap.phase === 'match-end') {
    hud.classList.add('hidden');
    matchEndOverlay.classList.remove('hidden');
    matchWinner.textContent = snap.winnerName || 'Champion';
    sceneMgr.syncSnapshot(snap, myId);
    return;
  }

  matchEndOverlay.classList.add('hidden');
  hud.classList.remove('hidden');
  sceneMgr.syncSnapshot(snap, myId);

  const totalSec = Math.ceil(snap.timer);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  hudTimer.textContent = `${mins}:${secs.toString().padStart(2, '0')}`;

  if (snap.recentHits) {
    const myHit = snap.recentHits.find((h) => h.attackerId === myId);
    if (myHit) {
      hitMarker.classList.remove('hidden');
      hitMarker.classList.toggle('kill', myHit.kill);
      if (hitMarkerTimer) window.clearTimeout(hitMarkerTimer);
      hitMarkerTimer = window.setTimeout(() => hitMarker.classList.add('hidden'), 180);
    }
  }
  const sorted = [...snap.players].sort((a, b) => b.kills - a.kills);
  hudLeader.textContent = sorted[0] ? `${sorted[0].name} (${sorted[0].kills})` : '-';

  const me = snap.players.find((p) => p.id === myId);
  if (me) {
    hudKills.textContent = String(me.kills);
    hpBarFill.style.width = `${Math.max(0, (me.hp / me.maxHp) * 100)}%`;
    hpText.textContent = String(Math.max(0, me.hp));
    armorBarFill.style.width = `${Math.max(0, me.armor)}%`;
    armorText.textContent = String(Math.max(0, me.armor));
    respawnBanner.classList.toggle('hidden', !me.dead);
    reloadBanner.classList.toggle('hidden', !me.reloading);

    const s0 = me.slots[0];
    const s1 = me.slots[1];
    myCurrentWeapon = (me.slots[me.activeSlot] || s0).weapon;

    slot0Btn.querySelector('.slot-name')!.textContent = `1: ${WEAPONS[s0.weapon].name}`;
    slot0Btn.querySelector('.slot-ammo')!.textContent = `${s0.mag} / ${s0.reserve}`;

    if (s1) {
      slot1Btn.querySelector('.slot-name')!.textContent = `2: ${WEAPONS[s1.weapon].name}`;
      slot1Btn.querySelector('.slot-ammo')!.textContent = `${s1.mag} / ${s1.reserve}`;
    } else {
      slot1Btn.querySelector('.slot-name')!.textContent = '2: Empty';
      slot1Btn.querySelector('.slot-ammo')!.textContent = '-- / --';
    }
    slot0Btn.classList.toggle('active', me.activeSlot === 0);
    slot1Btn.classList.toggle('active', me.activeSlot === 1);

    cntMed.textContent = String(me.medkits);
    cntFrag.textContent = String(me.grenades.frag);
    cntFlash.textContent = String(me.grenades.flash);
    cntSticky.textContent = String(me.grenades.sticky);

    isHallucinating = me.hallucinating;
    hallucinationFx.classList.toggle('hidden', !me.hallucinating);
    flashbangFx.classList.toggle('hidden', !me.flashed);

    invDetails.innerHTML = `
      <p><b>Slot 1:</b> ${WEAPONS[s0.weapon].name} (${s0.mag} / ${s0.reserve})</p>
      <p><b>Slot 2:</b> ${s1 ? `${WEAPONS[s1.weapon].name} (${s1.mag} / ${s1.reserve})` : 'Empty'}</p>
      <p><b>Armor:</b> ${me.armor} / 100</p>
      <p><b>Medkits:</b> ${me.medkits} (Press H)</p>
      <p><b>Grenades:</b> Frag(${me.grenades.frag}) • Flash(${me.grenades.flash}) • Sticky(${me.grenades.sticky})</p>
    `;
  }

  killFeedEl.innerHTML = snap.killFeed
    .map((k) => `<div class="kill-item">${escapeHtml(k.killer)} [${escapeHtml(k.weapon)}] ${escapeHtml(k.victim)}</div>`)
    .join('');
});

function getMoveVector(): { moveX: number; moveZ: number } {
  let x = 0;
  let z = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) z -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) z += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) x -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) x += 1;

  const len = Math.hypot(x, z);
  if (len > 1) {
    x /= len;
    z /= len;
  }

  // In Shoulder, Far, and FPP, W always moves forward where you are looking!
  if (sceneMgr.cameraMode !== 'tpp-top') {
    const cos = Math.cos(aimYaw);
    const sin = Math.sin(aimYaw);
    return { moveX: x * cos + z * sin, moveZ: -x * sin + z * cos };
  }
  return { moveX: x, moveZ: z };
}

setInterval(() => {
  if (hud.classList.contains('hidden')) return;

  if (keys.has('KeyQ')) aimYaw += 0.06;
  if (keys.has('KeyE')) aimYaw -= 0.06;

  const { moveX, moveZ } = getMoveVector();
  const fireAim =
    sceneMgr.cameraMode !== 'tpp-top'
      ? sceneMgr.getCrosshairAim(myId, aimYaw, aimPitch)
      : { yaw: aimYaw, pitch: 0 };

  socket.emit('player:input', {
    moveX,
    moveZ,
    aimYaw: fireAim.yaw,
    aimPitch: fireAim.pitch,
    jump: keys.has('Space'),
    sprint: keys.has('ShiftLeft') || keys.has('ShiftRight'),
    shoot: isShooting,
    reload: pendingReload,
    activeSlot: pendingSlot,
    throwGrenade: pendingGrenade,
    useMedkit: pendingMedkit,
  });
  pendingSlot = undefined;
  pendingReload = false;
  pendingGrenade = undefined;
  pendingMedkit = false;
}, 1000 / 45);

function animate(): void {
  requestAnimationFrame(animate);
  const isPlaying = !hud.classList.contains('hidden');
  const wDef = WEAPONS[myCurrentWeapon];
  const scopeZoom = isPlaying && isScoping && wDef.isSniper ? customScopeZoom : 1;
  sniperScope.classList.toggle('hidden', scopeZoom <= 1);
  if (scopeZoom > 1) {
    scopeZoomLabel.textContent = `${scopeZoom.toFixed(1)}x ZOOM (Scroll)`;
  }

  if (isPlaying && sceneMgr.cameraMode === 'tpp-top') {
    const myPos = sceneMgr.getMyWorldPos(myId);
    if (myPos) {
      aimPlane.constant = -(myPos.y + 0.5);
      raycaster.setFromCamera(mouseNdc, sceneMgr.camera);
      raycaster.ray.intersectPlane(aimPlane, aimPoint);
      const dx = aimPoint.x - myPos.x;
      const dz = aimPoint.z - myPos.z;
      if (Math.hypot(dx, dz) > 0.2) aimYaw = Math.atan2(-dx, -dz);
    }
  }

  sceneMgr.renderFrame(myId, aimYaw, aimPitch, aimPoint, isPlaying, isHallucinating, scopeZoom);
}
animate();

function escapeHtml(str: string): string {
  return String(str).replace(/[&<>"']/g, (c) => {
    const map: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return map[c] || c;
  });
}
