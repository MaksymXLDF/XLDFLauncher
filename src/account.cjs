'use strict';

const { createHash } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { jsonRequest, requestSignal } = require('./files.cjs');

const OAUTH = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/';
const SCOPE = 'XboxLive.signin offline_access';
const LOGIN_URL = 'https://www.microsoft.com/link';
function localProfile(name) {
  const uuid = createHash('md5').update('OfflinePlayer:' + name, 'utf8').digest();
  uuid[6] = (uuid[6] & 0x0f) | 0x30;
  uuid[8] = (uuid[8] & 0x3f) | 0x80;
  return { id: uuid.toString('hex'), name, accessToken: '0', userType: 'legacy' };
}

function validClientId(id) {
  return typeof id === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id);
}

async function form(endpoint, data, signal) {
  const response = await fetch(OAUTH + endpoint, {
    method: 'POST',
    body: new URLSearchParams(data),
    signal: requestSignal(signal, 25_000)
  });
  const body = await response.json();
  if (response.ok) return body;
  const error = new Error('Microsoft could not verify the sign-in. Check the app registration or try signing in again.');
  error.oauthCode = body.error;
  throw error;
}

function xbox(url, data, signal) {
  return jsonRequest(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(data),
    signal
  });
}

async function exchange(microsoft, signal) {
  if (typeof microsoft.access_token !== 'string') throw new Error('Microsoft did not return a sign-in token.');
  const live = await xbox('https://user.auth.xboxlive.com/user/authenticate', {
    Properties: {
      AuthMethod: 'RPS',
      SiteName: 'user.auth.xboxlive.com',
      RpsTicket: 'd=' + microsoft.access_token
    },
    RelyingParty: 'http://auth.xboxlive.com',
    TokenType: 'JWT'
  }, signal);
  const xsts = await xbox('https://xsts.auth.xboxlive.com/xsts/authorize', {
    Properties: { SandboxId: 'RETAIL', UserTokens: [live.Token] },
    RelyingParty: 'rp://api.minecraftservices.com/',
    TokenType: 'JWT'
  }, signal).catch(error => {
    if (error.status === 401) throw new Error('Xbox denied sign-in. Check that your Xbox profile exists and its settings allow sign-in.');
    throw error;
  });
  const hash = xsts.DisplayClaims?.xui?.[0]?.uhs;
  if (!hash || !xsts.Token) throw new Error('Xbox did not return profile data.');
  const service = await xbox('https://api.minecraftservices.com/authentication/login_with_xbox', {
    identityToken: 'XBL3.0 x=' + hash + ';' + xsts.Token
  }, signal).catch(error => {
    if (error.status === 403) throw new Error('The XLDF client ID needs access to Minecraft Services.');
    throw error;
  });
  if (typeof service.access_token !== 'string') throw new Error('Minecraft Services did not return a game token.');
  const response = await jsonRequest('https://api.minecraftservices.com/minecraft/profile', {
    headers: { Authorization: 'Bearer ' + service.access_token }, signal
  }).catch(error => {
    if (error.status === 404) throw new Error('This account has no Minecraft Java Edition profile. Check your purchase and create a Minecraft profile.');
    throw error;
  });
  if (!/^[\da-f]{32}$/i.test(response.id) || !/^[a-z0-9_]{3,16}$/i.test(response.name)) {
    throw new Error('Received an invalid Minecraft profile.');
  }
  return {
    xuid: /^\d+$/.test(xsts.DisplayClaims?.xui?.[0]?.xid)
      ? xsts.DisplayClaims.xui[0].xid
      : '',
    id: response.id,
    name: response.name,
    accessToken: service.access_token,
    refreshToken: microsoft.refresh_token,
    expiresAt: Date.now() + (Number(service.expires_in) || 3600) * 1000
  };
}

async function signIn(clientId, onCode, signal) {
  const device = await form('devicecode', { client_id: clientId, scope: SCOPE }, signal);
  if (!device.user_code || !device.device_code) throw new Error('Microsoft did not return a sign-in code.');
  let interval = Math.max(5, Number(device.interval) || 5);
  const deadline = Date.now() + (Number(device.expires_in) || 900) * 1000;
  onCode({ code: device.user_code, expiresAt: deadline, url: LOGIN_URL });
  while (Date.now() < deadline) {
    await delay(interval * 1000, undefined, { signal });
    const microsoft = await form('token', {
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      client_id: clientId,
      device_code: device.device_code
    }, signal).catch(error => {
      if (error.oauthCode === 'authorization_pending') return null;
      if (error.oauthCode === 'slow_down') {
        interval += 5;
        return null;
      }
      if (error.oauthCode === 'authorization_declined') throw new Error('Microsoft sign-in was declined.');
      if (error.oauthCode === 'expired_token') throw new Error('The sign-in code has expired.');
      throw error;
    });
    if (microsoft) return exchange(microsoft, signal);
  }
  throw new Error('The sign-in code has expired.');
}

async function renew(clientId, account, signal) {
  if (account.accessToken && account.expiresAt > Date.now() + 120000) return account;
  if (!account.refreshToken) throw new Error('Sign in to Microsoft again.');
  const microsoft = await form('token', {
    grant_type: 'refresh_token',
    client_id: clientId,
    scope: SCOPE,
    refresh_token: account.refreshToken
  }, signal);
  const profile = await exchange(microsoft, signal);
  return { ...profile, refreshToken: profile.refreshToken || account.refreshToken };
}

module.exports = { validClientId, signIn, renew, localProfile, LOGIN_URL };
