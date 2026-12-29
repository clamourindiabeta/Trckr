import * as THREE from "three";

/** Deterministic PRNG so voxel textures & pop-in phases stay repeatable across renders. */
export function voxelRand(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

/**
 * Minecraft-style bonemeal pop-in scale curve: 0 -> 1.2 -> 1.0 over [0, 1].
 * Returns 1 once settled so steady-state rendering stays calm.
 */
export function evalBonemealPopScale(progress: number): number {
  if (progress <= 0) return 0;
  if (progress >= 1) return 1;
  if (progress < 0.65) {
    const t = progress / 0.65;
    return 1.2 * (1 - Math.pow(1 - t, 3));
  }
  const t = (progress - 0.65) / 0.35;
  return 1.2 - 0.2 * (t * t * (3 - 2 * t));
}

function finalizePixelTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  if (repeatX !== 1 || repeatY !== 1) {
    tex.repeat.set(repeatX, repeatY);
  }
  tex.needsUpdate = true;
  return tex;
}

function paintGrid(
  size: number,
  paintPixel: (x: number, y: number, r: number) => string,
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        ctx.fillStyle = paintPixel(x, y, voxelRand(x * 19.3 + y * 37.7 + 1.1));
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
  return canvas;
}

export function makeSignTexture(
  topLine: string,
  bottomLine: string,
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 112;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#5c3f28";
    ctx.fillRect(0, 0, 320, 112);
    ctx.strokeStyle = "#3a2515";
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 312, 104);
    ctx.fillStyle = "#f9edd2";
    ctx.font = "bold 28px Georgia, serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(topLine, 160, 40);
    ctx.fillStyle = "#e8c87a";
    ctx.font = "bold 19px monospace";
    ctx.fillText(bottomLine, 160, 76);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface VoxelTexturePack {
  grassTop: THREE.CanvasTexture;
  grassSide: THREE.CanvasTexture;
  slateStrata: THREE.CanvasTexture;
  farmlandDry: THREE.CanvasTexture;
  farmlandWet: THREE.CanvasTexture;
  oakTimber: THREE.CanvasTexture;
  cobblestone: THREE.CanvasTexture;
  water: THREE.CanvasTexture;
  turquoiseWater: THREE.CanvasTexture;
  stripedAwning: THREE.CanvasTexture;
  dispose: () => void;
}

export function createVoxelTexturePack(): VoxelTexturePack {
  // 16×16 soft mossy grass top
  const grassPalette = ["#699b4f", "#73a657", "#5e8f46", "#7cb05e", "#598641"];
  const grassTop = finalizePixelTexture(
    paintGrid(16, (_x, _y, r) => grassPalette[Math.floor(r * grassPalette.length)]!),
    28,
    28,
  );

  // 16×16 Minecraft grass_block side (mossy overhanging lip over textured warm earth)
  const earthPalette = ["#7d593c", "#6f4f35", "#8a6344", "#64462f"];
  const grassSide = finalizePixelTexture(
    paintGrid(16, (x, y, r) => {
      const lip = 3 + ((x * 7) % 3);
      if (y < lip) return grassPalette[Math.floor(r * grassPalette.length)]!;
      if (y === lip && r > 0.45) return "#4f7a3b";
      return earthPalette[Math.floor(r * earthPalette.length)]!;
    }),
  );

  // 16×16 muted slate/gray rocky cliff strata with tiny moss flecks
  const strataPalette = ["#87908c", "#747e7a", "#989e97", "#67706d"];
  const slateStrata = finalizePixelTexture(
    paintGrid(16, (_x, y, r) => {
      if (y % 5 === 0 && r > 0.35) return "#5d6663";
      if (r > 0.9) return "#6b8c58"; // subtle moss speck
      return strataPalette[Math.floor(r * strataPalette.length)]!;
    }),
  );

  // 16×16 tilled dry farmland
  const dryFurrows = ["#856244", "#7a583b", "#8f6c4c", "#705036"];
  const farmlandDry = finalizePixelTexture(
    paintGrid(16, (_x, y, r) => {
      if (y % 4 === 0) return "#63462f";
      return dryFurrows[Math.floor(r * dryFurrows.length)]!;
    }),
  );

  // 16×16 tilled wet dark farmland
  const wetFurrows = ["#4e3522", "#47301e", "#563b26", "#3f2a1a"];
  const farmlandWet = finalizePixelTexture(
    paintGrid(16, (_x, y, r) => {
      if (y % 4 === 0) return "#2f1e12";
      return wetFurrows[Math.floor(r * wetFurrows.length)]!;
    }),
  );

  // 16×16 oak / spruce timber planks
  const woodShades = ["#966e48", "#88623f", "#a17952", "#7c5838"];
  const oakTimber = finalizePixelTexture(
    paintGrid(16, (x, y, r) => {
      if (y === 0 || y === 8) return "#5e4128";
      if ((y < 8 && x === 12) || (y >= 8 && x === 4)) return "#6b4a2f";
      return woodShades[Math.floor(r * woodShades.length)]!;
    }),
    2,
    1,
  );

  // 16×16 cobblestone with subtle mossy patches
  const stoneShades = ["#929891", "#a1a7a0", "#828881", "#abaFA9"];
  const cobblestone = finalizePixelTexture(
    paintGrid(16, (x, y, r) => {
      if (x % 4 === 0 || y % 4 === 0) return "#697069";
      if (r > 0.85) return "#6d8c5b";
      return stoneShades[Math.floor(r * stoneShades.length)]!;
    }),
  );

  // 16×16 translucent pixel water for streams & falls
  const waterShades = ["#45a9c9", "#52b6d6", "#3c9cbd", "#6bc8e0"];
  const water = finalizePixelTexture(
    paintGrid(16, (_x, _y, r) => waterShades[Math.floor(r * waterShades.length)]!),
    10,
    1,
  );

  // 16×16 deep turquoise splash basin water
  const turqShades = ["#2a9fb5", "#35b4c7", "#238ca1", "#4ecbd9"];
  const turquoiseWater = finalizePixelTexture(
    paintGrid(16, (_x, _y, r) => turqShades[Math.floor(r * turqShades.length)]!),
    2,
    2,
  );

  // 16×16 striped market stall awning (sage-terracotta & warm cream)
  const stripedAwning = finalizePixelTexture(
    paintGrid(16, (x, _y, r) => {
      const isStripe = Math.floor(x / 4) % 2 === 0;
      if (isStripe) return r > 0.7 ? "#d9775e" : "#cc6952";
      return r > 0.7 ? "#f9f1e1" : "#efe5cf";
    }),
  );

  return {
    grassTop,
    grassSide,
    slateStrata,
    farmlandDry,
    farmlandWet,
    oakTimber,
    cobblestone,
    water,
    turquoiseWater,
    stripedAwning,
    dispose: () => {
      grassTop.dispose();
      grassSide.dispose();
      slateStrata.dispose();
      farmlandDry.dispose();
      farmlandWet.dispose();
      oakTimber.dispose();
      cobblestone.dispose();
      water.dispose();
      turquoiseWater.dispose();
      stripedAwning.dispose();
    },
  };
}
