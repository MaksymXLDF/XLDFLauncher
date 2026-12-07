'use strict';

function drawSkin(canvas, skin, image) {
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
    const sx = x + depth;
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
  const rightArm = 6 - arm;
  const leftArm = 14;
  const rightLeg = 6;
  const leftLeg = 10;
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

function createSkinPreview(canvas) {
  const ctx = canvas.getContext('2d');
  const frame = ctx.createImageData(canvas.width, canvas.height);
  const depth = new Float32Array(canvas.width * canvas.height);
  const defaultYaw = 0.34;
  const defaultPitch = -0.12;
  let yaw = defaultYaw;
  let pitch = defaultPitch;
  let texture;
  let model;
  let pointer;
  let queued = false;

  function render() {
    queued = false;
    if (!model) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#4e4169';
      ctx.fillRect(90, 32, 48, 48);
      ctx.fillRect(66, 80, 96, 72);
      ctx.fillStyle = '#423655';
      ctx.fillRect(90, 152, 48, 72);
      return;
    }
    paintSkinModel(frame, depth, model, texture, yaw, pitch);
    ctx.putImageData(frame, 0, 0);
  }

  function redraw() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(render);
  }

  function reset() {
    yaw = defaultYaw;
    pitch = defaultPitch;
    redraw();
  }

  function setSkin(skin, image) {
    texture = undefined;
    model = undefined;
    if (image) {
      const sheet = document.createElement('canvas');
      sheet.width = 64;
      sheet.height = skin.height;
      const sheetContext = sheet.getContext('2d');
      sheetContext.drawImage(image, 0, 0);
      texture = sheetContext.getImageData(0, 0, sheet.width, sheet.height);
      model = skinModel(skin.model === 'slim', skin.height === 32);
    }
    canvas.classList.toggle('can-rotate', Boolean(model));
    canvas.tabIndex = model ? 0 : -1;
    redraw();
  }

  function rotate(horizontal, vertical) {
    yaw = (yaw + horizontal) % (2 * Math.PI);
    pitch = Math.max(-1.31, Math.min(1.31, pitch + vertical));
    redraw();
  }

  canvas.addEventListener('pointerdown', event => {
    if (!model || event.button !== 0 || pointer) return;
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(event.pointerId);
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
    canvas.classList.add('rotating');
  });
  canvas.addEventListener('pointermove', event => {
    if (!model || pointer?.id !== event.pointerId) return;
    rotate((event.clientX - pointer.x) * 0.018, (pointer.y - event.clientY) * 0.013);
    pointer.x = event.clientX;
    pointer.y = event.clientY;
  });
  function stop(event) {
    if (pointer?.id !== event.pointerId) return;
    pointer = undefined;
    canvas.classList.remove('rotating');
  }
  canvas.addEventListener('pointerup', stop);
  canvas.addEventListener('pointercancel', stop);
  canvas.addEventListener('lostpointercapture', stop);

  const arrows = { ArrowLeft: [-0.22, 0], ArrowRight: [0.22, 0], ArrowUp: [0, 0.17], ArrowDown: [0, -0.17] };
  canvas.addEventListener('keydown', event => {
    if (!model || (event.key !== 'Home' && !Object.hasOwn(arrows, event.key))) return;
    event.preventDefault();
    if (event.key === 'Home') reset();
    else rotate(...arrows[event.key]);
  });

  redraw();
  return { setSkin, reset };
}
