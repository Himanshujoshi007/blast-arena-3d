import * as THREE from 'three';
import { AvatarConfig, HatId, WeaponId, WEAPONS } from '../shared/types';

export interface AvatarRig {
  root: THREE.Group;
  head: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  gunMesh: THREE.Group;
  shieldMesh: THREE.Mesh;
  hpBarFill: THREE.Mesh;
  currentWeapon: WeaponId;
}

export function buildGunMesh(weapon: WeaponId): THREE.Group {
  const g = new THREE.Group();
  const def = WEAPONS[weapon];
  const bodyMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.35, metalness: 0.5 });
  const accentMat = new THREE.MeshStandardMaterial({
    color: def.color,
    emissive: def.color,
    emissiveIntensity: 0.45,
    roughness: 0.25,
  });

  if (weapon === 'boom-launcher') {
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.95, 12), bodyMat);
    tube.rotation.x = Math.PI / 2;
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.14, 0.2, 12), accentMat);
    tip.rotation.x = Math.PI / 2;
    tip.position.z = -0.45;
    g.add(tube, tip);
  } else if (weapon === 'bolt-sniper' || weapon === 'railgun') {
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 1.25, 10), bodyMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.z = -0.25;
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.36, 10), accentMat);
    scope.rotation.x = Math.PI / 2;
    scope.position.set(0, 0.12, -0.08);
    g.add(barrel, scope);
  } else if (weapon === 'mushroom-gun') {
    const tube = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.2, 0.72), bodyMat);
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2),
      accentMat
    );
    cap.position.set(0, 0.14, -0.25);
    g.add(tube, cap);
  } else if (weapon === 'scatter-blaster') {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.72), bodyMat);
    const barrelL = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.78, 8), accentMat);
    barrelL.rotation.x = Math.PI / 2;
    barrelL.position.set(-0.05, 0.06, -0.1);
    const barrelR = barrelL.clone();
    barrelR.position.x = 0.05;
    g.add(frame, barrelL, barrelR);
  } else {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.2, 0.75), bodyMat);
    const core = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.42), accentMat);
    core.position.set(0, 0.06, -0.12);
    g.add(body, core);
  }
  return g;
}

function buildHat(hat: HatId): THREE.Group {
  const g = new THREE.Group();
  if (hat === 'visor') {
    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 0.18, 0.28),
      new THREE.MeshStandardMaterial({ color: '#00f5d4', emissive: '#00f5d4', emissiveIntensity: 0.6 })
    );
    visor.position.set(0, 0.05, -0.22);
    g.add(visor);
  } else if (hat === 'horns') {
    const mat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.3 });
    const hL = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.38, 8), mat);
    hL.position.set(-0.28, 0.3, 0);
    hL.rotation.z = 0.5;
    const hR = hL.clone();
    hR.position.x = 0.28;
    hR.rotation.z = -0.5;
    g.add(hL, hR);
  } else if (hat === 'crown') {
    const crown = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.2, 0.22, 6),
      new THREE.MeshStandardMaterial({ color: '#ffbe0b', emissive: '#fb5607', emissiveIntensity: 0.3, metalness: 0.6 })
    );
    crown.position.y = 0.35;
    g.add(crown);
  } else if (hat === 'propeller') {
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: '#ff006e' })
    );
    cap.position.y = 0.18;
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(0.55, 0.03, 0.08),
      new THREE.MeshStandardMaterial({ color: '#ffbe0b' })
    );
    blade.position.y = 0.48;
    g.add(cap, blade);
  } else if (hat === 'ninja') {
    const band = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 0.12, 0.56),
      new THREE.MeshStandardMaterial({ color: '#ff006e' })
    );
    band.position.y = 0.1;
    g.add(band);
  }
  return g;
}

export function createAvatarRig(name: string, avatar: AvatarConfig): AvatarRig {
  const root = new THREE.Group();
  const mainMat = new THREE.MeshStandardMaterial({ color: avatar.color, roughness: 0.32 });
  const darkMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.4 });

  // Torso
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.72, 0.42), mainMat);
  torso.position.y = 0.2;
  torso.castShadow = true;
  root.add(torso);

  // Head
  const head = new THREE.Group();
  head.position.y = 0.85;
  const headMesh = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.52, 0.52), mainMat);
  headMesh.castShadow = true;
  head.add(headMesh);

  // Eyes (facing -Z)
  const eyeMat = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 0.4 });
  const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.05), eyeMat);
  eyeL.position.set(-0.12, 0.04, -0.26);
  const eyeR = eyeL.clone();
  eyeR.position.x = 0.12;
  head.add(eyeL, eyeR);

  // Hat
  head.add(buildHat(avatar.hat));
  root.add(head);

  // Legs
  const legGeo = new THREE.BoxGeometry(0.24, 0.52, 0.26);
  const leftLeg = new THREE.Mesh(legGeo, darkMat);
  leftLeg.position.set(-0.18, -0.35, 0);
  leftLeg.castShadow = true;
  const rightLeg = new THREE.Mesh(legGeo, darkMat);
  rightLeg.position.set(0.18, -0.35, 0);
  rightLeg.castShadow = true;
  root.add(leftLeg, rightLeg);

  // Left Arm
  const leftArm = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.55, 0.2), mainMat);
  leftArm.position.set(-0.46, 0.2, 0);
  root.add(leftArm);

  // Right Arm + Gun
  const rightArm = new THREE.Group();
  rightArm.position.set(0.46, 0.35, 0);
  const armMesh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.5, 0.2), mainMat);
  armMesh.position.set(0, -0.15, -0.15);
  armMesh.rotation.x = Math.PI / 2.2;
  rightArm.add(armMesh);

  const gunMesh = buildGunMesh(avatar.weapon);
  gunMesh.position.set(0, -0.1, -0.5);
  rightArm.add(gunMesh);
  root.add(rightArm);

  // Shield bubble
  const shieldMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.95, 16, 16),
    new THREE.MeshStandardMaterial({
      color: '#00f5d4',
      transparent: true,
      opacity: 0.26,
      wireframe: true,
    })
  );
  shieldMesh.position.y = 0.25;
  shieldMesh.visible = false;
  root.add(shieldMesh);

  // Floating Name + HP Bar
  const nameCanvas = document.createElement('canvas');
  nameCanvas.width = 256;
  nameCanvas.height = 64;
  const ctx = nameCanvas.getContext('2d')!;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.65)';
  ctx.beginPath();
  ctx.roundRect(24, 12, 208, 40, 20);
  ctx.fill();
  ctx.font = 'bold 26px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(name, 128, 32);
  const nameSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(nameCanvas), transparent: true })
  );
  nameSprite.position.set(0, 1.75, 0);
  nameSprite.scale.set(2.4, 0.6, 1);
  root.add(nameSprite);

  const hpBg = new THREE.Mesh(
    new THREE.PlaneGeometry(1.1, 0.12),
    new THREE.MeshBasicMaterial({ color: '#1e293b', side: THREE.DoubleSide })
  );
  hpBg.position.set(0, 1.4, 0);
  const hpBarFill = new THREE.Mesh(
    new THREE.PlaneGeometry(1.06, 0.08),
    new THREE.MeshBasicMaterial({ color: '#06d6a0', side: THREE.DoubleSide })
  );
  hpBarFill.position.set(0, 1.4, 0.01);
  root.add(hpBg, hpBarFill);

  return {
    root,
    head,
    rightArm,
    leftLeg,
    rightLeg,
    gunMesh,
    shieldMesh,
    hpBarFill,
    currentWeapon: avatar.weapon,
  };
}
