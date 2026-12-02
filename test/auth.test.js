import { assert } from 'chai';
import SDK from '../lib/index.js';
import { defaultSdk, mock } from './utils.js';
import { success, unauthorized } from './resources/auth.js';
import { isConnectionError } from '../lib/util.js';

/**
 * @returns {object} credentials of the default SDK without requested scopes
 */
function credentials() {
    const rest = { ...defaultSdk().auth.authObject };
    delete rest.scope;
    return rest;
}

/**
 * @returns {(string | undefined)[]} scope parameter of each token request so far
 */
function tokenRequestScopes() {
    return mock.history.post.map((request) => JSON.parse(request.data).scope);
}

describe('auth', function () {
    afterEach(function () {
        mock.reset();
    });

    it('should return an auth payload with token', async function () {
        //given

        //when
        mock.onPost(success.url).reply(success.status, success.response);
        const auth = await defaultSdk().auth.getAccessToken();
        // then
        assert.equal(auth.access_token, success.response.access_token);
        assert.lengthOf(mock.history.post, 1);
        return;
    });

    it('should return an auth payload with previous token and one request', async function () {
        //given

        mock.onPost(success.url).reply(success.status, success.response);
        // when
        const sdk = defaultSdk();
        await sdk.auth.getAccessToken();
        const auth = await sdk.auth.getAccessToken();
        // then
        assert.equal(auth.access_token, success.response.access_token);
        assert.lengthOf(mock.history.post, 1);
        return;
    });

    it('should return an unauthorized error', async function () {
        //given
        mock.onPost(unauthorized.url).reply(unauthorized.status, unauthorized.response);
        // when
        const auth = defaultSdk().auth.getAccessToken();
        // then
        try {
            await auth;
            assert.fail();
        } catch (error) {
            assert.equal(error.response.status, 401);
        }

        return;
    });

    it('should return an incorrect account_id error', async function () {
        try {
            //given
            new SDK({
                client_id: 'XXXXX',
                client_secret: 'YYYYYY',
                auth_url: 'https://mct0l7nxfq2r988t1kxfy8sc47ma.auth.marketingcloudapis.com/',
                account_id: 'abc',
            });
            //then
            assert.fail();
        } catch (error) {
            assert.equal(
                error.message,
                'account_id must be an Integer (Integers in String format are accepted)'
            );
        }
        return;
    });

    it('accepts an unsafe integer account_id as before', function () {
        const sdk = new SDK({
            client_id: 'XXXXX',
            client_secret: 'YYYYYY',
            auth_url: 'https://mct0l7nxfq2r988t1kxfy8sc47ma.auth.marketingcloudapis.com/',
            account_id: Number.MAX_SAFE_INTEGER + 1,
        });

        assert.equal(sdk.auth.authObject.account_id, Number.MAX_SAFE_INTEGER + 1);
    });

    it('should return an incorrect auth_url error', async function () {
        try {
            //given
            new SDK({
                client_id: 'XXXXX',
                client_secret: 'YYYYYY',
                auth_url: 'https://x.auth.marketingcloudapis.com/',
                account_id: '1111111',
            });
            //then
            assert.fail();
        } catch (error) {
            assert.equal(
                error.message,
                'auth_url must be in format https://mcXXXXXXXXXXXXXXXXXXXXXXXXXX.auth.marketingcloudapis.com/'
            );
        }
        return;
    });

    it('should return an incorrect client_id error', async function () {
        try {
            //given
            new SDK({
                client_id: '',
                client_secret: 'YYYYYY',
                auth_url: 'https://mct0l7nxfq2r988t1kxfy8sc47ma.auth.marketingcloudapis.com/',
                account_id: '1111111',
            });
            //then
            assert.fail();
        } catch (error) {
            assert.equal(error.message, 'client_id or client_secret is missing or invalid');
        }
        return;
    });

    it('should return an incorrect client_key error', async function () {
        try {
            //given
            new SDK({
                client_id: 'XXXXX',
                client_secret: '',
                auth_url: 'https://mct0l7nxfq2r988t1kxfy8sc47ma.auth.marketingcloudapis.com/',
                account_id: '1111111',
            });
            //then
            assert.fail();
        } catch (error) {
            assert.equal(error.message, 'client_id or client_secret is missing or invalid');
        }
        return;
    });

    it('accepts unknown-only and mixed scopes without warnings', function () {
        const originalWarn = console.warn;
        const originalEmitWarning = process.emitWarning;
        const warnings = [];
        console.warn = (...arguments_) => {
            warnings.push(arguments_);
        };
        process.emitWarning = (...arguments_) => {
            warnings.push(arguments_);
        };
        try {
            for (const scope of [['future_permission_read'], ['email_read', 'future_permission_read']]) {
                const sdk = new SDK({ ...defaultSdk().auth.authObject, scope });
                assert.deepEqual(sdk.auth.authObject.scope, scope);
                assert.include(sdk.auth.getSupportedScopes(), 'email_read');
                assert.notInclude(sdk.auth.getSupportedScopes(), 'future_permission_read');
            }
            assert.isEmpty(warnings);
        } finally {
            console.warn = originalWarn;
            process.emitWarning = originalEmitWarning;
        }
    });

    it('preserves unknown-only and mixed scopes in token requests', async function () {
        mock.onPost(success.url).reply(success.status, success.response);
        const scopes = [['future_permission_read'], ['email_read', 'future_permission_read']];
        for (const scope of scopes) {
            const sdk = new SDK({ ...defaultSdk().auth.authObject, scope });
            await sdk.auth.getAccessToken();
        }
        assert.lengthOf(mock.history.post, scopes.length);
        for (const [index, request] of mock.history.post.entries()) {
            assert.equal(JSON.parse(request.data).scope, scopes[index].join(' '));
        }
    });

    it('reuses cached tokens after converting unknown server grants to an array', async function () {
        const grantedScope = 'email_read future_permission_read';
        mock.onPost(success.url).reply(success.status, { ...success.response, scope: grantedScope });
        const auth = await defaultSdk().auth.getAccessToken();
        assert.equal(auth.scope, grantedScope);
        assert.lengthOf(mock.history.post, 1);

        mock.reset();
        const sdk = new SDK({ ...auth, scope: auth.scope.split(' ') });
        const cachedAuth = await sdk.auth.getAccessToken();
        assert.deepEqual(cachedAuth.scope, ['email_read', 'future_permission_read']);
        assert.equal(cachedAuth.access_token, auth.access_token);
        assert.equal(cachedAuth.expiration, auth.expiration);
        assert.lengthOf(mock.history.post, 0);
    });

    describe('stored sessions (#543)', function () {
        it('sets a wall-clock expiration and keeps granted and requested scopes apart', async function () {
            mock.onPost(success.url).reply(success.status, success.response);
            const before = Date.now();
            const auth = await defaultSdk().auth.getAccessToken();
            const after = Date.now();

            assert.isAtLeast(auth.expiration, before + success.response.expires_in * 1000);
            assert.isAtMost(auth.expiration, after + success.response.expires_in * 1000);
            assert.equal(auth.scope, success.response.scope);
            assert.deepEqual(auth.requested_scope, defaultSdk().auth.authObject.scope);
        });

        it('refreshes a stored session whose wall-clock expiration has passed', async function () {
            mock.onPost(success.url).reply(success.status, success.response);
            const sdk = new SDK({
                ...credentials(),
                access_token: 'STALE',
                expiration: Date.now() - 1000,
                scope: success.response.scope,
                requested_scope: [],
            });

            const auth = await sdk.auth.getAccessToken();

            assert.lengthOf(mock.history.post, 1);
            assert.equal(auth.access_token, success.response.access_token);
        });

        it('refreshes a stored session shortly before its expiration', async function () {
            mock.onPost(success.url).reply(success.status, success.response);
            const sdk = new SDK({
                ...credentials(),
                access_token: 'ALMOST_EXPIRED',
                expiration: Date.now() + 30_000,
                requested_scope: [],
            });

            await sdk.auth.getAccessToken();

            assert.lengthOf(mock.history.post, 1);
        });

        it('reuses a stored session whose wall-clock expiration is in the future', async function () {
            mock.onPost(success.url).reply(success.status, success.response);
            const sdk = new SDK({
                ...credentials(),
                access_token: 'VALID',
                expiration: Date.now() + 10 * 60_000,
                requested_scope: [],
            });

            const auth = await sdk.auth.getAccessToken();

            assert.lengthOf(mock.history.post, 0);
            assert.equal(auth.access_token, 'VALID');
        });

        it('refreshes a session stored by an older version with a process.hrtime expiration', async function () {
            mock.onPost(success.url).reply(success.status, success.response);
            const sdk = new SDK({
                ...credentials(),
                access_token: 'OLD',
                expiration: process.hrtime()[0] + 1079,
            });

            await sdk.auth.getAccessToken();

            assert.lengthOf(mock.history.post, 1);
        });

        it('does not replay granted scopes on refresh when the caller requested none', async function () {
            mock.onPost(success.url).reply(success.status, success.response);
            const sdk = new SDK(credentials(), {
                eventHandlers: {
                    // consumers such as mcdev convert the granted scopes on the object they receive
                    onRefresh: (authObject) => {
                        authObject.scope = authObject.scope.split(' ');
                    },
                },
            });

            await sdk.auth.getAccessToken();
            const auth = await sdk.auth.getAccessToken(true);

            assert.deepEqual(tokenRequestScopes(), [undefined, undefined]);
            assert.isArray(sdk.auth.authObject.scope);
            assert.deepEqual(auth.requested_scope, []);
        });

        it('sends the scopes requested by the caller on every refresh', async function () {
            mock.onPost(success.url).reply(success.status, {
                ...success.response,
                scope: 'email_read',
            });
            const requested = ['email_read', 'email_write'];
            const sdk = new SDK({ ...credentials(), scope: requested }, {
                eventHandlers: {
                    onRefresh: (authObject) => {
                        authObject.scope = authObject.scope.split(' ');
                    },
                },
            });

            await sdk.auth.getAccessToken();
            const auth = await sdk.auth.getAccessToken(true);

            assert.deepEqual(tokenRequestScopes(), [requested.join(' '), requested.join(' ')]);
            assert.deepEqual(auth.scope, ['email_read']);
            assert.deepEqual(auth.requested_scope, requested);
        });

        it('does not replay granted scopes after a stored session is loaded in a new process', async function () {
            mock.onPost(success.url).reply(success.status, success.response);
            const first = new SDK(credentials(), {
                eventHandlers: {
                    onRefresh: (authObject) => {
                        authObject.scope = authObject.scope.split(' ');
                    },
                },
            });
            const stored = structuredClone(await first.auth.getAccessToken());
            stored.expiration = Date.now() - 1000;

            const second = new SDK(stored);
            await second.auth.getAccessToken();

            assert.deepEqual(tokenRequestScopes(), [undefined, undefined]);
        });

        it('accepts a stored session that keeps the granted scopes as a string', async function () {
            mock.onPost(success.url).reply(success.status, success.response);
            const stored = structuredClone(await defaultSdk().auth.getAccessToken());

            const sdk = new SDK(stored);

            assert.equal(sdk.auth.authObject.scope, success.response.scope);
            assert.lengthOf(mock.history.post, 1);
        });

        it('rejects a requested_scope that is not an array', function () {
            assert.throws(
                () => new SDK({ ...credentials(), requested_scope: 'email_read' }),
                'requested_scope must be in array format'
            );
        });

        it('does not expire a token by time when the response has no expires_in', async function () {
            const response = { ...success.response };
            delete response.expires_in;
            mock.onPost(success.url).reply(success.status, response);
            const sdk = defaultSdk();

            const auth = await sdk.auth.getAccessToken();
            await sdk.auth.getAccessToken();

            assert.isUndefined(auth.expiration);
            assert.lengthOf(mock.history.post, 1);
        });
    });

    it('should return an invalid scope type error', async function () {
        try {
            //given
            new SDK({
                client_id: 'XXXXX',
                client_secret: 'YYYYYY',
                auth_url: 'https://mct0l7nxfq2r988t1kxfy8sc47ma.auth.marketingcloudapis.com/',
                account_id: '1111111',
                scope: 'something',
            });
            //then
            assert.fail();
        } catch (error) {
            assert.equal(error.message, 'Scope must be in array format');
        }
        return;
    });

    it('RETRY: should return an success, after a connection issues', async function () {
        //given

        //when
        mock.onPost(success.url)
            .timeoutOnce()
            .onPost(success.url)
            .reply(success.status, success.response);
        const auth = await defaultSdk().auth.getAccessToken();
        // then
        assert.equal(auth.access_token, success.response.access_token);
        assert.lengthOf(mock.history.post, 2);
        return;
    });

    it('FAILED RETRY: should return an error, after multiple connection issues', async function () {
        //given

        //when
        mock.onPost(success.url).timeout();
        // when
        try {
            await defaultSdk().auth.getAccessToken();
            //then
            assert.fail();
        } catch (error) {
            assert.isTrue(isConnectionError(error.code));
        }
        assert.lengthOf(mock.history.post, 2);
        return;
    });

    it('shares one token request across concurrent callers', async function () {
        mock.reset();
        const {promise: tokenGate, resolve: releaseToken} = Promise.withResolvers();
        mock.onPost(success.url).reply(async () => {
            await tokenGate;
            return [success.status, success.response];
        });
        let refreshEvents = 0;
        const sdk = defaultSdk();
        sdk.auth.options.eventHandlers.onRefresh = () => {
            refreshEvents++;
        };

        const requests = Array.from({ length: 8 }, () => sdk.auth.getAccessToken());
        releaseToken();
        const results = await Promise.all(requests);

        assert.lengthOf(mock.history.post, 1);
        assert.equal(refreshEvents, 1);
        const authState = await sdk.auth.getAccessTokenState();
        assert.equal(authState.generation, 1);
        assert.isTrue(results.every((result) => result.access_token === success.response.access_token));
    });

    it('clears a failed shared refresh so a later request can succeed', async function () {
        mock.reset();
        mock.onPost(success.url)
            .replyOnce(unauthorized.status, unauthorized.response)
            .onPost(success.url)
            .replyOnce(success.status, success.response);
        const sdk = defaultSdk();

        const failures = await Promise.allSettled([
            sdk.auth.getAccessToken(),
            sdk.auth.getAccessToken(),
            sdk.auth.getAccessToken(),
        ]);
        assert.isTrue(failures.every((result) => result.status === 'rejected'));
        assert.lengthOf(mock.history.post, 1);

        const auth = await sdk.auth.getAccessToken();
        assert.equal(auth.access_token, success.response.access_token);
        assert.lengthOf(mock.history.post, 2);
        const authState = await sdk.auth.getAccessTokenState();
        assert.equal(authState.generation, 1);
    });
});
