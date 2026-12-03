'use strict';

const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');

function buildBootstrap() {
  const root = path.join(__dirname, '..');
  const output = path.join(root, 'src', 'game-bootstrap');
  const source = path.join(root, 'java', 'bootstrap', 'TokenBootstrap.java');
  const name = process.platform === 'win32' ? 'javac.exe' : 'javac';
  const javac = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', name) : name;
  fs.mkdirSync(output, { recursive: true });
  try {
    execFileSync(javac, ['--release', '8', '-d', output, source], { stdio: 'inherit', windowsHide: true });
  } catch (error) {
    throw new Error('A JDK 21 installation is required to build the Minecraft login bootstrap.', { cause: error });
  }
}

if (require.main === module) {
  try {
    buildBootstrap();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
module.exports = { buildBootstrap };
