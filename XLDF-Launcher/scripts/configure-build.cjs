'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { validClientId } = require('../src/account.cjs');

const clientId = (process.env.XLDF_MSA_CLIENT_ID || '').trim();
if (clientId && !validClientId(clientId)) throw new Error('XLDF_MSA_CLIENT_ID must be a Microsoft application (client) ID.');
fs.writeFileSync(path.join(__dirname, '..', 'src', 'build-config.json'), JSON.stringify({ clientId }));
