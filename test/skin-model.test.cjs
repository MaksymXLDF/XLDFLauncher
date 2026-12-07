'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { paintSkinModel, skinModel } = require('../src/ui/skin-model.js');

function preview(slim, legacy) {
  const width = 228, height = 264;
  const target = { width, height, data: new Uint8ClampedArray(width * height * 4) };
  const depth = new Float32Array(width * height);
  const texture = { width: 64, data: new Uint8ClampedArray(64 * (legacy ? 32 : 64) * 4) };
  const model = skinModel(slim, legacy);
  return {
    target,
    draw: (yaw, pitch = 0) => paintSkinModel(target, depth, model, texture, yaw, pitch),
    paint(x, y, w, h, color) {
      for (let row = y; row < y + h; row++) {
        for (let column = x; column < x + w; column++) texture.data.set(color, (row * 64 + column) * 4);
      }
    },
    pixel(x, y) {
      const index = (y * width + x) * 4;
      return Array.from(target.data.subarray(index, index + 4));
    }
  };
}

for (const slim of [false, true]) {
  test(`both sleeves retain their rear UVs on the ${slim ? 'Slim' : 'Classic'} model`, () => {
    const render = preview(slim, false);
    const arm = slim ? 3 : 4;
    render.paint(48 + arm, 20, arm, 12, [255, 0, 0, 255]);
    render.paint(40 + arm, 52, arm, 12, [0, 255, 0, 255]);
    render.draw(Math.PI);
    assert.deepEqual(render.pixel(75, 103), [0, 235, 0, 255]);
    assert.deepEqual(render.pixel(153, 103), [235, 0, 0, 255]);
  });
}

test('legacy skins mirror both limbs, including their rear faces', () => {
  const render = preview(false, true);
  render.paint(52, 20, 2, 12, [255, 0, 0, 255]);
  render.paint(54, 20, 2, 12, [0, 255, 0, 255]);
  render.draw(Math.PI);
  assert.deepEqual(render.pixel(67, 103), [0, 235, 0, 255]);
  assert.deepEqual(render.pixel(161, 103), [0, 235, 0, 255]);
  assert.deepEqual(render.pixel(79, 103), [235, 0, 0, 255]);
  assert.deepEqual(render.pixel(149, 103), [235, 0, 0, 255]);
});

test('the model stays fully within the preview when rotated and tilted', () => {
  const render = preview(false, false);
  const { width, height } = render.target;
  for (const yaw of [0, Math.PI / 4, Math.PI / 2, Math.PI, 3 * Math.PI / 2]) {
    for (const pitch of [0, -1.31, 1.31]) {
      render.draw(yaw, pitch);
      assert.equal(render.pixel(width / 2, height / 2)[3], 255);
      for (let x = 0; x < width; x++) {
        assert.equal(render.pixel(x, 0)[3], 0);
        assert.equal(render.pixel(x, height - 1)[3], 0);
      }
      for (let y = 0; y < height; y++) {
        assert.equal(render.pixel(0, y)[3], 0);
        assert.equal(render.pixel(width - 1, y)[3], 0);
      }
    }
  }
});
