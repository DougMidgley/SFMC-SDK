'use strict';
import { isConnectionError, RestError, axiosInstance as axios } from './util.js';
const authStates = new WeakMap();
const AVAIALABLE_SCOPES = [
    'accounts_read',
    'accounts_write',
    'approvals_read',
    'approvals_write',
    'audiences_read',
    'audiences_write',
    'automations_execute',
    'automations_read',
    'automations_write',
    'calendar_read',
    'calendar_write',
    'campaign_read',
    'campaign_write',
    'contact_bu_mapping_create',
    'contact_bu_mapping_delete',
    'contact_bu_mapping_update',
    'contact_bu_mapping_view',
    'data_extensions_read',
    'data_extensions_write',
    'deep_linking_asset_delete',
    'deep_linking_asset_read',
    'deep_linking_asset_write',
    'deep_linking_settings_read',
    'deep_linking_settings_write',
    'dfu_configure',
    'documents_and_images_read',
    'documents_and_images_write',
    'email_read',
    'email_send',
    'email_write',
    'event_notification_callback_create',
    'event_notification_callback_delete',
    'event_notification_callback_read',
    'event_notification_callback_update',
    'event_notification_subscription_create',
    'event_notification_subscription_delete',
    'event_notification_subscription_read',
    'event_notification_subscription_update',
    'file_locations_read',
    'file_locations_write',
    'journeys_aspr',
    'journeys_delete',
    'journeys_execute',
    'journeys_read',
    'journeys_write',
    'key_manage_revoke',
    'key_manage_rotate',
    'key_manage_view',
    'list_and_subscribers_read',
    'list_and_subscribers_write',
    'marketing_cloud_connect_read',
    'marketing_cloud_connect_send',
    'marketing_cloud_connect_write',
    'offline',
    'ott_channels_read',
    'ott_channels_write',
    'ott_chat_messaging_read',
    'ott_chat_messaging_send',
    'package_manager_deploy',
    'package_manager_package',
    'push_read',
    'push_send',
    'push_write',
    'saved_content_read',
    'saved_content_write',
    'sms_read',
    'sms_send',
    'sms_write',
    'social_post',
    'social_publish',
    'social_read',
    'social_write',
    'tags_read',
    'tags_write',
    'tracking_events_read',
    'tracking_events_write',
    'users_read',
    'users_write',
    'web_publish',
    'web_read',
    'web_write',
    'webhooks_read',
    'webhooks_write',
    'workflows_read',
    'workflows_write',
];
// refresh tokens this long before they expire, to allow for request latency and clock differences
const EXPIRY_MARGIN_MS = 60_000;
/**
 * @typedef {object} AuthObject - Auth object
 * @property {number} [expiration] - expiration time of token in milliseconds since the Unix epoch
 * @property {string} access_token - access token
 * @property {string} client_id - client id of installed package
 * @property {string} client_secret - client secret of installed package
 * @property {string} auth_url - auth url for the SFMC instance
 * @property {string} account_id - MID of the business unit you want to access
 * @property {string[]} [scope] - array of scopes for the request; after a token request it holds the scopes the server granted
 * @property {string[]} [requested_scope] - scopes requested by the caller (empty if none), set after a token request
 */

/**
 * Class which handles authentication logic
 */
export default class Auth {
    /**
     * Creates an instance of Auth.
     *
     * @param {AuthObject} authObject Auth Payload
     * @param {Object.<string, any>} options options for the SDK as a whole, for example collection of handler functions, or retry settings
     */
    constructor(authObject, options) {
        if (!authObject) {
            throw new Error('authObject are required. see readme.');
        }
        if (!authObject.client_id) {
            throw new Error('client_id or client_secret is missing or invalid');
        }
        if (typeof authObject.client_id !== 'string') {
            throw new TypeError('client_id or client_secret must be strings');
        }
        if (!authObject.client_secret) {
            throw new Error('client_id or client_secret is missing or invalid');
        }
        if (typeof authObject.client_secret !== 'string') {
            throw new TypeError('client_id or client_secret must be strings');
        }
        if (!authObject.account_id) {
            throw new Error('account_id is missing or invalid');
        }
        const accountId =
            'string' === typeof authObject.account_id
                ? Number.parseInt(authObject.account_id)
                : authObject.account_id;
        const isInteger = Number.isInteger;
        if (!isInteger(accountId)) {
            throw new TypeError(
                'account_id must be an Integer (Integers in String format are accepted)'
            );
        }
        if (!authObject.auth_url) {
            throw new Error('auth_url is missing or invalid');
        }
        if (typeof authObject.auth_url !== 'string') {
            throw new TypeError('auth_url must be a string');
        }
        if (
            !/https:\/\/[\da-z-]{28}\.auth\.marketingcloudapis\.com\//gm.test(authObject.auth_url)
        ) {
            throw new Error(
                'auth_url must be in format https://mcXXXXXXXXXXXXXXXXXXXXXXXXXX.auth.marketingcloudapis.com/'
            );
        }
        // a session returned by this SDK carries requested_scope; its scope then holds the granted scopes
        const isSession = Object.hasOwn(authObject, 'requested_scope');
        if (isSession) {
            if (!Array.isArray(authObject.requested_scope)) {
                throw new TypeError('requested_scope must be in array format');
            }
        } else if (authObject.scope && !Array.isArray(authObject.scope)) {
            throw new Error('Scope must be in array format');
        }
        const requestedScope = isSession ? authObject.requested_scope : authObject.scope;
        this.authObject = Object.assign(this.authObject || {}, authObject);
        authStates.set(this, {
            generation: 0,
            refreshPromise: undefined,
            requestedScope: [...(requestedScope ?? [])],
        });
        /**
        @type {any}
         */
        this.options = options;
    }
    /**
     * Requests a fresh token, including configured connection retries.
     *
     * @param {number} remainingAttempts number of token request attempts remaining
     * @returns {Promise.<any>} refreshed session information
     */
    async #refreshAccessToken(remainingAttempts) {
        try {
            remainingAttempts--;
            const state = authStates.get(this);
            this.authObject = await _requestToken(this.authObject, state.requestedScope);
            state.generation++;
        } catch (error) {
            const requestError = /** @type {import('./util.js').EnhancedRestError} */ (error);
            if (
                this.options.retryOnConnectionError &&
                remainingAttempts > 0 &&
                isConnectionError(requestError.code)
            ) {
                if (this.options?.eventHandlers?.onConnectionError) {
                    this.options.eventHandlers.onConnectionError(requestError, remainingAttempts);
                }
                return this.#refreshAccessToken(remainingAttempts);
            }

            throw new RestError(requestError);
        }

