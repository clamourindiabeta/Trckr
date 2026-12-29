"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  getGrowthStatusLabel,
  resolveGrowth3DStage,
  type GardenCameraMode,
  type GardenTimeOfDay,
  type GardenWeather,
  type Growth3DStage,
} from "@/lib/year-garden/growth-3d";
import {
  createVoxelTexturePack,
  evalBonemealPopScale,
  voxelRand,
} from "@/lib/year-garden/voxel-textures";
import { buildVoxelSanctuary } from "@/lib/year-garden/voxel-sanctuary";
import {
  VILLAGER_SPECS,
  clampExplorePosition,
  evalWalkSwing,
} from "@/lib/year-garden/voxel-world";
import type { GardenDayCell, GardenMonthBed } from "@/types/year-garden";

export interface YearGarden3DCanvasProps {
  beds: GardenMonthBed[];
  today: string;
  weather: GardenWeather;
  timeOfDay: GardenTimeOfDay;
  cameraMode: GardenCameraMode;
  exploreMode: boolean;
  interactionDisabled?: boolean;
  wateringActive: boolean;
  selectedMonthIndex: number | null;
  resetSignal: number;
  selfieFocusSignal: number;
  zoomCommand: { seq: number; delta: number };
  onSelectMonth: (monthIndex: number | null) => void;
  onSelectDay: (day: GardenDayCell) => void;
}

interface HoveredTip {
  x: number;
  y: number;
  containerWidth: number;
  day: GardenDayCell;
  stage: Growth3DStage;
}

const OVERVIEW_POS = new THREE.Vector3(0.8, 22.8, 34.5);
const OVERVIEW_TARGET = new THREE.Vector3(0.0, 1.2, -4.8);
const SELFIE_CAM_POS = new THREE.Vector3(-20.4, 3.6, 12.6);
const SELFIE_CAM_TARGET = new THREE.Vector3(-10.0, 1.6, -6.0);

function getBedCenter(idx: number): THREE.Vector3 {
  const col = idx % 4;
  const row = Math.floor(idx / 4);
  const colXs = [-9.6, -3.6, 3.6, 9.6];
  const zOffsets = [-5.8, 0.2, 6.4];
  return new THREE.Vector3(colXs[col] ?? 0, 0, zOffsets[row] ?? 0);
}

function makePlaqueTexture(
  monthName: string,
  doneDays: number,
  totalDays: number,
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 76;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#2E231B";
    ctx.fillRect(0, 0, 320, 76);
    ctx.strokeStyle = "#E1B85C";
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, 312, 68);
    ctx.fillStyle = "#FCE6A4";
    ctx.font = "bold 26px Georgia, serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(monthName.slice(0, 3).toUpperCase(), 20, 39);
    ctx.fillStyle = "#E1EAE3";
    ctx.font = "bold 18px monospace";
    ctx.textAlign = "right";
    ctx.fillText(`${doneDays}/${totalDays}`, 298, 39);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function getLightingPreset(timeOfDay: GardenTimeOfDay, weather: GardenWeather) {
  const isOvercast = weather === "mist" || weather === "storm";
  if (timeOfDay === "night") {
    return {
      bg: 0x1b2a40,
      fogColor: 0x22344d,
      ambientColor: 0x9ab3d8,
      ambientIntensity: 0.92,
      sunColor: 0xc2d8fa,
      sunIntensity: 1.35,
      sunPos: [-14, 18, 12] as [number, number, number],
      hemiSky: 0x7ea0cf,
      hemiGround: 0x4b5c42,
      hemiIntensity: 1.15,
      lanternIntensity: 4.6,
      cloudColor: 0x6f85a0,
    };
  }
  if (timeOfDay === "dusk") {
    return {
      bg: 0x4d3a58,
      fogColor: 0x624962,
      ambientColor: 0xdcb8c4,
      ambientIntensity: 0.95,
      sunColor: 0xffb88a,
      sunIntensity: 1.95,
      sunPos: [-18, 9, 12] as [number, number, number],
      hemiSky: 0xd0a8cc,
      hemiGround: 0x5c5842,
      hemiIntensity: 1.2,
      lanternIntensity: 3.2,
      cloudColor: 0xefc0b0,
    };
  }
  if (timeOfDay === "morning") {
    return {
      bg: isOvercast ? 0xd2dfe6 : 0xdff0f7,
      fogColor: isOvercast ? 0xd2dfe6 : 0xdff0f7,
      ambientColor: 0xf4f7fb,
      ambientIntensity: isOvercast ? 0.95 : 1.05,
      sunColor: 0xffe6b8,
      sunIntensity: isOvercast ? 1.55 : 2.55,
      sunPos: [20, 17, 14] as [number, number, number],
      hemiSky: 0xe6f4ff,
      hemiGround: 0x799662,
      hemiIntensity: 1.32,
      lanternIntensity: 0.85,
      cloudColor: isOvercast ? 0xc2cdd4 : 0xffffff,
    };
  }
  return {
    bg: isOvercast ? 0xccd9e0 : 0xdff0f7,
    fogColor: isOvercast ? 0xccd9e0 : 0xdff0f7,
    ambientColor: 0xf7fbff,
    ambientIntensity: isOvercast ? 0.95 : 1.1,
    sunColor: 0xffefc9,
    sunIntensity: isOvercast ? 1.55 : 2.65,
    sunPos: [16, 20, 15] as [number, number, number],
    hemiSky: 0xecf7ff,
    hemiGround: 0x7b9964,
    hemiIntensity: 1.35,
    lanternIntensity: 0.65,
    cloudColor: isOvercast ? 0xbecad2 : 0xffffff,
  };
}

