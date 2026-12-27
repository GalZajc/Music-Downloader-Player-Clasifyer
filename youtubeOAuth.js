const crypto = require('node:crypto');
const http = require('node:http');
const fs = require('node:fs/promises');

const SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';
const HOST = '127.0.0.1';
const CALLBACK = '/oauth2callback';
const API = 'https://www.googleapis.com/youtube/v3/';

function parseDesktopClient(data) {
    const client = data?.installed;
    if (!client || typeof client.client_id !== 'string' ||
        !/^[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(client.client_id) ||
        typeof client.client_secret !== 'string' || !client.client_secret) {
        throw new Error('Choose a Google OAuth client JSON for a Desktop app (not an API key, web client or token file).');
    }
    return { clientId: client.client_id, clientSecret: client.client_secret };
}

async function readDesktopClient(file) {
    const stat = await fs.stat(file);
    if (!stat.isFile() || stat.size > 64 * 1024) throw new Error('Choose a Google OAuth Desktop app JSON file.');
    const contents = await fs.readFile(file, 'utf8');
    let data;
    try {
        data = JSON.parse(contents.replace(/^\uFEFF/, ''));
    } catch {
        throw new Error('This is not a valid Google OAuth Desktop app JSON file.');
    }
    return parseDesktopClient(data);
}

function cancelled() {
    return Object.assign(new Error('Google sign-in canceled.'), { code: 'OAUTH_CANCELLED' });
}

function throwIfCancelled(signal) {
    if (signal?.aborted) throw cancelled();
}

async function requestJson(fetchImpl, url, options, signal, networkError) {
    throwIfCancelled(signal);
    const timeout = AbortSignal.timeout(30000);
    try {
        const response = await fetchImpl(url, {
            ...options, redirect: 'error',
            signal: signal ? AbortSignal.any([signal, timeout]) : timeout
        });
        return { status: response.status, ok: response.ok, body: await response.json() };
    } catch {
        throwIfCancelled(signal);
        throw new Error(timeout.aborted ? 'Google took too long to respond. Try again.' : networkError);
    }
}

async function authorizeDesktop(client, { openBrowser, signal, fetchImpl = globalThis.fetch, timeoutMs = 180000 }) {
    throwIfCancelled(signal);
    const state = crypto.randomBytes(32).toString('base64url');
    const verifier = crypto.randomBytes(48).toString('base64url');
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    let address;
    let timer;
    let rejectCode;
    let settled = false;

    const returnCode = new Promise((resolve, reject) => {
        rejectCode = reject;
        address = http.createServer((request, response) => {
            const reply = (status, message) => {
                response.writeHead(status, {
                    'Content-Type': 'text/plain; charset=utf-8',
                    'Cache-Control': 'no-store',
                    'Referrer-Policy': 'no-referrer',
                    'X-Content-Type-Options': 'nosniff',
                    'Connection': 'close'
                });
                response.end(message);
            };
            const port = address.address()?.port;
            if (request.method !== 'GET' || request.headers.host !== HOST + ':' + port ||
                !request.url?.startsWith(CALLBACK + '?')) {
                return reply(404, 'Not found.');
            }
            const query = new URLSearchParams(request.url.slice(CALLBACK.length + 1));
            const returnedState = query.get('state') || '';
            const stateBytes = Buffer.from(returnedState);
            const expected = Buffer.from(state);
            if (query.getAll('state').length !== 1 || stateBytes.length !== expected.length ||
                !crypto.timingSafeEqual(stateBytes, expected)) {
                return reply(400, 'This request did not match the sign-in. Return to the app.');
            }
            if (settled) return reply(409, 'This sign-in already finished. Return to the app.');
            if (query.has('error')) {
                settled = true;
                reply(200, 'Sign-in did not finish. You can close this tab and return to Music Player.');
                return reject(query.get('error') === 'access_denied' ? cancelled() :
                    new Error('Google did not authorize this sign-in. Check access to the OAuth project.'));
            }
            const code = query.get('code');
            if (!code || query.getAll('code').length !== 1) return reply(400, 'Missing authorization code.');
            settled = true;
            reply(200, 'Google sign-in returned to Music Player. You can close this tab.');
            resolve(code);
        });
    });
    // The listener or AbortSignal may reject while the browser is opening.
    void returnCode.catch(() => {});
    const onCancel = () => rejectCode(cancelled());
    signal?.addEventListener('abort', onCancel, { once: true });
    try {
        await new Promise((resolve, reject) => {
            address.once('error', reject);
            address.listen(0, HOST, resolve);
        });
        throwIfCancelled(signal);
        const redirect = 'http://' + HOST + ':' + address.address().port + CALLBACK;
        const loginURL = new URL('https://accounts.google.com/o/oauth2/v2/auth');
        loginURL.search = new URLSearchParams({
            client_id: client.clientId, redirect_uri: redirect, response_type: 'code',
            scope: SCOPE, include_granted_scopes: 'false', access_type: 'offline',
            prompt: 'consent select_account', state, code_challenge: challenge, code_challenge_method: 'S256'
        });
        timer = setTimeout(() => rejectCode(new Error('Google sign-in timed out. Try again.')), timeoutMs);
        Promise.resolve().then(() => openBrowser(loginURL.href)).catch(() => {
            rejectCode(new Error('Could not open your default browser. Open it and try again.'));
        });
        const code = await returnCode;
        throwIfCancelled(signal);
        const result = await requestJson(fetchImpl, 'https://oauth2.googleapis.com/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                client_id: client.clientId, client_secret: client.clientSecret,
                code, code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: redirect
            })
        }, signal, 'Could not reach Google to finish sign-in.');
        if (!result.ok || !result.body?.access_token) {
            throw new Error('Google could not finish sign-in. Check that the selected Desktop client is active and try again.');
        }
        return readSession(result.body, false);
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onCancel);
        address.close();
        address.closeIdleConnections?.();
    }
}

