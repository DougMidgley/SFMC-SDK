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
    constructor(authObject: AuthObject, options: {
        [x: string]: any;
    });
    authObject: AuthObject;
    /**
    @type {any}
     */
    options: any;
    /**
     *
     *
     * @param {boolean} [forceRefresh] used to enforce a refresh of token
     * @param {number} [remainingAttempts] number of retries in case of issues
     * @returns {Promise.<any>} current session information
     */
    getAccessToken(forceRefresh?: boolean, remainingAttempts?: number): Promise<any>;
    /**
     * Captures the current authenticated session and its generation atomically.
     *
     * @returns {Promise.<{authObject: AuthObject, generation: number}>} current auth state
     */
    getAccessTokenState(): Promise<{
        authObject: AuthObject;
        generation: number;
    }>;
    /**
     * Refreshes only when the supplied generation is still current, then returns current state.
     *
     * @param {number} generation generation used by the failed request
     * @returns {Promise.<{authObject: AuthObject, generation: number}>} current auth state
     */
    refreshAccessTokenIfGeneration(generation: number): Promise<{
        authObject: AuthObject;
        generation: number;
    }>;
    /**
     * Helper to get back list of scopes supported by SDK
     *
     * @returns {string[]} array of potential scopes
     */
    getSupportedScopes(): string[];
    #private;
}
/**
 * - Auth object
 */
export type AuthObject = {
    /**
     * - expiration time of token in milliseconds since the Unix epoch
     */
    expiration?: number | undefined;
    /**
     * - access token
     */
    access_token: string;
    /**
     * - client id of installed package
     */
    client_id: string;
    /**
     * - client secret of installed package
     */
    client_secret: string;
    /**
     * - auth url for the SFMC instance
     */
    auth_url: string;
    /**
     * - MID of the business unit you want to access
     */
    account_id: string;
    /**
     * - array of scopes for the request; after a token request it holds the scopes the server granted
     */
    scope?: string[] | undefined;
    /**
     * - scopes requested by the caller (empty if none), set after a token request
     */
    requested_scope?: string[] | undefined;
};
//# sourceMappingURL=auth.d.ts.map