export function YearGarden3DCanvas({
  beds,
  today,
  weather,
  timeOfDay,
  cameraMode,
  exploreMode,
  interactionDisabled = false,
  wateringActive,
  selectedMonthIndex,
  resetSignal,
  selfieFocusSignal,
  zoomCommand,
  onSelectMonth,
  onSelectDay,
}: YearGarden3DCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState<HoveredTip | null>(null);

  const weatherRef = useRef(weather);
  const timeRef = useRef(timeOfDay);
  const cameraModeRef = useRef(cameraMode);
  const exploreRef = useRef(exploreMode);
  const interactionDisabledRef = useRef(interactionDisabled);
  const wateringRef = useRef(wateringActive);
  const selectedMonthRef = useRef(selectedMonthIndex);
  const onSelectMonthRef = useRef(onSelectMonth);
  const onSelectDayRef = useRef(onSelectDay);

  const desiredPosRef = useRef<THREE.Vector3>(OVERVIEW_POS.clone());
  const desiredTargetRef = useRef<THREE.Vector3>(OVERVIEW_TARGET.clone());
  const isAnimatingCamRef = useRef(false);
  const pendingZoomRef = useRef<{ seq: number; delta: number }>({ seq: 0, delta: 0 });
  const popReplayAtRef = useRef(0);
  const enterExploreRef = useRef(false);

  useEffect(() => {
    weatherRef.current = weather;
  }, [weather]);
  useEffect(() => {
    timeRef.current = timeOfDay;
  }, [timeOfDay]);
  useEffect(() => {
    cameraModeRef.current = cameraMode;
  }, [cameraMode]);
  useEffect(() => {
    if (exploreMode && !exploreRef.current) {
      enterExploreRef.current = true;
    }
    exploreRef.current = exploreMode;
  }, [exploreMode]);
  useEffect(() => {
    interactionDisabledRef.current = interactionDisabled;
  }, [interactionDisabled]);
  useEffect(() => {
    if (wateringActive && !wateringRef.current) {
      popReplayAtRef.current = performance.now();
    }
    wateringRef.current = wateringActive;
  }, [wateringActive]);
  useEffect(() => {
    onSelectMonthRef.current = onSelectMonth;
  }, [onSelectMonth]);
  useEffect(() => {
    onSelectDayRef.current = onSelectDay;
  }, [onSelectDay]);

  useEffect(() => {
    selectedMonthRef.current = selectedMonthIndex;
    if (exploreRef.current) return;
    if (selectedMonthIndex === null) {
      desiredPosRef.current.copy(OVERVIEW_POS);
      desiredTargetRef.current.copy(OVERVIEW_TARGET);
      isAnimatingCamRef.current = true;
    } else {
      const center = getBedCenter(selectedMonthIndex);
      desiredTargetRef.current.set(center.x, 0.25, center.z);
      desiredPosRef.current.set(center.x, 6.2, center.z + 5.7);
      isAnimatingCamRef.current = true;
    }
  }, [selectedMonthIndex, resetSignal]);

  useEffect(() => {
    if (selfieFocusSignal > 0 && !exploreRef.current) {
      desiredPosRef.current.copy(SELFIE_CAM_POS);
      desiredTargetRef.current.copy(SELFIE_CAM_TARGET);
      isAnimatingCamRef.current = true;
    }
  }, [selfieFocusSignal]);

  useEffect(() => {
    if (zoomCommand.seq > 0) {
      pendingZoomRef.current = zoomCommand;
    }
  }, [zoomCommand]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = container.clientWidth || 960;
    const height = container.clientHeight || 580;

    const scene = new THREE.Scene();
    const initLight = getLightingPreset(timeRef.current, weatherRef.current);
    scene.background = new THREE.Color(initLight.bg);
    scene.fog = new THREE.Fog(initLight.fogColor, 40, 108);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 220);
    camera.position.copy(OVERVIEW_POS);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.24;
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.minDistance = 6;
    controls.maxDistance = 58;
    controls.maxPolarAngle = Math.PI / 2.25;
    controls.target.copy(OVERVIEW_TARGET);
    controls.addEventListener("start", () => {
      isAnimatingCamRef.current = false;
    });

    // Warm BSL/Complementary-inspired lighting (readable cozy night & crisp daylight)
    const ambient = new THREE.AmbientLight(
      initLight.ambientColor,
      initLight.ambientIntensity,
    );
    scene.add(ambient);

    const hemi = new THREE.HemisphereLight(
      initLight.hemiSky,
      initLight.hemiGround,
      initLight.hemiIntensity,
    );
    scene.add(hemi);

    const sun = new THREE.DirectionalLight(initLight.sunColor, initLight.sunIntensity);
    sun.position.set(...initLight.sunPos);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -24;
    sun.shadow.camera.right = 24;
    sun.shadow.camera.top = 18;
    sun.shadow.camera.bottom = -18;
    sun.shadow.bias = -0.0005;
    scene.add(sun);

    const flashLight = new THREE.PointLight(0xdce8ff, 0, 70);
    flashLight.position.set(-10, 20, -10);
    scene.add(flashLight);

    const disposables: Array<{ dispose: () => void }> = [];
    const track = <T extends { dispose: () => void }>(res: T): T => {
      disposables.push(res);
      return res;
    };

    const tex = createVoxelTexturePack();
    disposables.push(tex);
    const sanctuary = buildVoxelSanctuary(scene, tex, initLight.lanternIntensity);
    disposables.push(sanctuary);

    // Expansive grass voxel-textured terrain extending into fog with distant lagoon & central river
    const terrainGeo = track(new THREE.PlaneGeometry(220, 220, 72, 72));
    terrainGeo.rotateX(-Math.PI / 2);
    const tPos = terrainGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < tPos.count; i += 1) {
      const vx = tPos.getX(i);
      const vz = tPos.getZ(i);
      const inLagoon = vx > -10.5 && vx < 4.5 && vz > -21.0 && vz < -12.2;
      const inFeederRiver = Math.abs(vx) < 1.35 && vz > -14.5 && vz < 4.2;
      const inCrossStream = Math.abs(vz - 3.3) < 1.35 && vx > -16.5 && vx < 82;
      if (inLagoon) {
        tPos.setY(i, -0.52);
        continue;
      }
      if (inFeederRiver || inCrossStream) {
        tPos.setY(i, -0.44);
        continue;
      }
      const dist = Math.hypot(vx / 1.3, (vz + 2) / 1.15);
      if (dist > 22) {
        const t = Math.min(1, (dist - 22) / 30);
        const rawHill = t * t * 6.5 + Math.sin(vx * 0.13) * Math.cos(vz * 0.11) * t * 1.8;
        tPos.setY(i, Math.round(rawHill * 2) / 2);
      }
    }
    terrainGeo.computeVertexNormals();
    const terrainMat = track(new THREE.MeshStandardMaterial({ map: tex.grassTop, roughness: 0.92 }));
    const terrain = new THREE.Mesh(terrainGeo, terrainMat);
    terrain.receiveShadow = true;
    scene.add(terrain);

    // Reusable voxel materials & geometries
    const cobbleMat = track(new THREE.MeshStandardMaterial({ map: tex.cobblestone, roughness: 0.9 }));
    const oakMat = track(new THREE.MeshStandardMaterial({ map: tex.oakTimber, roughness: 0.82 }));
    const cubeUnit = track(new THREE.BoxGeometry(1, 1, 1));
    const ironMat = track(new THREE.MeshStandardMaterial({ color: 0x252c2b, roughness: 0.6 }));

    // Wider cobblestone walkways separating the 3×4 beds (clear gap around central river x = 0)
    const cobbleGeo = track(new THREE.BoxGeometry(0.92, 0.08, 0.92));
    for (let sx = -13; sx <= 13; sx += 1) {
      if (Math.abs(sx) < 1.4) continue;
      const st = new THREE.Mesh(cobbleGeo, cobbleMat);
      st.position.set(sx, 0, -2.8);
      st.receiveShadow = true;
      scene.add(st);
    }
    [-6.6, 6.6].forEach((vx) => {
      for (let sz = -7; sz <= 9; sz += 1) {
        if (Math.abs(sz - 3.3) < 1.55) continue;
        const st = new THREE.Mesh(cobbleGeo, cobbleMat);
        st.position.set(vx, 0, sz);
        st.receiveShadow = true;
        scene.add(st);
      }
    });
    // Front walkway apron (for strolling villagers & clean sightline)
    for (let sx = -11; sx <= 13; sx += 1) {
      const st = new THREE.Mesh(cobbleGeo, cobbleMat);
      st.position.set(sx, 0, 9.2);
      st.receiveShadow = true;
      scene.add(st);
    }

    // Crystal central feeder river (lagoon -> cross-stream) & east-west cross-stream
    const streamMat = track(
      new THREE.MeshStandardMaterial({
        map: tex.water,
        roughness: 0.16,
        metalness: 0.25,
        transparent: true,
        opacity: 0.9,
      }),
    );
    const feederRiver = new THREE.Mesh(track(new THREE.PlaneGeometry(1.9, 17.6)), streamMat);
    feederRiver.rotation.x = -Math.PI / 2;
    feederRiver.position.set(0, -0.14, -5.2);
    scene.add(feederRiver);

    const stream = new THREE.Mesh(track(new THREE.PlaneGeometry(96, 2.05)), streamMat);
    stream.rotation.x = -Math.PI / 2;
    stream.position.set(32, -0.14, 3.3);
    scene.add(stream);

    const lilyGeo = track(new THREE.BoxGeometry(0.46, 0.04, 0.46));
    const lilyMat = track(new THREE.MeshStandardMaterial({ color: 0x3f8f48, roughness: 0.72 }));
    const lilyPads: Array<{ mesh: THREE.Mesh; baseY: number; phase: number }> = [];
    [-11.2, -7.8, -4.4, 3.8, 7.2, 10.6].forEach((lx, idx) => {
      const pad = new THREE.Mesh(lilyGeo, lilyMat);
      pad.position.set(lx, -0.11, 3.3 + (idx % 2 === 0 ? -0.35 : 0.32));
      pad.rotation.y = voxelRand(idx) * Math.PI * 0.5;
      scene.add(pad);
      lilyPads.push({ mesh: pad, baseY: -0.11, phase: idx * 1.1 });
    });

    // Blocky mossy stones + reed tufts along cross-stream banks
    const reedMat = track(new THREE.MeshStandardMaterial({ color: 0x5c964e, roughness: 0.8 }));
    for (let i = 0; i < 30; i += 1) {
      const px = -14 + voxelRand(i * 3.1) * 32;
      const side = i % 2 === 0 ? -1.16 : 1.16;
      const st = new THREE.Mesh(cubeUnit, cobbleMat);
      st.scale.set(0.36 + voxelRand(i) * 0.28, 0.18 + voxelRand(i + 2) * 0.16, 0.36);
      st.position.set(px, -0.02, 3.3 + side);
      st.castShadow = true;
      st.receiveShadow = true;
      scene.add(st);

      if (i % 3 === 0) {
        const reed = new THREE.Mesh(cubeUnit, reedMat);
        reed.scale.set(0.08, 0.55 + voxelRand(i + 5) * 0.3, 0.08);
        reed.position.set(px + 0.18, 0.24, 3.3 + side * 0.92);
        scene.add(reed);
      }
    }

    // Oak plank voxel footbridge + lantern arch at center crossing (0, 0, 3.3)
    const bridgeGroup = new THREE.Group();
    bridgeGroup.position.set(0, 0.02, 3.3);
    const plankGeo = track(new THREE.BoxGeometry(1.9, 0.14, 0.46));
    for (let b = -3; b <= 3; b += 1) {
      const plank = new THREE.Mesh(plankGeo, oakMat);
      const by = Math.max(0.08, Math.round((Math.cos((b / 4) * (Math.PI / 2)) * 0.42) * 4) / 4);
      plank.position.set(0, by, b * 0.46);
      plank.castShadow = true;
      plank.receiveShadow = true;
      bridgeGroup.add(plank);
    }
    const postGeo = track(new THREE.BoxGeometry(0.14, 0.72, 0.14));
    [-0.86, 0.86].forEach((rx) => {
      [-1.3, 0, 1.3].forEach((rz) => {
        const post = new THREE.Mesh(postGeo, oakMat);
        post.position.set(rx, 0.46, rz);
        post.castShadow = true;
        bridgeGroup.add(post);
      });
      const rail = new THREE.Mesh(track(new THREE.BoxGeometry(0.1, 0.1, 2.8)), oakMat);
      rail.position.set(rx, 0.76, 0);
      bridgeGroup.add(rail);
    });
    // Tall arch posts + overhead lantern beam across bridge center
    [-0.92, 0.92].forEach((ax) => {
      const archPost = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, 2.1, 0.14)), oakMat);
      archPost.position.set(ax, 1.15, 0);
      archPost.castShadow = true;
      bridgeGroup.add(archPost);
    });
    const crossBeam = new THREE.Mesh(track(new THREE.BoxGeometry(2.1, 0.14, 0.14)), oakMat);
    crossBeam.position.set(0, 2.16, 0);
    bridgeGroup.add(crossBeam);
    scene.add(bridgeGroup);

    // Hanging lanterns (walkways + bridge arch!)
    const lanternLights: THREE.PointLight[] = [];
    const lanternCores: THREE.MeshStandardMaterial[] = [];
    const ironCapGeo = track(new THREE.BoxGeometry(0.28, 0.07, 0.28));
    const coreGeo = track(new THREE.BoxGeometry(0.21, 0.25, 0.21));
    const addLantern = (lx: number, ly: number, lz: number, withPost: boolean) => {
      if (withPost) {
        const post = new THREE.Mesh(track(new THREE.BoxGeometry(0.15, 1.3, 0.15)), oakMat);
        post.position.set(lx, 0.65, lz);
        post.castShadow = true;
        scene.add(post);
      }
      const coreMat = track(
        new THREE.MeshStandardMaterial({
          color: 0xffe49c,
          emissive: 0xffb84d,
          emissiveIntensity: initLight.lanternIntensity > 0 ? 1.9 : 0.18,
        }),
      );
      lanternCores.push(coreMat);
      const capBot = new THREE.Mesh(ironCapGeo, ironMat);
      capBot.position.set(lx, ly - 0.16, lz);
      const core = new THREE.Mesh(coreGeo, coreMat);
      core.position.set(lx, ly, lz);
      const capTop = new THREE.Mesh(ironCapGeo, ironMat);
      capTop.position.set(lx, ly + 0.16, lz);
      scene.add(capBot, core, capTop);
      const plNeedsLight = !withPost && lx === 0; // Keep total PointLights low for smooth WebGL
      if (plNeedsLight) {
        const pl = new THREE.PointLight(0xffc966, Math.max(0.55, initLight.lanternIntensity), 15);
        pl.position.set(lx, ly, lz);
        scene.add(pl);
        lanternLights.push(pl);
      }
    };
    [
      [-8.5, 1.48, -2.9, true],
      [8.5, 1.48, -2.9, true],
      [-2.8, 1.48, -2.9, true],
      [2.8, 1.48, -2.9, true],
      [-5.6, 1.48, 7.9, true],
      [5.6, 1.48, 7.9, true],
      [0, 1.94, 2.55, false], // hanging beneath bridge arch
      [-0.55, 1.96, 2.55, false],
      [0.55, 1.96, 2.55, false],
    ].forEach(([lx, ly, lz, p]) => addLantern(lx as number, ly as number, lz as number, p as boolean));

    // Cozy wooden benches beside stream, barrels, cairns, pixel mushrooms
    [[-4.2, 1.1], [4.2, 4.0]].forEach(([bx, bz]) => {
      const bench = new THREE.Mesh(track(new THREE.BoxGeometry(1.4, 0.14, 0.42)), oakMat);
      bench.position.set(bx, 0.32, bz);
      bench.castShadow = true;
      const legL = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, 0.32, 0.36)), oakMat);
      legL.position.set(bx - 0.52, 0.16, bz);
      const legR = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, 0.32, 0.36)), oakMat);
      legR.position.set(bx + 0.52, 0.16, bz);
      scene.add(bench, legL, legR);
    });
    // Red & brown pixel mushrooms near edges
    const mushRedMat = track(new THREE.MeshStandardMaterial({ color: 0xc94f45, roughness: 0.7 }));
    const mushStemMat = track(new THREE.MeshStandardMaterial({ color: 0xf2e8d5, roughness: 0.85 }));
    [[-11.8, 0.8], [-12.4, 1.2], [11.6, 0.9], [12.1, -1.6]].forEach(([mx, mz]) => {
      const ms = new THREE.Mesh(cubeUnit, mushStemMat);
      ms.scale.set(0.12, 0.18, 0.12);
      ms.position.set(mx, 0.09, mz);
      const mc = new THREE.Mesh(cubeUnit, mushRedMat);
      mc.scale.set(0.28, 0.12, 0.28);
      mc.position.set(mx, 0.22, mz);
      scene.add(ms, mc);
    });
    const swayTrees: Array<{ group: THREE.Group; phase: number }> = [];

    // Blocky drifting clouds
    const cloudMat = track(
      new THREE.MeshStandardMaterial({
        color: initLight.cloudColor,
        roughness: 0.96,
        transparent: true,
        opacity: 0.8,
      }),
    );
    const cloudGeo = track(new THREE.BoxGeometry(4.6, 0.65, 2.4));
    const clouds: Array<{ mesh: THREE.Mesh; speed: number }> = [];
    for (let c = 0; c < 6; c += 1) {
      const cl = new THREE.Mesh(cloudGeo, cloudMat);
      cl.scale.set(0.8 + voxelRand(c) * 0.8, 1, 0.8 + voxelRand(c + 2) * 0.6);
      cl.position.set((c - 2.5) * 10, 14.5 + voxelRand(c) * 2.2, -14 + voxelRand(c + 3) * 14);
      scene.add(cl);
      clouds.push({ mesh: cl, speed: 0.25 + voxelRand(c + 1) * 0.2 });
    }

    // Roaming Minecraft-style Villagers / Gardeners
    interface LiveVillager {
      group: THREE.Group;
      head: THREE.Mesh;
      armL: THREE.Mesh;
      armR: THREE.Mesh;
      legL: THREE.Mesh;
      legR: THREE.Mesh;
      path: typeof VILLAGER_SPECS[number]["path"];
      targetIdx: number;
      pauseRemaining: number;
      speed: number;
      walkPhase: number;
    }
    const skinMat = track(new THREE.MeshStandardMaterial({ color: 0xe3b896, roughness: 0.85 }));
    const pantsMat = track(new THREE.MeshStandardMaterial({ color: 0x3b4450, roughness: 0.9 }));
    const villagers: LiveVillager[] = VILLAGER_SPECS.map((spec) => {
      const vg = new THREE.Group();
      const tunicMat = track(new THREE.MeshStandardMaterial({ color: spec.tunicColor, roughness: 0.82 }));
      const hatMat = track(new THREE.MeshStandardMaterial({ color: spec.hatColor, roughness: 0.88 }));

      const legL = new THREE.Mesh(cubeUnit, pantsMat);
      legL.scale.set(0.14, 0.34, 0.14);
      legL.position.set(-0.08, 0.17, 0);
      legL.castShadow = true;
      const legR = new THREE.Mesh(cubeUnit, pantsMat);
      legR.scale.set(0.14, 0.34, 0.14);
      legR.position.set(0.08, 0.17, 0);
      legR.castShadow = true;

      const torso = new THREE.Mesh(cubeUnit, tunicMat);
      torso.scale.set(0.32, 0.38, 0.2);
      torso.position.set(0, 0.53, 0);
      torso.castShadow = true;

      const armL = new THREE.Mesh(cubeUnit, tunicMat);
      armL.scale.set(0.12, 0.34, 0.12);
      armL.position.set(-0.22, 0.53, 0);
      const armR = new THREE.Mesh(cubeUnit, tunicMat);
      armR.scale.set(0.12, 0.34, 0.12);
      armR.position.set(0.22, 0.53, 0);

      const head = new THREE.Mesh(cubeUnit, skinMat);
      head.scale.set(0.28, 0.28, 0.28);
      head.position.set(0, 0.86, 0);
      head.castShadow = true;
      const hat = new THREE.Mesh(cubeUnit, hatMat);
      hat.scale.set(0.34, 0.1, 0.34);
      hat.position.set(0, 0.15, 0);
      head.add(hat);

      vg.add(legL, legR, torso, armL, armR, head);
      const startWp = spec.path[spec.startOffset % spec.path.length]!;
      vg.position.set(startWp.x, startWp.y, startWp.z);
      scene.add(vg);

      return {
        group: vg,
        head,
        armL,
        armR,
        legL,
        legR,
        path: spec.path,
        targetIdx: (spec.startOffset + 1) % spec.path.length,
        pauseRemaining: 0,
        speed: spec.speed,
        walkPhase: spec.startOffset * 1.4,
      };
    });

    // Fluttering voxel butterflies (visible in sunny/morning/afternoon weather)
    const butterflies: Array<{ group: THREE.Group; wingL: THREE.Mesh; wingR: THREE.Mesh; center: THREE.Vector3; phase: number }> = [];
    const bfColors = [0xf7cf52, 0xf28db2, 0x8ccff0, 0xe8b4f0];
    bfColors.forEach((hex, idx) => {
      const bfMat = track(new THREE.MeshBasicMaterial({ color: hex }));
      const bg = new THREE.Group();
      const wingL = new THREE.Mesh(cubeUnit, bfMat);
      wingL.scale.set(0.14, 0.02, 0.11);
      wingL.position.set(-0.07, 0, 0);
      const wingR = new THREE.Mesh(cubeUnit, bfMat);
      wingR.scale.set(0.14, 0.02, 0.11);
      wingR.position.set(0.07, 0, 0);
      bg.add(wingL, wingR);
      const center = new THREE.Vector3((idx - 1.5) * 4.5, 1.8 + (idx % 2) * 0.6, idx % 2 === 0 ? -1.5 : 4.5);
      bg.position.copy(center);
      scene.add(bg);
      butterflies.push({ group: bg, wingL, wingR, center, phase: idx * 1.7 });
    });

    // Shared voxel bed & plant geometries
    const bedSoilGeo = track(new THREE.BoxGeometry(4.36, 0.34, 3.68));
    const bedSoilMat = track(new THREE.MeshStandardMaterial({ map: tex.farmlandDry, roughness: 0.94 }));
    const rimLongGeo = track(new THREE.BoxGeometry(4.72, 0.44, 0.2));
    const rimShortGeo = track(new THREE.BoxGeometry(0.2, 0.44, 3.68));
    const plaqueGeo = track(new THREE.PlaneGeometry(2.65, 0.62));
    const plotGeo = track(new THREE.BoxGeometry(0.48, 0.12, 0.48));
    const dryPlotMat = track(new THREE.MeshStandardMaterial({ map: tex.farmlandDry, roughness: 0.94 }));
    const wetPlotMat = track(new THREE.MeshStandardMaterial({ map: tex.farmlandWet, roughness: 0.68 }));
    const milestonePlotMat = track(new THREE.MeshStandardMaterial({ color: 0xb08a38, roughness: 0.46 }));
    const stemMat = track(new THREE.MeshStandardMaterial({ color: 0x3f7b44, roughness: 0.72 }));
    const sproutMat = track(new THREE.MeshStandardMaterial({ color: 0x7bc257, roughness: 0.68 }));
    const leafyMat = track(new THREE.MeshStandardMaterial({ color: 0x4b914c, roughness: 0.72 }));
    const budMat = track(new THREE.MeshStandardMaterial({ color: 0xe69f56, roughness: 0.5 }));
    const bloomMat = track(new THREE.MeshStandardMaterial({ color: 0xef85a7, roughness: 0.48 }));
    const bloomCenterMat = track(new THREE.MeshStandardMaterial({ color: 0xfad452, roughness: 0.42 }));
    const goldMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xffd54f,
        emissive: 0xe69d19,
        emissiveIntensity: 0.85,
        roughness: 0.28,
      }),
    );

    const monthHitTargets: THREE.Object3D[] = [];
    const dayHitTargets: THREE.Object3D[] = [];
    const voxelPlants: Array<{ mesh: THREE.Group; phase: number; delayMs: number }> = [];
    const milestoneSparkles: Array<{ mesh: THREE.Mesh; center: THREE.Vector3; phase: number }> = [];

    const outlineGeo = track(new THREE.EdgesGeometry(new THREE.BoxGeometry(0.52, 0.16, 0.52)));
    const outlineMat = track(new THREE.LineBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.95 }));
    const hoverBox = new THREE.LineSegments(outlineGeo, outlineMat);
    hoverBox.visible = false;
    scene.add(hoverBox);

    beds.slice(0, 12).forEach((bed, monthIdx) => {
      const center = getBedCenter(monthIdx);
      const group = new THREE.Group();
      group.position.copy(center);
      scene.add(group);

      const soil = new THREE.Mesh(bedSoilGeo, bedSoilMat);
      soil.position.y = 0.12;
      soil.receiveShadow = true;
      soil.castShadow = true;
      soil.userData = { monthIdx };
      group.add(soil);
      monthHitTargets.push(soil);

      const topRim = new THREE.Mesh(rimLongGeo, oakMat);
      topRim.position.set(0, 0.17, -1.9);
      topRim.castShadow = true;
      topRim.receiveShadow = true;
      const botRim = new THREE.Mesh(rimLongGeo, oakMat);
      botRim.position.set(0, 0.17, 1.9);
      botRim.castShadow = true;
      botRim.receiveShadow = true;
      const leftRim = new THREE.Mesh(rimShortGeo, oakMat);
      leftRim.position.set(-2.26, 0.17, 0);
      leftRim.castShadow = true;
      leftRim.receiveShadow = true;
      const rightRim = new THREE.Mesh(rimShortGeo, oakMat);
      rightRim.position.set(2.26, 0.17, 0);
      rightRim.castShadow = true;
      rightRim.receiveShadow = true;
      group.add(topRim, botRim, leftRim, rightRim);

      const doneDays = bed.days.filter((d) => d.done > 0).length;
      const plaqueTex = track(makePlaqueTexture(bed.fullLabel, doneDays, bed.days.length));
      const plaqueMat = track(new THREE.MeshBasicMaterial({ map: plaqueTex }));
      const plaque = new THREE.Mesh(plaqueGeo, plaqueMat);
      plaque.position.set(0, 0.34, 2.08);
      plaque.rotation.x = -Math.PI * 0.22;
      plaque.userData = { monthIdx };
      group.add(plaque);
      monthHitTargets.push(plaque);

      bed.days.forEach((day, dIdx) => {
        const col = dIdx % 7;
        const row = Math.floor(dIdx / 7);
        const dx = (col - 3) * 0.56;
        const dz = (row - 2) * 0.62;
        const isToday = day.localDate === today;
        const stage = resolveGrowth3DStage(day.percentage, isToday);

        const plot = new THREE.Mesh(
          plotGeo,
          stage === "bare_soil"
            ? dryPlotMat
            : stage === "milestone"
              ? milestonePlotMat
              : wetPlotMat,
        );
        plot.position.set(dx, 0.3, dz);
        plot.receiveShadow = true;
        plot.userData = { monthIdx, day, stage };
        group.add(plot);
        dayHitTargets.push(plot);

        if (stage !== "bare_soil") {
          const plant = new THREE.Group();
          plant.position.set(dx, 0.36, dz);

          if (stage === "sprout") {
            const stem = new THREE.Mesh(cubeUnit, stemMat);
            stem.scale.set(0.08, 0.18, 0.08);
            stem.position.y = 0.09;
            const l1 = new THREE.Mesh(cubeUnit, sproutMat);
            l1.scale.set(0.14, 0.07, 0.09);
            l1.position.set(-0.09, 0.18, 0);
            const l2 = new THREE.Mesh(cubeUnit, sproutMat);
            l2.scale.set(0.14, 0.07, 0.09);
            l2.position.set(0.09, 0.18, 0);
            plant.add(stem, l1, l2);
          } else if (stage === "leafy") {
            const b1 = new THREE.Mesh(cubeUnit, leafyMat);
            b1.scale.set(0.32, 0.16, 0.32);
            b1.position.y = 0.08;
            b1.castShadow = true;
            const b2 = new THREE.Mesh(cubeUnit, sproutMat);
            b2.scale.set(0.22, 0.16, 0.22);
            b2.position.y = 0.22;
            b2.castShadow = true;
            plant.add(b1, b2);
          } else if (stage === "budding") {
            const stem = new THREE.Mesh(cubeUnit, stemMat);
            stem.scale.set(0.09, 0.32, 0.09);
            stem.position.y = 0.16;
            const bud = new THREE.Mesh(cubeUnit, budMat);
            bud.scale.set(0.18, 0.18, 0.18);
            bud.position.y = 0.38;
            bud.castShadow = true;
            plant.add(stem, bud);
          } else if (stage === "bloom") {
            const stem = new THREE.Mesh(cubeUnit, stemMat);
            stem.scale.set(0.09, 0.34, 0.09);
            stem.position.y = 0.17;
            const core = new THREE.Mesh(cubeUnit, bloomCenterMat);
            core.scale.set(0.12, 0.1, 0.12);
            core.position.y = 0.38;
            [[-0.12, 0], [0.12, 0], [0, -0.12], [0, 0.12]].forEach(([px, pz]) => {
              const p = new THREE.Mesh(cubeUnit, bloomMat);
              p.scale.set(0.12, 0.1, 0.12);
              p.position.set(px, 0.37, pz);
              p.castShadow = true;
              plant.add(p);
            });
            plant.add(stem, core);
          } else {
            const stem = new THREE.Mesh(cubeUnit, stemMat);
            stem.scale.set(0.1, 0.42, 0.1);
            stem.position.y = 0.21;
            const core = new THREE.Mesh(cubeUnit, goldMat);
            core.scale.set(0.24, 0.22, 0.24);
            core.position.y = 0.48;
            core.castShadow = true;
            [[-0.16, 0], [0.16, 0], [0, -0.16], [0, 0.16]].forEach(([px, pz]) => {
              const p = new THREE.Mesh(cubeUnit, goldMat);
              p.scale.set(0.14, 0.12, 0.14);
              p.position.set(px, 0.48, pz);
              plant.add(p);
            });
            plant.add(stem, core);
            for (let s = 0; s < 2; s += 1) {
              const sp = new THREE.Mesh(cubeUnit, goldMat);
              sp.scale.setScalar(0.06);
              scene.add(sp);
              milestoneSparkles.push({
                mesh: sp,
                center: new THREE.Vector3(center.x + dx, 0.88, center.z + dz),
                phase: s * Math.PI + dIdx,
              });
            }
          }

          plant.scale.setScalar(0);
          plant.userData = { monthIdx, day, stage };
          group.add(plant);
          voxelPlants.push({
            mesh: plant,
            phase: monthIdx * 0.65 + dIdx * 0.3,
            delayMs: monthIdx * 55 + dIdx * 10,
          });
        }
      });
    });

    // Weather / firefly particles
    const pCount = 140;
    const pPositions = new Float32Array(pCount * 3);
    for (let i = 0; i < pCount; i += 1) {
      pPositions[i * 3] = (voxelRand(i * 1.1) - 0.5) * 34;
      pPositions[i * 3 + 1] = voxelRand(i * 2.2) * 14;
      pPositions[i * 3 + 2] = (voxelRand(i * 3.3) - 0.5) * 26;
    }
    const pGeo = track(new THREE.BufferGeometry());
    pGeo.setAttribute("position", new THREE.BufferAttribute(pPositions, 3));
    const pMat = track(new THREE.PointsMaterial({ color: 0xffffff, size: 0.2, transparent: true, opacity: 0.72 }));
    const particles = new THREE.Points(pGeo, pMat);
    scene.add(particles);

    // Free Explore input state (no pointer-lock trap!)
    const keysPressed = new Set<string>();
    let exploreYaw = 0;
    let explorePitch = -0.22;
    let looking = false;
    let lastLookX = 0;
    let lastLookY = 0;

    const onKeyDown = (e: KeyboardEvent) => {
      if (interactionDisabledRef.current) return;
      const target = e.target as HTMLElement | null;
      if (target?.tagName === "INPUT" || target?.tagName === "TEXTAREA" || target?.isContentEditable) return;
      keysPressed.add(e.key.toLowerCase());
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysPressed.delete(e.key.toLowerCase());
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);

    // Pointer hover + drag vs click
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;
    let pointerStartedOnCanvas = false;

    const updatePointer = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      return rect;
    };

    const onMove = (ev: PointerEvent) => {
      if (interactionDisabledRef.current) {
        hoverBox.visible = false;
        setHovered(null);
        return;
      }

      if (exploreRef.current && looking) {
        const dx = ev.clientX - lastLookX;
        const dy = ev.clientY - lastLookY;
        lastLookX = ev.clientX;
        lastLookY = ev.clientY;
        exploreYaw -= dx * 0.004;
        explorePitch = Math.max(-1.1, Math.min(0.65, explorePitch - dy * 0.004));
        return;
      }

      const rect = updatePointer(ev);
      raycaster.setFromCamera(pointer, camera);

      const dayHits = raycaster.intersectObjects(dayHitTargets, false);
      if (dayHits.length > 0) {
        const hit = dayHits[0]!.object;
        const { day, stage } = hit.userData as { day: GardenDayCell; stage: Growth3DStage };
        const wp = new THREE.Vector3();
        hit.getWorldPosition(wp);
        hoverBox.position.copy(wp);
        hoverBox.visible = true;
        setHovered({
          x: ev.clientX - rect.left,
          y: ev.clientY - rect.top,
          containerWidth: rect.width,
          day,
          stage,
        });
        renderer.domElement.style.cursor = "pointer";
        return;
      }

      hoverBox.visible = false;
      setHovered(null);
      if (exploreRef.current) {
        renderer.domElement.style.cursor = looking ? "grabbing" : "grab";
      } else {
        const monthHits = raycaster.intersectObjects(monthHitTargets, false);
        renderer.domElement.style.cursor = monthHits.length > 0 ? "pointer" : "grab";
      }
    };

    const onPointerDown = (ev: PointerEvent) => {
      if (interactionDisabledRef.current) {
        pointerStartedOnCanvas = false;
        return;
      }
      pointerStartedOnCanvas = ev.target === renderer.domElement;
      downX = ev.clientX;
      downY = ev.clientY;
      if (exploreRef.current) {
        looking = true;
        lastLookX = ev.clientX;
        lastLookY = ev.clientY;
      }
    };

    const onWindowPointerUp = () => {
      looking = false;
    };

    const onCanvasPointerUp = (ev: PointerEvent) => {
      looking = false;
      if (!pointerStartedOnCanvas || interactionDisabledRef.current) {
        pointerStartedOnCanvas = false;
        return;
      }
      pointerStartedOnCanvas = false;
      if (Math.hypot(ev.clientX - downX, ev.clientY - downY) > 6) return;
      updatePointer(ev);
      raycaster.setFromCamera(pointer, camera);

      if (selectedMonthRef.current !== null || exploreRef.current) {
        const dayHits = raycaster.intersectObjects(dayHitTargets, false);
        if (dayHits.length > 0) {
          const { day, monthIdx } = dayHits[0]!.object.userData as {
            day: GardenDayCell;
            monthIdx: number;
          };
          if (exploreRef.current || monthIdx === selectedMonthRef.current) {
            onSelectDayRef.current(day);
            return;
          }
        }
      }

      if (!exploreRef.current) {
        const selfieHits = raycaster.intersectObjects(sanctuary.selfieHitTargets, false);
        if (selfieHits.length > 0) {
          desiredPosRef.current.copy(SELFIE_CAM_POS);
          desiredTargetRef.current.copy(SELFIE_CAM_TARGET);
          isAnimatingCamRef.current = true;
          return;
        }
        const monthHits = raycaster.intersectObjects(monthHitTargets, false);
        if (monthHits.length > 0) {
          const { monthIdx } = monthHits[0]!.object.userData as { monthIdx: number };
          onSelectMonthRef.current(monthIdx);
        }
      }
    };

    renderer.domElement.addEventListener("pointermove", onMove);
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointerup", onCanvasPointerUp);
    window.addEventListener("pointerup", onWindowPointerUp);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    window.addEventListener("resize", onResize);
    const resizeObserver =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(onResize) : null;
    resizeObserver?.observe(container);

    // Animation loop
    popReplayAtRef.current = performance.now();
    let lastNow = performance.now();
    let lastHandledZoomSeq = 0;
    let rafId = 0;
    const forwardVec = new THREE.Vector3();
    const rightVec = new THREE.Vector3();
    const upVec = new THREE.Vector3(0, 1, 0);
    const euler = new THREE.Euler(0, 0, 0, "YXZ");

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) * 0.001));
      lastNow = now;
      const sec = now * 0.001;

      const light = getLightingPreset(timeRef.current, weatherRef.current);
      if (scene.background instanceof THREE.Color) scene.background.setHex(light.bg);
      if (scene.fog instanceof THREE.Fog) scene.fog.color.setHex(light.fogColor);
      ambient.color.setHex(light.ambientColor);
      ambient.intensity = light.ambientIntensity;
      sun.color.setHex(light.sunColor);
      sun.intensity = light.sunIntensity;
      sun.position.set(...light.sunPos);
      hemi.color.setHex(light.hemiSky);
      hemi.groundColor.setHex(light.hemiGround);
      hemi.intensity = light.hemiIntensity;
      cloudMat.color.setHex(light.cloudColor);

      const wetSoil =
        weatherRef.current === "rain_sun" ||
        weatherRef.current === "storm" ||
        wateringRef.current;
      bedSoilMat.map = wetSoil ? tex.farmlandWet : tex.farmlandDry;
      bedSoilMat.roughness = wetSoil ? 0.58 : 0.94;

      // Massive cliffside waterfall, rotating waterwheel, grazing sheep, lanterns
      const breeze = weatherRef.current === "storm" ? 0.1 : 0.04;
      sanctuary.update(sec, dt, light.lanternIntensity, breeze);
      tex.water.offset.x = (tex.water.offset.x - dt * 0.08) % 1;
      for (const lp of lilyPads) {
        lp.mesh.position.y = lp.baseY + Math.sin(sec * 1.6 + lp.phase) * 0.015;
      }

      for (const pl of lanternLights) pl.intensity = light.lanternIntensity;
      for (const cm of lanternCores) cm.emissiveIntensity = light.lanternIntensity > 0 ? 1.9 : 0.16;

      if (weatherRef.current === "storm" && Math.random() < 0.004) flashLight.intensity = 6;
      else flashLight.intensity *= 0.85;

      for (const cl of clouds) {
        cl.mesh.position.x += cl.speed * dt;
        if (cl.mesh.position.x > 34) cl.mesh.position.x = -34;
      }

      // Bonemeal pop-in growth + breeze sway
      const elapsedSincePop = now - popReplayAtRef.current;
      for (const vp of voxelPlants) {
        const p = Math.max(0, Math.min(1, (elapsedSincePop - vp.delayMs) / 480));
        vp.mesh.scale.setScalar(evalBonemealPopScale(p));
        vp.mesh.rotation.z = Math.sin(sec * 1.5 + vp.phase) * breeze;
      }
      for (const tr of swayTrees) tr.group.rotation.z = Math.sin(sec * 0.75 + tr.phase) * (breeze * 0.35);

      for (const sp of milestoneSparkles) {
        const a = sec * 1.8 + sp.phase;
        sp.mesh.position.set(
          sp.center.x + Math.cos(a) * 0.32,
          sp.center.y + Math.sin(a * 1.5) * 0.12,
          sp.center.z + Math.sin(a) * 0.32,
        );
      }

      // Roaming villagers walk cycle + waypoint AI
      for (const v of villagers) {
        if (v.pauseRemaining > 0) {
          v.pauseRemaining -= dt;
          v.walkPhase += dt;
          const idle = evalWalkSwing(v.walkPhase, false);
          v.armL.rotation.x = 0;
          v.armR.rotation.x = 0;
          v.legL.rotation.x = 0;
          v.legR.rotation.x = 0;
          v.head.rotation.x = idle.headNod;
          continue;
        }
        const wp = v.path[v.targetIdx]!;
        const dx = wp.x - v.group.position.x;
        const dz = wp.z - v.group.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.08) {
          v.pauseRemaining = wp.pauseSec ?? 0;
          v.targetIdx = (v.targetIdx + 1) % v.path.length;
        } else {
          const step = Math.min(dist, v.speed * dt);
          v.group.position.x += (dx / dist) * step;
          v.group.position.z += (dz / dist) * step;
          v.group.position.y += (wp.y - v.group.position.y) * Math.min(1, dt * 6);
          v.group.rotation.y = Math.atan2(dx, dz);
          v.walkPhase += dt;
          const swing = evalWalkSwing(v.walkPhase, true);
          v.legL.rotation.x = swing.limbAngle;
          v.legR.rotation.x = -swing.limbAngle;
          v.armL.rotation.x = -swing.limbAngle * 0.7;
          v.armR.rotation.x = swing.limbAngle * 0.7;
          v.head.rotation.x = 0;
        }
      }

      // Fluttering butterflies during sunny daytime
      const showButterflies =
        (weatherRef.current === "sunny" || weatherRef.current === "mist") &&
        (timeRef.current === "morning" || timeRef.current === "afternoon");
      for (const bf of butterflies) {
        bf.group.visible = showButterflies;
        if (!showButterflies) continue;
        const a = sec * 0.9 + bf.phase;
        bf.group.position.set(
          bf.center.x + Math.sin(a) * 1.4,
          bf.center.y + Math.sin(a * 2.2) * 0.3,
          bf.center.z + Math.cos(a) * 1.1,
        );
        const flap = Math.sin(sec * 18 + bf.phase) * 0.6;
        bf.wingL.rotation.z = flap;
        bf.wingR.rotation.z = -flap;
      }

      // Weather particles
      const posAttr = pGeo.getAttribute("position") as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const showRain =
        weatherRef.current === "rain_sun" ||
        weatherRef.current === "storm" ||
        wateringRef.current;
      const showSnow = weatherRef.current === "snow";
      const showFireflies =
        !showRain &&
        !showSnow &&
        (timeRef.current === "night" || timeRef.current === "dusk");

      particles.visible = showRain || showSnow || showFireflies;
      if (particles.visible) {
        pMat.color.setHex(showFireflies ? 0xffdf70 : showSnow ? 0xffffff : 0x9ad3f0);
        pMat.size = showFireflies ? 0.24 : showSnow ? 0.2 : 0.14;
        pMat.opacity = showFireflies ? 0.8 : 0.65;
        for (let i = 0; i < pCount; i += 1) {
          if (showFireflies) {
            arr[i * 3 + 1] = 0.8 + Math.sin(sec * 1.5 + i) * 0.55 + (i % 3) * 0.35;
          } else {
            arr[i * 3 + 1] -= showSnow ? 0.035 : 0.25;
            if (arr[i * 3 + 1] < 0) arr[i * 3 + 1] = 13;
          }
        }
        posAttr.needsUpdate = true;
      }

      // Camera handling: Free Explore vs Overview Orbit
      if (exploreRef.current) {
        controls.enabled = false;
        if (enterExploreRef.current) {
          enterExploreRef.current = false;
          camera.position.set(0, 2.2, 10.2);
          exploreYaw = 0;
          explorePitch = -0.14;
        }
        euler.set(explorePitch, exploreYaw, 0, "YXZ");
        camera.quaternion.setFromEuler(euler);

        const moveSpeed = keysPressed.has("shift") ? 7.8 : 4.5;
        camera.getWorldDirection(forwardVec);
        forwardVec.y = 0;
        forwardVec.normalize();
        rightVec.crossVectors(forwardVec, upVec).normalize();

        if (keysPressed.has("w") || keysPressed.has("arrowup")) {
          camera.position.addScaledVector(forwardVec, moveSpeed * dt);
        }
        if (keysPressed.has("s") || keysPressed.has("arrowdown")) {
          camera.position.addScaledVector(forwardVec, -moveSpeed * dt);
        }
        if (keysPressed.has("a") || keysPressed.has("arrowleft")) {
          camera.position.addScaledVector(rightVec, -moveSpeed * dt);
        }
        if (keysPressed.has("d") || keysPressed.has("arrowright")) {
          camera.position.addScaledVector(rightVec, moveSpeed * dt);
        }
        if (keysPressed.has("e")) camera.position.y += moveSpeed * 0.7 * dt;
        if (keysPressed.has("q")) camera.position.y -= moveSpeed * 0.7 * dt;

        const clamped = clampExplorePosition(
          camera.position.x,
          camera.position.y,
          camera.position.z,
        );
        camera.position.set(clamped.x, clamped.y, clamped.z);
      } else {
        controls.enabled = true;
        if (pendingZoomRef.current.seq !== lastHandledZoomSeq) {
          lastHandledZoomSeq = pendingZoomRef.current.seq;
          isAnimatingCamRef.current = false;
          const dir = new THREE.Vector3().subVectors(camera.position, controls.target);
          const factor = pendingZoomRef.current.delta < 0 ? 0.8 : 1.25;
          dir.setLength(Math.max(6, Math.min(58, dir.length() * factor)));
          camera.position.copy(controls.target).add(dir);
        }

        if (cameraModeRef.current === "flythrough" && selectedMonthRef.current === null) {
          const angle = sec * 0.1;
          camera.position.set(Math.sin(angle) * 23, 16.5, Math.cos(angle) * 23);
          controls.target.set(0, 0.2, 0.2);
        } else if (isAnimatingCamRef.current) {
          camera.position.lerp(desiredPosRef.current, 0.08);
          controls.target.lerp(desiredTargetRef.current, 0.08);
          if (
            camera.position.distanceTo(desiredPosRef.current) < 0.05 &&
            controls.target.distanceTo(desiredTargetRef.current) < 0.05
          ) {
            isAnimatingCamRef.current = false;
          }
        }
        controls.update();
      }

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", onResize);
      resizeObserver?.disconnect();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("pointerup", onWindowPointerUp);
      renderer.domElement.removeEventListener("pointermove", onMove);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onCanvasPointerUp);
      controls.dispose();
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [beds, today]);

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden">
      {hovered && !interactionDisabled ? (
        <div
          className="pointer-events-none absolute z-30 rounded-xl border border-[var(--glass-border)] bg-[var(--card)]/92 px-3 py-2 text-xs text-[var(--ink)] shadow-lg backdrop-blur-md"
          style={{
            left: Math.min(hovered.x + 14, Math.max(12, hovered.containerWidth - 210)),
            top: Math.max(12, hovered.y - 54),
          }}
        >
          <p className="font-semibold tabular-nums">
            {hovered.day.localDate} · {hovered.day.percentage ?? 0}%
          </p>
          <p className="text-[11px] text-[var(--muted)]">
            {hovered.day.done}/{hovered.day.planned} done · {getGrowthStatusLabel(hovered.stage)}
          </p>
        </div>
      ) : null}
    </div>
  );
}
