// CI note: software renderers skip bump/anisotropy (see main.js guards),
// so these textures stay cheap in headless browser QA.
// Procedural surface textures: the world shipped with zero textures, so
// every surface was one flat colour — the other half of the "low quality"
// read. These are generated on a canvas at boot (no downloads, no assets),
// near-white grayscale so each material's own colour still sets the palette,
// with deterministic grain/brick courses for graphic-novel breakup.

function seeded(seed) {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function makeSurfaceTexture(THREE, { kind = 'grain', repeat = [8, 8], anisotropy = 4, seed = 7 } = {}) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const rand = seeded(seed);
  ctx.fillStyle = '#d8d8d8';
  ctx.fillRect(0, 0, size, size);

  if (kind === 'brick') {
    const rowH = 16;
    const brickW = 42;
    for (let y = 0; y < size; y += rowH) {
      const offset = (y / rowH) % 2 ? brickW / 2 : 0;
      for (let x = -brickW; x < size + brickW; x += brickW) {
        const v = 185 + Math.floor(rand() * 55);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(x + offset + 1, y + 1, brickW - 2, rowH - 2);
      }
    }
    ctx.fillStyle = 'rgba(70,70,70,0.55)';
    for (let y = 0; y <= size; y += rowH) ctx.fillRect(0, y, size, 2);
  } else if (kind === 'concrete') {
    for (let i = 0; i < 26; i++) {
      const v = 165 + Math.floor(rand() * 70);
      ctx.fillStyle = `rgba(${v},${v},${v},0.5)`;
      ctx.beginPath();
      ctx.ellipse(rand() * size, rand() * size, 18 + rand() * 55, 10 + rand() * 34, rand() * 3, 0, 7);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(80,80,80,0.5)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, size - 2, size - 2);
  }

  // Grain over everything: breaks flat colour at glancing angles.
  const flecks = kind === 'snow' ? 2600 : 5200;
  for (let i = 0; i < flecks; i++) {
    const v = 120 + Math.floor(rand() * 135);
    ctx.fillStyle = `rgba(${v},${v},${v},${(kind === 'snow' ? 0.07 : 0.16) + rand() * (kind === 'snow' ? 0.14 : 0.3)})`;
    ctx.fillRect(rand() * size, rand() * size, 1 + rand() * 2, 1 + rand() * 2);
  }
  if (kind === 'asphalt') {
    for (let i = 0; i < 14; i++) {
      ctx.fillStyle = `rgba(60,60,60,${0.1 + rand() * 0.16})`;
      ctx.beginPath();
      ctx.ellipse(rand() * size, rand() * size, 12 + rand() * 42, 6 + rand() * 20, rand() * 3, 0, 7);
      ctx.fill();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat[0], repeat[1]);
  texture.anisotropy = anisotropy;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
