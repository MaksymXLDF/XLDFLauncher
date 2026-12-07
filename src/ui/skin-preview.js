'use strict';

function drawSkin(canvas, skin, image, back = false) {
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = false;
  if (!image || !skin) {
    ctx.fillStyle = '#4e4169';
    ctx.fillRect(6, 0, 8, 8);
    ctx.fillRect(2, 8, 16, 12);
    ctx.fillStyle = '#423655';
    ctx.fillRect(6, 20, 8, 12);
    return;
  }
  const arm = skin.model === 'slim' ? 3 : 4;
  const legacy = skin.height === 32;
  const face = (x, y, width, height, depth, dx, dy, mirror = false) => {
    const sx = x + (back ? depth * 2 + width : depth);
    ctx.save();
    if (mirror) {
      ctx.translate(dx + width, dy);
      ctx.scale(-1, 1);
      ctx.drawImage(image, sx, y + depth, width, height, 0, 0, width, height);
    } else {
      ctx.drawImage(image, sx, y + depth, width, height, dx, dy, width, height);
    }
    ctx.restore();
  };
  const rightArm = back ? 14 : 6 - arm;
  const leftArm = back ? 6 - arm : 14;
  const rightLeg = back ? 10 : 6;
  const leftLeg = back ? 6 : 10;
  face(0, 0, 8, 8, 8, 6, 0);
  face(16, 16, 8, 12, 4, 6, 8);
  face(40, 16, arm, 12, 4, rightArm, 8);
  face(0, 16, 4, 12, 4, rightLeg, 20);
  face(legacy ? 40 : 32, legacy ? 16 : 48, arm, 12, 4, leftArm, 8, legacy);
  face(legacy ? 0 : 16, legacy ? 16 : 48, 4, 12, 4, leftLeg, 20, legacy);
  face(32, 0, 8, 8, 8, 6, 0);
  if (legacy) return;
  face(16, 32, 8, 12, 4, 6, 8);
  face(40, 32, arm, 12, 4, rightArm, 8);
  face(48, 48, arm, 12, 4, leftArm, 8);
  face(0, 32, 4, 12, 4, rightLeg, 20);
  face(0, 48, 4, 12, 4, leftLeg, 20);
}

function loadSkinImage(skin) {
  const image = new Image();
  image.src = 'data:image/png;base64,' + skin.png;
  return image.decode().then(() => image);
}
