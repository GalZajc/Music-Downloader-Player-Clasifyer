const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { SCOPE, parseDesktopClient, authorizeDesktop, refreshDesktop, fetchOwnedPlaylists } = require('../youtubeOAuth');

const fakeClient = { clientId: 'fixture.apps.googleusercontent.com', clientSecret: 'fixture-only' };
function json(body, status = 200) { return Response.json(body, { status }); }

test('accepts a Desktop client JSON but not a web or token file', () => {
    const installed = { client_id: fakeClient.clientId, client_secret: fakeClient.clientSecret };
    assert.deepEqual(parseDesktopClient({ installed }), fakeClient);
    assert.throws(() => parseDesktopClient({ web: installed }), /Desktop app/);
    assert.throws(() => parseDesktopClient({ access_token: 'fixture' }), /Desktop app/);
});

test('authorization opens Google and verifies local callback state and PKCE before exchanging the code', async () => {
    let details;
    let networkCalls = 0;
    const token = await authorizeDesktop(fakeClient, {
        timeoutMs: 3000,
        async openBrowser(url) {
            const launch = new URL(url);
            assert.equal(launch.origin, 'https://accounts.google.com');
            details = launch.searchParams;
            assert.equal(details.get('scope'), SCOPE);
            assert.equal(details.get('access_type'), 'offline');
            assert.ok(details.get('prompt').split(' ').includes('consent'));
            assert.equal(details.get('include_granted_scopes'), 'false');
            assert.equal(details.get('code_challenge_method'), 'S256');

            const callback = new URL(details.get('redirect_uri'));
            assert.equal(callback.hostname, '127.0.0.1');
            callback.search = new URLSearchParams({ code: 'not-your-code', state: 'wrong' });
            assert.equal((await fetch(callback)).status, 400);
            assert.equal(networkCalls, 0);
            callback.search = new URLSearchParams({ code: 'fixture-code', state: details.get('state') });
            assert.equal((await fetch(callback)).status, 200);
        },
        async fetchImpl(url, options) {
            networkCalls++;
            assert.equal(url, 'https://oauth2.googleapis.com/token');
            assert.equal(options.redirect, 'error');
            assert.equal(options.body.get('code'), 'fixture-code');
            assert.equal(options.body.get('redirect_uri'), details.get('redirect_uri'));
            const verifier = options.body.get('code_verifier');
            assert.equal(crypto.createHash('sha256').update(verifier).digest('base64url'), details.get('code_challenge'));
            return json({ scope: SCOPE, access_token: 'fixture-ephemeral', expires_in: 3600, refresh_token: 'fixture-refresh' });
        }
    });
    assert.equal(token.accessToken, 'fixture-ephemeral');
    assert.equal(token.refreshToken, 'fixture-refresh');
    assert.ok(token.expiresAt > Date.now() + 3500000);
    assert.equal(networkCalls, 1);
});

test('closing the sign-in before consent cancels and shuts down without requesting any token', async () => {
    const controller = new AbortController();
    await assert.rejects(authorizeDesktop(fakeClient, {
        signal: controller.signal, timeoutMs: 3000,
        openBrowser() { controller.abort(); },
        fetchImpl() { assert.fail('must not fetch any token'); }
    }), { code: 'OAUTH_CANCELLED' });
});

test('Google access-denied callback is a normal cancellation', async () => {
    await assert.rejects(authorizeDesktop(fakeClient, {
        timeoutMs: 3000,
        async openBrowser(url) {
            const params = new URL(url).searchParams;
            const callback = new URL(params.get('redirect_uri'));
            callback.search = new URLSearchParams({ error: 'access_denied', state: params.get('state') });
            assert.equal((await fetch(callback)).status, 200);
        },
        fetchImpl() { assert.fail('must not fetch any token'); }
    }), { code: 'OAUTH_CANCELLED' });
});