        if (this.options?.eventHandlers?.onRefresh) {
            this.options.eventHandlers.onRefresh(this.authObject);
        }
        return this.authObject;
    }

    /**
     *
     *
     * @param {boolean} [forceRefresh] used to enforce a refresh of token
     * @param {number} [remainingAttempts] number of retries in case of issues
     * @returns {Promise.<any>} current session information
     */
    async getAccessToken(forceRefresh, remainingAttempts) {
        remainingAttempts ??= this.options.requestAttempts;
        remainingAttempts ??= 0;
        if (!forceRefresh && !_isExpired(this.authObject)) {
            return this.authObject;
        }
        const state = authStates.get(this);
        if (state.refreshPromise) {
            return state.refreshPromise;
        }

        state.refreshPromise = this.#refreshAccessToken(remainingAttempts);
        try {
            return await state.refreshPromise;
        } finally {
            state.refreshPromise = undefined;
        }
    }

    /**
     * Captures the current authenticated session and its generation atomically.
     *
     * @returns {Promise.<{authObject: AuthObject, generation: number}>} current auth state
     */
    async getAccessTokenState() {
        const authObject = await this.getAccessToken();
        return { authObject: { ...authObject }, generation: authStates.get(this).generation };
    }

    /**
     * Refreshes only when the supplied generation is still current, then returns current state.
     *
     * @param {number} generation generation used by the failed request
     * @returns {Promise.<{authObject: AuthObject, generation: number}>} current auth state
     */
    async refreshAccessTokenIfGeneration(generation) {
        const state = authStates.get(this);
        if (generation === state.generation) {
            await this.getAccessToken(true);
        }
        return { authObject: this.authObject, generation: state.generation };
    }

    /**
     * Helper to get back list of scopes supported by SDK
     *
     * @returns {string[]} array of potential scopes
     */
    getSupportedScopes() {
        return AVAIALABLE_SCOPES;
    }
}

/**
 * @param {AuthObject} authObject Auth object
 * @returns {boolean} true if token is expired
 */
function _isExpired(authObject) {
    // expired if we don't have a token, or the wall-clock time is within the margin of (or after) the expiration.
    // values written by older versions (seconds of process.hrtime) are far in the past and therefore expired
    return (
        !authObject.access_token ||
        (typeof authObject.expiration === 'number' &&
            authObject.expiration - EXPIRY_MARGIN_MS <= Date.now())
    );
}
/**
 * @param {AuthObject} authObject Auth Object for api calls
 * @param {string[]} requestedScope scopes requested by the caller, never the granted ones
 * @returns {Promise.<any>} updated Auth Object
 */
async function _requestToken(authObject, requestedScope) {
    // TODO retry logic
        /**
        @type {Object.<string, any>}
         */
        const payload = {
            grant_type: 'client_credentials',
        client_id: authObject.client_id,
        client_secret: authObject.client_secret,
        account_id: authObject.account_id,
    };
    if (requestedScope.length > 0) {
        payload.scope = requestedScope.join(' ');
    }
    const result = await axios({
        method: 'post',
        baseURL: authObject.auth_url,
        url: '/v2/token',
        data: payload,
    });
    return Object.assign(authObject, result.data, {
        expiration: Number.isFinite(result.data.expires_in)
            ? Date.now() + result.data.expires_in * 1000
            : undefined,
        requested_scope: [...requestedScope],
    });
}