function readSession(body, scopeInherited) {
    if (typeof body?.access_token !== 'string' || !body.access_token) throw new Error('Google returned no access token.');
    if (body.scope || !scopeInherited) {
        const scopes = typeof body.scope === 'string' ? body.scope.trim().split(/\s+/) : [];
        if (!scopes.includes(SCOPE) || scopes.some(scope => scope !== SCOPE)) {
            throw new Error('Google did not return a YouTube read-only grant. Sign in again and approve read access.');
        }
    }
    const seconds = Number(body.expires_in);
    const duration = Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 3600) : 0;
    return {
        accessToken: body.access_token,
        expiresAt: Date.now() + duration * 1000,
        refreshToken: typeof body.refresh_token === 'string' ? body.refresh_token : null
    };
}

async function refreshDesktop(client, refreshToken, { signal, fetchImpl = globalThis.fetch } = {}) {
    const result = await requestJson(fetchImpl, 'https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            client_id: client.clientId, client_secret: client.clientSecret,
            refresh_token: refreshToken, grant_type: 'refresh_token'
        })
    }, signal, 'Could not reach Google to restore sign-in. Try again; your saved sign-in was not changed.');
    if (!result.ok) {
        if (result.body?.error === 'invalid_grant' || result.body?.error === 'invalid_client') {
            throw Object.assign(new Error('Google no longer accepts this saved sign-in. Sign in again.'), { code: 'OAUTH_REVOKED' });
        }
        throw new Error('Google could not restore your sign-in right now. Try again.');
    }
    return readSession(result.body, true);
}

async function fetchOwnedPlaylists(accessToken, { send = () => {}, signal, fetchImpl = globalThis.fetch } = {}) {
    async function get(endpoint, params) {
        const url = new URL(endpoint, API);
        url.search = new URLSearchParams(params);
        const result = await requestJson(fetchImpl, url, {
            headers: { Authorization: 'Bearer ' + accessToken }
        }, signal, 'Could not reach the YouTube Data API.');
        if (!result.ok) {
            const reason = result.body?.error?.errors?.[0]?.reason;
            if (result.status === 401) {
                throw Object.assign(new Error('YouTube rejected the sign-in. Sign in again.'), { code: 'OAUTH_UNAUTHORIZED' });
            }
            if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded') throw new Error('YouTube API quota exceeded for this Google Cloud project.');
            if (reason === 'accessNotConfigured' || reason === 'SERVICE_DISABLED') throw new Error('Enable YouTube Data API v3 in the OAuth client’s Google Cloud project.');
            throw new Error('YouTube could not read ' + endpoint + ' (HTTP ' + result.status + '). No playlists were imported.');
        }
        if (!Array.isArray(result.body?.items)) throw new Error('YouTube returned an unexpected response. No playlists were imported.');
        return result.body;
    }

    async function forAllPages(endpoint, params, receive) {
        let next;
        const seen = new Set();
        do {
            throwIfCancelled(signal);
            const page = await get(endpoint, next ? { ...params, pageToken: next } : params);
            for (const item of page.items) receive(item);
            next = page.nextPageToken;
            if (next) {
                if (typeof next !== 'string' || seen.has(next)) throw new Error('YouTube did not return a complete playlist response.');
                seen.add(next);
            }
        } while (next);
    }

    send({ stage: 'channel', message: 'Looking up your signed-in YouTube channel...' });
    const accounts = await get('channels', { part: 'snippet', mine: 'true', maxResults: '2' });
    if (accounts.items.length !== 1 || accounts.nextPageToken || !accounts.items[0]?.id) {
        throw new Error('Sign in to the particular YouTube channel that owns the playlists.');
    }
    const channel = accounts.items[0];
    const playlists = [];
    send({ stage: 'playlists', message: 'Listing your public, unlisted and private playlists...' });
    await forAllPages('playlists', { part: 'snippet,contentDetails,status', mine: 'true', maxResults: '50' }, item => {
        if (!item.id || !item.snippet?.title) throw new Error('YouTube returned a playlist without an ID or title.');
        playlists.push({
            id: item.id, title: item.snippet.title,
            privacy: item.status?.privacyStatus,
            videoIds: [], addedAt: []
        });
    });

    for (let i = 0; i < playlists.length; i++) {
        const playlist = playlists[i];
        send({ stage: 'videos', message: 'Fetching playlist ' + (i + 1) + ' of ' + playlists.length + '...',
            current: i, total: playlists.length });
        await forAllPages('playlistItems', { part: 'snippet', playlistId: playlist.id, maxResults: '50' }, item => {
            const video = item.snippet?.resourceId?.videoId;
            if (video) {
                playlist.videoIds.push(video);
                playlist.addedAt.push(item.snippet.publishedAt || '');
            }
        });
    }
    throwIfCancelled(signal);
    send({ stage: 'done', message: 'Playlist data received.', current: playlists.length, total: playlists.length });
    return { success: true, channelId: channel.id, channelTitle: channel.snippet?.title || '', playlists };
}

module.exports = { SCOPE, readDesktopClient, parseDesktopClient, authorizeDesktop, refreshDesktop, fetchOwnedPlaylists };