test('a broader grant cannot be reused as a read-only token', async () => {
    await assert.rejects(authorizeDesktop(fakeClient, {
        timeoutMs: 3000,
        async openBrowser(url) {
            const params = new URL(url).searchParams;
            const callback = new URL(params.get('redirect_uri'));
            callback.search = new URLSearchParams({ code: 'fake', state: params.get('state') });
            await fetch(callback);
        },
        fetchImpl() {
            return json({ scope: SCOPE + ' https://www.googleapis.com/auth/youtube.force-ssl', access_token: 'fixture' });
        }
    }), /read-only grant/);
});

const playlist = privacy => ({ id: privacy, status: { privacyStatus: privacy }, snippet: { title: privacy } });
const video = videoId => ({ snippet: { resourceId: { videoId }, publishedAt: '2020-01-01' } });

test('signed-in playlist fetch covers paginated private, unlisted and public lists and items', async () => {
    const result = await fetchOwnedPlaylists('test-access-token', { async fetchImpl(url, options) {
        assert.equal(url.origin, 'https://www.googleapis.com');
        assert.equal(options.headers.Authorization, 'Bearer test-access-token');
        assert.equal(url.searchParams.has('key'), false);
        const page = url.searchParams.get('pageToken');
        const endpoint = url.pathname.split('/').at(-1);
        switch (endpoint) {
            case 'channels':
                assert.equal(url.searchParams.get('mine'), 'true');
                return json({ items: [{ id: 'TEST', snippet: { title: 'Test Channel' } }] });
            case 'playlists':
                assert.equal(url.searchParams.get('mine'), 'true');
                assert.equal(url.searchParams.has('channelId'), false);
                return page ? json({ items: [playlist('unlisted'), playlist('public')] })
                    : json({ items: [playlist('private')], nextPageToken: 'playlist-page-2' });
            case 'playlistItems': {
                const id = url.searchParams.get('playlistId');
                if (id === 'private' && !page) {
                    return json({ items: [video('one')], nextPageToken: 'item-page-2' });
                }
                return json({ items: [video(id === 'private' ? 'two' : id + '-one')] });
            }
            default:
                assert.fail('Unexpected endpoint');
        }
    } });
    assert.equal(result.channelTitle, 'Test Channel');
    assert.deepEqual(result.playlists.map(p => p.privacy), ['private', 'unlisted', 'public']);
    assert.deepEqual(result.playlists[0].videoIds, ['one', 'two']);
});

test('an API failure mid-import rejects instead of returning a partial selection', async () => {
    await assert.rejects(fetchOwnedPlaylists('test-access-token', { async fetchImpl(url) {
        if (url.pathname.endsWith('/channels')) return json({ items: [{ id: 'TEST' }] });
        if (url.pathname.endsWith('/playlists')) return json({ items: [playlist('private')] });
        return json({ error: { errors: [{ reason: 'quotaExceeded' }] } }, 403);
    } }), /quota exceeded/);
});

test('refresh restores a read-only session without asking for browser consent again', async () => {
    const token = await refreshDesktop(fakeClient, 'fixture-refresh', { async fetchImpl(url, options) {
        assert.equal(url, 'https://oauth2.googleapis.com/token');
        assert.equal(options.body.get('grant_type'), 'refresh_token');
        assert.equal(options.body.get('refresh_token'), 'fixture-refresh');
        return json({ access_token: 'refreshed', expires_in: 3600 });
    } });
    assert.equal(token.accessToken, 'refreshed');
});

test('only invalid grants demand sign-in; a service failure is retryable', async () => {
    await assert.rejects(refreshDesktop(fakeClient, 'fixture-refresh', {
        fetchImpl: async () => json({ error: 'invalid_grant' }, 400)
    }), { code: 'OAUTH_REVOKED' });
    await assert.rejects(refreshDesktop(fakeClient, 'fixture-refresh', {
        fetchImpl: async () => json({ error: 'temporarily_unavailable' }, 503)
    }), error => !error.code && /try again/i.test(error.message));
});
