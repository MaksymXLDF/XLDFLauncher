'use strict';

function skinModel(slim, legacy) {
  const arm = slim && !legacy ? 3 : 4;
  const parts = [
    { position: [-4, -16, -4], size: [8, 8, 8], base: [0, 0], overlay: [32, 0] },
    { position: [-4, -8, -2], size: [8, 12, 4], base: [16, 16], overlay: [16, 32] },
    { position: [-4 - arm, -8, -2], size: [arm, 12, 4], base: [40, 16], overlay: [40, 32] },
    { position: [4, -8, -2], size: [arm, 12, 4], base: legacy ? [40, 16] : [32, 48], overlay: [48, 48], mirror: legacy },
    { position: [-4, 4, -2], size: [4, 12, 4], base: [0, 16], overlay: [0, 32] },
    { position: [0, 4, -2], size: [4, 12, 4], base: legacy ? [0, 16] : [16, 48], overlay: [0, 48], mirror: legacy }
  ];
  const faces = parts.flatMap(part => skinBox(part, 0, part.base, part.mirror));
  for (const [index, part] of parts.entries()) {
    if (index === 0 || !legacy) faces.push(...skinBox(part, index === 0 ? 0.5 : 0.25, part.overlay));
  }
  return faces;
}

function skinBox({ position, size }, padding, uv, mirror = false) {
  const [x, y, z] = position;
  const [width, height, depth] = size;
  const [u, v] = uv;
  const left = x - padding, right = x + width + padding;
  const top = y - padding, bottom = y + height + padding;
  const back = z - padding, front = z + depth + padding;
  const side = u + depth + width;
  const face = (origin, across, down, texture, shade) =>
    ({ origin, across, down, texture, shade, mirror, overlay: padding > 0 });

  // Each face starts at its top left corner as seen from outside the model.
  return [
    face([left, top, front], [right, top, front], [left, bottom, front], [u + depth, v + depth, width, height], 1),
    face([right, top, back], [left, top, back], [right, bottom, back], [side + depth, v + depth, width, height], 0.92),
    face([left, top, back], [left, top, front], [left, bottom, back], [mirror ? side : u, v + depth, depth, height], 0.78),
    face([right, top, front], [right, top, back], [right, bottom, front], [mirror ? u : side, v + depth, depth, height], 0.84),
    face([left, top, back], [right, top, back], [left, top, front], [u + depth, v, width, depth], 1.05),
    face([left, bottom, front], [right, bottom, front], [left, bottom, back], [side, v, width, depth], 0.68)
  ];
}

function paintSkinModel(target, depthBuffer, model, texture, yaw, pitch) {
  const { width, height, data } = target;
  data.fill(0);
  depthBuffer.fill(-Infinity);
  const scale = Math.min(width / 23, height / 38);
  const sinYaw = Math.sin(yaw), cosYaw = Math.cos(yaw);
  const sinPitch = Math.sin(pitch), cosPitch = Math.cos(pitch);
  const project = ([x, y, z]) => {
    const rotatedZ = z * cosYaw - x * sinYaw;
    return [
      width / 2 + (x * cosYaw + z * sinYaw) * scale,
      height / 2 + (y * cosPitch - rotatedZ * sinPitch) * scale,
      y * sinPitch + rotatedZ * cosPitch
    ];
  };
  for (const face of model) paintSkinFace(target, depthBuffer, texture, face, project);
}

function paintSkinFace(target, depthBuffer, texture, face, project) {
  const [x, y, z] = project(face.origin);
  const across = project(face.across);
  const down = project(face.down);
  const ax = across[0] - x, ay = across[1] - y, az = across[2] - z;
  const bx = down[0] - x, by = down[1] - y, bz = down[2] - z;
  const area = ax * by - ay * bx;
  if (area <= 0.0001) return;
  const { width, height, data } = target;
  const xStart = Math.max(0, Math.floor(Math.min(x, x + ax, x + bx, x + ax + bx)));
  const yStart = Math.max(0, Math.floor(Math.min(y, y + ay, y + by, y + ay + by)));
  const xEnd = Math.min(width, Math.ceil(Math.max(x, x + ax, x + bx, x + ax + bx)));
  const yEnd = Math.min(height, Math.ceil(Math.max(y, y + ay, y + by, y + ay + by)));
  const [sx, sy, tw, th] = face.texture;
  const ux = by / area, uy = -bx / area;
  const vx = -ay / area, vy = ax / area;

  for (let py = yStart; py < yEnd; py++) {
    let u = (xStart + 0.5 - x) * ux + (py + 0.5 - y) * uy;
    let v = (xStart + 0.5 - x) * vx + (py + 0.5 - y) * vy;
    for (let px = xStart; px < xEnd; px++, u += ux, v += vx) {
      if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
      const pixel = py * width + px;
      const depth = z + u * az + v * bz;
      if (depth <= depthBuffer[pixel]) continue;
      const column = Math.floor(u * tw);
      const tx = sx + (face.mirror ? tw - column - 1 : column);
      const ty = sy + Math.floor(v * th);
      const from = (ty * texture.width + tx) * 4;
      // The game renders the base skin as opaque and uses alpha for clothing layers.
      const opacity = face.overlay ? texture.data[from + 3] / 255 : 1;
      if (opacity === 0) continue;
      const to = pixel * 4;
      const behind = data[to + 3] / 255 * (1 - opacity);
      const alpha = opacity + behind;
      for (let channel = 0; channel < 3; channel++) {
        data[to + channel] = (texture.data[from + channel] * face.shade * opacity + data[to + channel] * behind) / alpha;
      }
      data[to + 3] = alpha * 255;
      depthBuffer[pixel] = depth;
    }
  }
}

if (typeof module === 'object') module.exports = { skinModel, paintSkinModel };
