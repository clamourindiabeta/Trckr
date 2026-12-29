import * as THREE from "three";
import {
  makeSignTexture,
  voxelRand,
  type VoxelTexturePack,
} from "./voxel-textures";

export interface SanctuaryRefs {
  selfieHitTargets: THREE.Object3D[];
  update: (sec: number, dt: number, lanternIntensity: number, breeze: number) => void;
  dispose: () => void;
}

export function buildVoxelSanctuary(
  scene: THREE.Scene,
  tex: VoxelTexturePack,
  initLanternIntensity: number,
): SanctuaryRefs {
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(r: T): T => {
    disposables.push(r);
    return r;
  };

  const cubeUnit = track(new THREE.BoxGeometry(1, 1, 1));
  const cobbleMat = track(new THREE.MeshStandardMaterial({ map: tex.cobblestone, roughness: 0.9 }));
  const mossRockMat = track(new THREE.MeshStandardMaterial({ color: 0x5c7356, roughness: 0.92 }));
  const strataMat = track(new THREE.MeshStandardMaterial({ map: tex.slateStrata, roughness: 0.92 }));
  const dirtCapSideMat = track(new THREE.MeshStandardMaterial({ map: tex.grassSide, roughness: 0.9 }));
  const grassTopMat = track(new THREE.MeshStandardMaterial({ map: tex.grassTop, roughness: 0.9 }));
  const grassBlockMats = [
    dirtCapSideMat,
    dirtCapSideMat,
    grassTopMat,
    dirtCapSideMat,
    dirtCapSideMat,
    dirtCapSideMat,
  ];
  const oakMat = track(new THREE.MeshStandardMaterial({ map: tex.oakTimber, roughness: 0.8 }));
  const darkRoofMat = track(new THREE.MeshStandardMaterial({ color: 0x623e2b, roughness: 0.86 }));
  const ironMat = track(new THREE.MeshStandardMaterial({ color: 0x252c2b, roughness: 0.6 }));
  const glassMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe3f6fa,
      transparent: true,
      opacity: 0.36,
      roughness: 0.12,
      metalness: 0.12,
    }),
  );

  const lanternLights: THREE.PointLight[] = [];
  const lanternCores: THREE.MeshStandardMaterial[] = [];
  const capGeo = track(new THREE.BoxGeometry(0.26, 0.07, 0.26));
  const coreGeo = track(new THREE.BoxGeometry(0.2, 0.24, 0.2));
  const addLantern = (
    lx: number,
    ly: number,
    lz: number,
    withPost: boolean,
    range = 10,
    withLight = false,
  ) => {
    if (withPost) {
      const post = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, ly, 0.14)), oakMat);
      post.position.set(lx, ly / 2, lz);
      post.castShadow = true;
      scene.add(post);
    }
    const coreMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xffe6a6,
        emissive: 0xffb347,
        emissiveIntensity: initLanternIntensity > 0 ? 1.85 : 0.45,
      }),
    );
    lanternCores.push(coreMat);
    const bot = new THREE.Mesh(capGeo, ironMat);
    bot.position.set(lx, ly - 0.15, lz);
    const core = new THREE.Mesh(coreGeo, coreMat);
    core.position.set(lx, ly, lz);
    const top = new THREE.Mesh(capGeo, ironMat);
    top.position.set(lx, ly + 0.15, lz);
    scene.add(bot, core, top);
    if (withLight) {
      const pl = new THREE.PointLight(0xffca6b, Math.max(0.65, initLanternIntensity), range + 3);
      pl.position.set(lx, ly, lz);
      scene.add(pl);
      lanternLights.push(pl);
    }
  };

  // =========================================================================
  // 1. DISTANT TOWERING TERRACED CLIFF WALL (Pushed way back to z = -23..-33)
  // =========================================================================
  const stoneEntries: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; tone: number }> = [];
  const capEntries: Array<{ x: number; y: number; z: number; sx: number; sz: number }> = [];

  for (let gx = -28; gx <= 28; gx += 2.2) {
    const centerDist = Math.abs(gx + 3.2);
    const waterfallNotch = centerDist < 5.6;
    for (let layer = 0; layer < 4; layer += 1) {
      const gz = -22.8 - layer * 2.2;
      const peakFactor = Math.max(0.35, 1.35 - centerDist / 26);
      const baseH = (waterfallNotch ? 6.2 : 4.2) * peakFactor + layer * 2.1 + voxelRand(gx * 5.3 + gz * 2.9) * 2.2;
      const tiers = Math.max(2, Math.round(baseH / 1.4));
      for (let t = 0; t < tiers; t += 1) {
        stoneEntries.push({
          x: gx,
          y: 0.7 + t * 1.4,
          z: gz,
          sx: 2.26,
          sy: 1.42,
          sz: 2.26,
          tone: (t + layer + Math.abs(Math.round(gx))) % 3,
        });
      }
      capEntries.push({
        x: gx,
        y: 0.26 + tiers * 1.4,
        z: gz,
        sx: 2.28,
        sz: 2.28,
      });
    }
  }

  const dummy = new THREE.Object3D();
  const stoneInst = track(new THREE.InstancedMesh(cubeUnit, strataMat, stoneEntries.length));
  stoneInst.castShadow = true;
  stoneInst.receiveShadow = true;
  const strataTones = [
    new THREE.Color(0x9aa29d),
    new THREE.Color(0x7e8783),
    new THREE.Color(0xb2b6ae),
  ];
  stoneEntries.forEach((e, i) => {
    dummy.position.set(e.x, e.y, e.z);
    dummy.scale.set(e.sx, e.sy, e.sz);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    stoneInst.setMatrixAt(i, dummy.matrix);
    stoneInst.setColorAt(i, strataTones[e.tone]!);
  });
  stoneInst.instanceMatrix.needsUpdate = true;
  if (stoneInst.instanceColor) stoneInst.instanceColor.needsUpdate = true;
  scene.add(stoneInst);

  const capGeoBox = track(new THREE.BoxGeometry(1, 0.52, 1));
  const capInst = track(new THREE.InstancedMesh(capGeoBox, grassBlockMats, capEntries.length));
  capInst.castShadow = true;
  capInst.receiveShadow = true;
  capEntries.forEach((c, i) => {
    dummy.position.set(c.x, c.y, c.z);
    dummy.scale.set(c.sx, 1, c.sz);
    dummy.updateMatrix();
    capInst.setMatrixAt(i, dummy.matrix);
  });
  capInst.instanceMatrix.needsUpdate = true;
  scene.add(capInst);

  // =========================================================================
  // 2. DISTANT MULTI-TIER CASCADE & WIDE TURQUOISE LAGOON (Back Center-Left)
  // =========================================================================
  const waterfallTex = track(tex.water.clone());
  waterfallTex.needsUpdate = true;
  waterfallTex.repeat.set(2.8, 4.2);
  const waterfallMat = track(
    new THREE.MeshStandardMaterial({
      map: waterfallTex,
      color: 0x8fe5fa,
      emissive: 0x1d708a,
      emissiveIntensity: 0.28,
      roughness: 0.08,
      transparent: true,
      opacity: 0.9,
    }),
  );

  const wfGroup = new THREE.Group();
  wfGroup.position.set(-3.2, 0, -21.4);

  // Upper cliff crest pool + wide 2-tier cascade facing viewer (+Z)
  const upperPool = new THREE.Mesh(track(new THREE.PlaneGeometry(7.2, 4.0)), waterfallMat);
  upperPool.rotation.x = -Math.PI / 2;
  upperPool.position.set(0, 9.2, -1.6);
  wfGroup.add(upperPool);

  const tier1 = new THREE.Mesh(track(new THREE.PlaneGeometry(6.4, 4.8)), waterfallMat);
  tier1.position.set(0, 6.8, 0.15);
  wfGroup.add(tier1);

  const midPool = new THREE.Mesh(track(new THREE.PlaneGeometry(7.4, 2.2)), waterfallMat);
  midPool.rotation.x = -Math.PI / 2;
  midPool.position.set(0, 4.4, 1.15);
  wfGroup.add(midPool);

  const tier2 = new THREE.Mesh(track(new THREE.PlaneGeometry(7.2, 4.7)), waterfallMat);
  tier2.position.set(0, 2.1, 2.1);
  wfGroup.add(tier2);

  // Brighter white foam core ribbons down center
  const foamCoreMat = track(
    new THREE.MeshBasicMaterial({ color: 0xf4fcff, transparent: true, opacity: 0.56 }),
  );
  const foamRibbon = new THREE.Mesh(track(new THREE.PlaneGeometry(2.4, 4.6)), foamCoreMat);
  foamRibbon.position.set(-0.35, 2.1, 2.15);
  wfGroup.add(foamRibbon);

  // Secondary side trickle
  const sideTrickle = new THREE.Mesh(track(new THREE.PlaneGeometry(1.5, 4.9)), waterfallMat);
  sideTrickle.position.set(4.8, 2.25, 1.85);
  wfGroup.add(sideTrickle);

  // Wide deep turquoise splash lagoon behind the back row of beds
  const basinMat = track(
    new THREE.MeshStandardMaterial({
      map: tex.turquoiseWater,
      color: 0x3ec4d4,
      emissive: 0x105b6d,
      emissiveIntensity: 0.24,
      roughness: 0.1,
      metalness: 0.22,
      transparent: true,
      opacity: 0.92,
    }),
  );
  const basin = new THREE.Mesh(track(new THREE.PlaneGeometry(13.8, 7.6)), basinMat);
  basin.rotation.x = -Math.PI / 2;
  basin.position.set(1.2, -0.12, 5.2);
  wfGroup.add(basin);

  // Boulders, lily pads & reeds framing the distant lagoon
  [
    [-5.6, 3.6, 1.8, 1.25, 1.6],
    [-4.8, 7.2, 1.35, 0.85, 1.25],
    [7.6, 3.8, 1.75, 1.15, 1.5],
    [6.8, 7.4, 1.2, 0.72, 1.1],
    [-2.4, 8.6, 1.0, 0.52, 0.9],
  ].forEach(([px, pz, sx, sy, sz], i) => {
    const peb = new THREE.Mesh(cubeUnit, i % 2 === 0 ? cobbleMat : mossRockMat);
    peb.scale.set(sx, sy, sz);
    peb.position.set(px, sy * 0.35 - 0.1, pz);
    peb.castShadow = true;
    peb.receiveShadow = true;
    wfGroup.add(peb);
  });

  const lilyMat = track(new THREE.MeshStandardMaterial({ color: 0x3b8c47, roughness: 0.72 }));
  const reedMat = track(new THREE.MeshStandardMaterial({ color: 0x5c964e, roughness: 0.82 }));
  [[-2.2, 5.8], [3.6, 6.2], [1.4, 4.9], [4.8, 4.6]].forEach(([lx, lz], i) => {
    const pad = new THREE.Mesh(cubeUnit, lilyMat);
    pad.scale.set(0.68, 0.05, 0.68);
    pad.position.set(lx, -0.09, lz);
    pad.rotation.y = voxelRand(i * 3.1) * 0.9;
    wfGroup.add(pad);
  });
  [[-5.0, 6.0], [-4.4, 7.8], [6.4, 5.4], [5.8, 7.6]].forEach(([rx, rz], i) => {
    const reed = new THREE.Mesh(cubeUnit, reedMat);
    reed.scale.set(0.11, 0.85 + voxelRand(i) * 0.4, 0.11);
    reed.position.set(rx, 0.32, rz);
    wfGroup.add(reed);
  });

  // Rising white mist/spray cubes drifting above the splash lagoon
  const foamMat = track(
    new THREE.MeshStandardMaterial({ color: 0xf6fdff, transparent: true, opacity: 0.86, roughness: 0.3 }),
  );
  const foamParticles: Array<{ mesh: THREE.Mesh; phase: number; baseX: number; isSide: boolean }> = [];
  for (let f = 0; f < 28; f += 1) {
    const isSide = f >= 21;
    const cube = new THREE.Mesh(cubeUnit, foamMat);
    const bx = isSide ? 4.3 + voxelRand(f * 3) * 1.1 : -3.2 + voxelRand(f * 2.7) * 6.4;
    cube.position.set(bx, -0.05, 2.35 + voxelRand(f * 1.9) * 1.0);
    wfGroup.add(cube);
    foamParticles.push({ mesh: cube, phase: f * 0.33, baseX: bx, isSide });
  }
  scene.add(wfGroup);

  // Stone exit archway spanning eastern stream toward horizon fog
  const archGroup = new THREE.Group();
  archGroup.position.set(24.5, 0, 3.3);
  [-1.75, 1.75].forEach((az) => {
    const pillar = new THREE.Mesh(cubeUnit, cobbleMat);
    pillar.scale.set(1.25, 2.9, 1.15);
    pillar.position.set(0, 1.3, az);
    pillar.castShadow = true;
    archGroup.add(pillar);
  });
  const archTop = new THREE.Mesh(cubeUnit, cobbleMat);
  archTop.scale.set(1.45, 0.78, 4.7);
  archTop.position.set(0, 2.85, 0);
  archTop.castShadow = true;
  archGroup.add(archTop);
  scene.add(archGroup);

  // =========================================================================
  // 3. MID-BACK RIGHT: MILL HOUSE & SPINNING WATERWHEEL (x = +16.2, z = +0.55)
  // =========================================================================
  const mill = new THREE.Group();
  mill.position.set(16.2, 0, 0.55);
  const millBase = new THREE.Mesh(cubeUnit, cobbleMat);
  millBase.scale.set(3.2, 1.15, 2.8);
  millBase.position.y = 0.58;
  millBase.castShadow = true;
  millBase.receiveShadow = true;
  const millUpper = new THREE.Mesh(cubeUnit, oakMat);
  millUpper.scale.set(3.0, 1.9, 2.55);
  millUpper.position.y = 2.05;
  millUpper.castShadow = true;
  millUpper.receiveShadow = true;
  const millRoof1 = new THREE.Mesh(cubeUnit, darkRoofMat);
  millRoof1.scale.set(3.6, 0.45, 3.1);
  millRoof1.position.y = 3.15;
  millRoof1.castShadow = true;
  const millRoof2 = new THREE.Mesh(cubeUnit, darkRoofMat);
  millRoof2.scale.set(2.65, 0.42, 2.2);
  millRoof2.position.y = 3.56;
  const millRoof3 = new THREE.Mesh(cubeUnit, darkRoofMat);
  millRoof3.scale.set(1.65, 0.36, 1.3);
  millRoof3.position.y = 3.92;
  const windowMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffe09c,
      emissive: 0xffa73b,
      emissiveIntensity: 1.65,
      roughness: 0.2,
    }),
  );
  const millWin = new THREE.Mesh(cubeUnit, windowMat);
  millWin.scale.set(0.76, 0.76, 0.14);
  millWin.position.set(-0.5, 2.05, 1.29);
  const chimney = new THREE.Mesh(cubeUnit, cobbleMat);
  chimney.scale.set(0.52, 1.45, 0.52);
  chimney.position.set(1.0, 3.85, -0.55);
  chimney.castShadow = true;

  // Rotating wooden waterwheel dipped into the east cross-stream (z = 3.3)
  const waterwheel = new THREE.Group();
  waterwheel.position.set(0.35, 1.0, 1.9);
  const axle = new THREE.Mesh(cubeUnit, ironMat);
  axle.scale.set(0.28, 0.28, 0.9);
  waterwheel.add(axle);
  for (let s = 0; s < 8; s += 1) {
    const a = (s / 8) * Math.PI * 2;
    const spoke = new THREE.Mesh(cubeUnit, oakMat);
    spoke.scale.set(0.14, 1.28, 0.14);
    spoke.position.set(Math.cos(a) * 0.64, Math.sin(a) * 0.64, 0);
    spoke.rotation.z = a + Math.PI / 2;
    const paddle = new THREE.Mesh(cubeUnit, oakMat);
    paddle.scale.set(0.16, 0.44, 0.6);
    paddle.position.set(Math.cos(a) * 1.25, Math.sin(a) * 1.25, 0);
    paddle.rotation.z = a;
    waterwheel.add(spoke, paddle);
  }
  mill.add(millBase, millUpper, millRoof1, millRoof2, millRoof3, millWin, chimney, waterwheel);
  scene.add(mill);
  const millLight = new THREE.PointLight(0xffb85c, Math.max(0.95, initLanternIntensity), 16);
  millLight.position.set(15.6, 2.2, 2.2);
  scene.add(millLight);
  lanternLights.push(millLight);

  // =========================================================================
  // 4. LEFT ZONE: GLASS GREENHOUSE & WISHING WELL (Open Lawn Space!)
  // =========================================================================
  const gh = new THREE.Group();
  gh.position.set(-17.4, 0, -4.6);
  const ghFloor = new THREE.Mesh(cubeUnit, cobbleMat);
  ghFloor.scale.set(4.8, 0.26, 3.9);
  ghFloor.position.y = 0.09;
  ghFloor.receiveShadow = true;
  gh.add(ghFloor);
  [[-2.25, -1.75], [2.25, -1.75], [-2.25, 1.75], [2.25, 1.75]].forEach(([px, pz]) => {
    const post = new THREE.Mesh(cubeUnit, oakMat);
    post.scale.set(0.22, 2.35, 0.22);
    post.position.set(px, 1.22, pz);
    post.castShadow = true;
    gh.add(post);
  });
  const ghWalls = new THREE.Mesh(cubeUnit, glassMat);
  ghWalls.scale.set(4.35, 2.08, 3.4);
  ghWalls.position.y = 1.2;
  gh.add(ghWalls);
  const ghRoof = new THREE.Mesh(cubeUnit, glassMat);
  ghRoof.scale.set(4.65, 0.58, 3.7);
  ghRoof.position.y = 2.52;
  gh.add(ghRoof);
  const ghBeam = new THREE.Mesh(cubeUnit, oakMat);
  ghBeam.scale.set(4.85, 0.2, 0.22);
  ghBeam.position.y = 2.86;
  gh.add(ghBeam);
  const plantMat = track(new THREE.MeshStandardMaterial({ color: 0x4b9454, roughness: 0.78 }));
  const potMat = track(new THREE.MeshStandardMaterial({ color: 0xc26e4f, roughness: 0.85 }));
  [[-1.15, -0.75], [0.25, -0.8], [1.25, 0.65], [-0.95, 0.8]].forEach(([px, pz]) => {
    const pot = new THREE.Mesh(cubeUnit, potMat);
    pot.scale.set(0.42, 0.34, 0.42);
    pot.position.set(px, 0.35, pz);
    const bush = new THREE.Mesh(cubeUnit, plantMat);
    bush.scale.set(0.5, 0.62, 0.5);
    bush.position.set(px, 0.78, pz);
    gh.add(pot, bush);
  });
  scene.add(gh);
  addLantern(-17.4, 2.05, -4.6, false, 12, true);

  // Wishing well with open lawn space near greenhouse
  const well = new THREE.Group();
  well.position.set(-16.8, 0, 1.3);
  const wellBase = new THREE.Mesh(cubeUnit, cobbleMat);
  wellBase.scale.set(1.65, 0.78, 1.65);
  wellBase.position.y = 0.39;
  wellBase.castShadow = true;
  const wellWater = new THREE.Mesh(track(new THREE.PlaneGeometry(1.18, 1.18)), basinMat);
  wellWater.rotation.x = -Math.PI / 2;
  wellWater.position.y = 0.8;
  well.add(wellBase, wellWater);
  [[-0.68, -0.68], [0.68, 0.68]].forEach(([wx, wz]) => {
    const wp = new THREE.Mesh(cubeUnit, oakMat);
    wp.scale.set(0.15, 1.42, 0.15);
    wp.position.set(wx, 1.35, wz);
    well.add(wp);
  });
  const wellRoof = new THREE.Mesh(cubeUnit, darkRoofMat);
  wellRoof.scale.set(2.05, 0.3, 2.05);
  wellRoof.position.y = 2.12;
  wellRoof.castShadow = true;
  well.add(wellRoof);
  scene.add(well);
  addLantern(-16.8, 1.78, 1.3, false, 8, false);

  // =========================================================================
  // 5. RIGHT ZONE: STRIPED-AWNING MARKET STALL & EAST PATIO
  // =========================================================================
  const stall = new THREE.Group();
  stall.position.set(16.6, 0, -6.8);
  const stallCounter = new THREE.Mesh(cubeUnit, oakMat);
  stallCounter.scale.set(3.4, 0.9, 1.4);
  stallCounter.position.y = 0.45;
  stallCounter.castShadow = true;
  stallCounter.receiveShadow = true;
  [[-1.58, -0.6], [1.58, -0.6], [-1.58, 0.6], [1.58, 0.6]].forEach(([px, pz]) => {
    const post = new THREE.Mesh(cubeUnit, oakMat);
    post.scale.set(0.15, 2.35, 0.15);
    post.position.set(px, 1.18, pz);
    post.castShadow = true;
    stall.add(post);
  });
  const awningMat = track(new THREE.MeshStandardMaterial({ map: tex.stripedAwning, roughness: 0.78 }));
  const awning = new THREE.Mesh(cubeUnit, awningMat);
  awning.scale.set(3.8, 0.24, 2.2);
  awning.position.set(0, 2.38, 0.1);
  awning.rotation.x = 0.18;
  awning.castShadow = true;
  [0xe89db5, 0xf5cf5b, 0x73b264].forEach((hex, i) => {
    const crate = new THREE.Mesh(cubeUnit, track(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.75 })));
    crate.scale.set(0.7, 0.36, 0.6);
    crate.position.set((i - 1) * 1.0, 1.08, 0);
    stall.add(crate);
  });
  stall.add(stallCounter, awning);
  scene.add(stall);
  addLantern(16.6, 2.08, -6.0, false, 10, true);

  const eastPlaza = new THREE.Group();
  eastPlaza.position.set(16.4, 0, 7.6);
  const plazaPad = new THREE.Mesh(cubeUnit, cobbleMat);
  plazaPad.scale.set(4.6, 0.12, 3.8);
  plazaPad.position.y = 0.01;
  plazaPad.receiveShadow = true;
  const bench = new THREE.Mesh(cubeUnit, oakMat);
  bench.scale.set(1.75, 0.18, 0.5);
  bench.position.set(0, 0.36, -0.9);
  bench.castShadow = true;
  eastPlaza.add(plazaPad, bench);
  scene.add(eastPlaza);
  addLantern(14.5, 1.5, 9.2, true, 8, false);
  addLantern(18.3, 1.5, 9.2, true, 8, false);

  // =========================================================================
  // 6. FOREGROUND LOWER-LEFT: "SELFIE POINT" DECK (Angled toward distant falls!)
  // =========================================================================
  const selfieHitTargets: THREE.Object3D[] = [];
  const deck = new THREE.Group();
  deck.position.set(-16.4, 0, 7.8);
  deck.rotation.y = 0.36;

  const deckPlanks = new THREE.Mesh(cubeUnit, oakMat);
  deckPlanks.scale.set(4.4, 0.24, 3.4);
  deckPlanks.position.y = 0.34;
  deckPlanks.castShadow = true;
  deckPlanks.receiveShadow = true;
  deck.add(deckPlanks);
  selfieHitTargets.push(deckPlanks);

  [[-2.0, -1.5], [2.0, -1.5], [-2.0, 1.5], [2.0, 1.5]].forEach(([px, pz]) => {
    const pile = new THREE.Mesh(cubeUnit, darkRoofMat);
    pile.scale.set(0.24, 0.58, 0.24);
    pile.position.set(px, 0.14, pz);
    pile.castShadow = true;
    deck.add(pile);
  });

  const signPost = new THREE.Mesh(cubeUnit, oakMat);
  signPost.scale.set(0.15, 1.62, 0.15);
  signPost.position.set(1.65, 1.15, 1.3);
  signPost.castShadow = true;
  const signTex = track(makeSignTexture("SELFIE POINT", "TRCKR 2026"));
  const signBoardMat = track(new THREE.MeshBasicMaterial({ map: signTex }));
  const signBoard = new THREE.Mesh(track(new THREE.PlaneGeometry(1.82, 0.64)), signBoardMat);
  signBoard.position.set(1.65, 1.78, 1.38);
  deck.add(signPost, signBoard);
  selfieHitTargets.push(signBoard);

  const deckArchLeft = new THREE.Mesh(cubeUnit, oakMat);
  deckArchLeft.scale.set(0.16, 2.35, 0.16);
  deckArchLeft.position.set(-1.2, 1.52, -1.0);
  const deckArchRight = new THREE.Mesh(cubeUnit, oakMat);
  deckArchRight.scale.set(0.16, 2.35, 0.16);
  deckArchRight.position.set(1.0, 1.52, -1.0);
  const deckArchTop = new THREE.Mesh(cubeUnit, oakMat);
  deckArchTop.scale.set(2.48, 0.18, 0.2);
  deckArchTop.position.set(-0.1, 2.66, -1.0);
  deck.add(deckArchLeft, deckArchRight, deckArchTop);

  const roseLeafMat = track(new THREE.MeshStandardMaterial({ color: 0x3f8448, roughness: 0.78 }));
  const roseBloomMat = track(new THREE.MeshStandardMaterial({ color: 0xf27fa3, roughness: 0.52 }));
  [
    [-1.16, 1.4], [-1.14, 2.18], [-0.55, 2.74], [0.0, 2.8], [0.55, 2.72], [1.02, 2.2], [1.02, 1.5],
  ].forEach(([rx, ry], idx) => {
    const lf = new THREE.Mesh(cubeUnit, roseLeafMat);
    lf.scale.set(0.4, 0.32, 0.34);
    lf.position.set(rx, ry, -1.0);
    const fl = new THREE.Mesh(cubeUnit, roseBloomMat);
    fl.scale.set(0.18, 0.16, 0.18);
    fl.position.set(rx + (idx % 2 === 0 ? 0.12 : -0.12), ry + 0.08, -0.82);
    deck.add(lf, fl);
  });
  addLantern(-17.4, 2.28, 7.2, false, 11, true);
  addLantern(-15.7, 2.28, 6.6, false, 8, false);

  const deckBench = new THREE.Mesh(cubeUnit, oakMat);
  deckBench.scale.set(1.72, 0.16, 0.5);
  deckBench.position.set(-0.1, 0.7, -0.6);
  deckBench.castShadow = true;
  deck.add(deckBench);

  const skinMat = track(new THREE.MeshStandardMaterial({ color: 0xe6bc9a, roughness: 0.85 }));
  const pantsMat = track(new THREE.MeshStandardMaterial({ color: 0x3b4450, roughness: 0.9 }));
  const makeMiniChar = (x: number, y: number, z: number, tunicHex: number, sitting: boolean) => {
    const cg = new THREE.Group();
    const tm = track(new THREE.MeshStandardMaterial({ color: tunicHex, roughness: 0.82 }));
    const torso = new THREE.Mesh(cubeUnit, tm);
    torso.scale.set(0.3, 0.36, 0.2);
    torso.position.y = sitting ? 0.38 : 0.52;
    torso.castShadow = true;
    const head = new THREE.Mesh(cubeUnit, skinMat);
    head.scale.set(0.26, 0.26, 0.26);
    head.position.y = sitting ? 0.7 : 0.84;
    head.castShadow = true;
    const armL = new THREE.Mesh(cubeUnit, tm);
    armL.scale.set(0.11, 0.32, 0.11);
    armL.position.set(-0.21, sitting ? 0.4 : 0.52, 0);
    const armR = new THREE.Mesh(cubeUnit, tm);
    armR.scale.set(0.11, 0.32, 0.11);
    armR.position.set(0.21, sitting ? 0.4 : 0.52, 0);
    const legs = new THREE.Mesh(cubeUnit, pantsMat);
    legs.scale.set(0.28, sitting ? 0.16 : 0.34, sitting ? 0.3 : 0.16);
    legs.position.set(0, sitting ? 0.12 : 0.17, sitting ? 0.08 : 0);
    cg.add(torso, head, armL, armR, legs);
    cg.position.set(x, y, z);
    return { group: cg, armR };
  };
  const sitterA = makeMiniChar(-0.46, 0.76, -0.6, 0x528868, true);
  const sitterB = makeMiniChar(0.26, 0.76, -0.6, 0xc76e54, true);
  const photographer = makeMiniChar(-0.08, 0.46, 1.08, 0x5a7fa6, false);
  photographer.group.rotation.y = Math.PI;
  deck.add(sitterA.group, sitterB.group, photographer.group);

  const tripod = new THREE.Group();
  tripod.position.set(-0.1, 0.46, 0.64);
  [[-0.14, 0.14], [0.14, 0.14], [0, -0.16]].forEach(([lx, lz]) => {
    const leg = new THREE.Mesh(cubeUnit, ironMat);
    leg.scale.set(0.04, 0.65, 0.04);
    leg.position.set(lx * 0.6, 0.32, lz * 0.6);
    tripod.add(leg);
  });
  const camBody = new THREE.Mesh(cubeUnit, ironMat);
  camBody.scale.set(0.22, 0.16, 0.16);
  camBody.position.set(0, 0.68, 0);
  const camFlashMat = track(new THREE.MeshBasicMaterial({ color: 0xfff8dc }));
  const camLens = new THREE.Mesh(cubeUnit, camFlashMat);
  camLens.scale.set(0.08, 0.08, 0.08);
  camLens.position.set(0, 0.68, -0.09);
  tripod.add(camBody, camLens);
  deck.add(tripod);
  scene.add(deck);

  // =========================================================================
  // 7. PERIMETER INSTANCED FOREST (Zero crowding around beds or landmarks!)
  // =========================================================================
  const trunkMat = track(new THREE.MeshStandardMaterial({ color: 0x5e3e26, roughness: 0.92 }));
  const pineMat = track(new THREE.MeshStandardMaterial({ color: 0x2f5f3d, roughness: 0.84 }));
  const oakLeafMat = track(new THREE.MeshStandardMaterial({ color: 0x589347, roughness: 0.8 }));
  const cherryMat = track(new THREE.MeshStandardMaterial({ color: 0xf4b6cb, roughness: 0.78 }));

  const treeSpots: Array<{ x: number; z: number; y: number; kind: 0 | 1 | 2; sc: number }> = [];
  // Upper valley edge framing left & right of distant waterfall lagoon
  for (let i = 0; i < 18; i += 1) {
    const tx = -24 + i * 2.8;
    if (tx > -10 && tx < 5.2) continue; // Keep distant waterfall & lagoon 100% unobstructed!
    treeSpots.push({
      x: tx,
      z: -16.8 - voxelRand(i * 2.1) * 4.2,
      y: 0,
      kind: (i % 3) as 0 | 1 | 2,
      sc: 0.9 + voxelRand(i * 5.3) * 0.52,
    });
  }
  // East flank woods
  for (let i = 0; i < 11; i += 1) {
    treeSpots.push({
      x: 21.8 + voxelRand(i * 3.7) * 7.2,
      z: -13.5 + i * 2.4,
      y: 0,
      kind: ((i + 1) % 3) as 0 | 1 | 2,
      sc: 0.84 + voxelRand(i * 2.9) * 0.5,
    });
  }
  // West flank woods
  for (let i = 0; i < 10; i += 1) {
    treeSpots.push({
      x: -22.2 - voxelRand(i * 4.1) * 6.0,
      z: -13.5 + i * 2.2,
      y: 0,
      kind: (i % 3) as 0 | 1 | 2,
      sc: 0.86 + voxelRand(i * 3.4) * 0.48,
    });
  }

  const trunkInst = track(new THREE.InstancedMesh(cubeUnit, trunkMat, treeSpots.length));
  trunkInst.castShadow = true;
  const pineInst = track(new THREE.InstancedMesh(cubeUnit, pineMat, treeSpots.length * 3));
  pineInst.castShadow = true;
  const oakInst = track(new THREE.InstancedMesh(cubeUnit, oakLeafMat, treeSpots.length * 2));
  oakInst.castShadow = true;
  const cherryInst = track(new THREE.InstancedMesh(cubeUnit, cherryMat, treeSpots.length * 2));
  cherryInst.castShadow = true;

  let pi = 0;
  let oi = 0;
  let ci = 0;
  const crownGroup = new THREE.Group();
  treeSpots.forEach((t, idx) => {
    dummy.position.set(t.x, t.y + 0.9 * t.sc, t.z);
    dummy.scale.set(0.42 * t.sc, 1.8 * t.sc, 0.42 * t.sc);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(idx, dummy.matrix);

    if (t.kind === 0) {
      [[1.75, 2.0, 0.72], [2.45, 1.45, 0.72], [3.08, 0.85, 0.65]].forEach(([ly, lw, lh]) => {
        dummy.position.set(t.x, t.y + ly! * t.sc, t.z);
        dummy.scale.set(lw! * t.sc, lh! * t.sc, lw! * t.sc);
        dummy.updateMatrix();
        pineInst.setMatrixAt(pi++, dummy.matrix);
      });
    } else if (t.kind === 1) {
      [[2.0, 2.05, 0.92], [2.72, 1.35, 0.75]].forEach(([ly, lw, lh]) => {
        dummy.position.set(t.x, t.y + ly! * t.sc, t.z);
        dummy.scale.set(lw! * t.sc, lh! * t.sc, lw! * t.sc);
        dummy.updateMatrix();
        oakInst.setMatrixAt(oi++, dummy.matrix);
      });
    } else {
      [[1.95, 2.0, 0.9], [2.65, 1.3, 0.7]].forEach(([ly, lw, lh]) => {
        dummy.position.set(t.x, t.y + ly! * t.sc, t.z);
        dummy.scale.set(lw! * t.sc, lh! * t.sc, lw! * t.sc);
        dummy.updateMatrix();
        cherryInst.setMatrixAt(ci++, dummy.matrix);
      });
    }
  });
  pineInst.count = pi;
  oakInst.count = oi;
  cherryInst.count = ci;
  scene.add(trunkInst);
  [pineInst, oakInst, cherryInst].forEach((m) => {
    m.instanceMatrix.needsUpdate = true;
    crownGroup.add(m);
  });
  scene.add(crownGroup);

  // Instanced wildflowers across open lawn edges + 3 grazing sheep
  [0xf5cf5b, 0xf293b0, 0x9ecff0].forEach((hex, fi) => {
    const fMat = track(new THREE.MeshBasicMaterial({ color: hex }));
    const fInst = track(new THREE.InstancedMesh(cubeUnit, fMat, 24));
    for (let k = 0; k < 24; k += 1) {
      const fx = -20 + voxelRand(k * 7.3 + fi * 13) * 42;
      const fz = k % 2 === 0 ? -11.5 - voxelRand(k * 3 + fi) * 3.8 : 10.6 + voxelRand(k * 2 + fi) * 3.5;
      dummy.position.set(fx, 0.14, fz);
      dummy.scale.set(0.16, 0.22, 0.16);
      dummy.updateMatrix();
      fInst.setMatrixAt(k, dummy.matrix);
    }
    fInst.instanceMatrix.needsUpdate = true;
    scene.add(fInst);
  });

  const woolMat = track(new THREE.MeshStandardMaterial({ color: 0xf5f3ec, roughness: 0.92 }));
  const faceMat = track(new THREE.MeshStandardMaterial({ color: 0x3b3532, roughness: 0.9 }));
  const grazers: Array<{ group: THREE.Group; head: THREE.Mesh; phase: number; baseX: number }> = [];
  [[19.8, -4.4], [20.6, -2.2], [-15.8, -11.2]].forEach(([sx, sz], idx) => {
    const sg = new THREE.Group();
    const body = new THREE.Mesh(cubeUnit, woolMat);
    body.scale.set(0.68, 0.48, 0.92);
    body.position.y = 0.44;
    body.castShadow = true;
    const head = new THREE.Mesh(cubeUnit, faceMat);
    head.scale.set(0.32, 0.28, 0.34);
    head.position.set(0, 0.52, 0.52);
    sg.add(body, head);
    sg.position.set(sx, 0, sz);
    sg.rotation.y = voxelRand(idx) * Math.PI * 2;
    scene.add(sg);
    grazers.push({ group: sg, head, phase: idx * 2.1, baseX: sx });
  });

  const update = (sec: number, dt: number, lanternIntensity: number, breeze: number) => {
    waterfallTex.offset.y = (waterfallTex.offset.y - dt * 0.85) % 1;
    waterwheel.rotation.z -= dt * 0.45;
    crownGroup.position.x = Math.sin(sec * 0.7) * breeze * 0.75;

    sitterB.armR.rotation.z = -1.15 + Math.sin(sec * 3.8) * 0.35;
    const flashOn = Math.sin(sec * 0.95) > 0.96;
    camFlashMat.color.setHex(flashOn ? 0xffffff : 0x3b444d);

    for (const fp of foamParticles) {
      const cycle = (sec * 1.1 + fp.phase) % 1;
      fp.mesh.position.y = -0.04 + cycle * 1.15;
      fp.mesh.position.x = fp.baseX + Math.sin(sec * 2 + fp.phase) * 0.16;
      fp.mesh.position.z = 2.35 + cycle * 1.45;
      const sc = Math.sin(cycle * Math.PI) * (fp.isSide ? 0.28 : 0.48);
      fp.mesh.scale.setScalar(Math.max(0.01, sc));
    }

    for (const g of grazers) {
      g.head.rotation.x = Math.max(0, Math.sin(sec * 0.8 + g.phase)) * 0.55;
      g.group.position.x = g.baseX + Math.sin(sec * 0.22 + g.phase) * 0.55;
    }

    const warmAmt = Math.max(0.55, lanternIntensity);
    for (const pl of lanternLights) pl.intensity = warmAmt;
    for (const cm of lanternCores) cm.emissiveIntensity = lanternIntensity > 0 ? 1.9 : 0.55;
  };

  return {
    selfieHitTargets,
    update,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}
