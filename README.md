# Salesforce Marketing Cloud SDK

Modern library to handle various API tasks with Salesforce Marketing Cloud.

Requires Node.js 22.22.2 or newer on the Node.js 22 release line, or Node.js 24.15.0 or newer. Node.js 20 and 23 are not supported.

## Background

This library is based on the work in https://github.com/salesforce-marketingcloud/FuelSDK-Node which has not been updated for 2 years.
Due to the naming onf Fuel being removed from all Marketing it also sends the wrong message about what it does.

This library attempts to overcomes some of the complexity/shortcomings of the original work

-   Uses Axios instead of Request which is outdated/no longer supported
-   Assumes Server-Server Credentials due to being the overwhealming case
-   Assumes that OAuth2 is in place
-   Allows for both REST and SOAP methods
-   Is opinionated about how Auth should be managed (only accepts a standard Auth method)
-   Only uses Promises/Async-Await, no callbacks
-   Maintainers of the semi-official lib from Salesforce are not responsive
-   Allows for using a persisting credentials in an external app, then passing in
-   We expect parsing of SOAP payloads to be done outside of the SDK (not helper methods)

## Usage

### Authorization

Initializes the Auth Object in the SDK.
The SDK will automatically request a new token if none is valid.
the second parameter in the constructor is to allow for specific options such as events to execute a function. See the below example for supported events. This reduces the number of requests for token therefore increasing speed between executions (when testing was 2.5 seconds down to 1.5 seconds for one rest and one soap request)

```javascript
const SDK = require('sfmc-sdk');
const sfmc = new SDK(
    {
        client_id: 'XXXXX',
        client_secret: 'YYYYYY',
        auth_url: 'https://ZZZZZZZ.auth.marketingcloudapis.com/',
        account_id: 7281698,
    },
    {
        eventHandlers: {
            onLoop: (type, accumulator, context) => {
                if (context?.totalPages) {
                    // context.totalPages is computed by the SDK as:
                    // Math.ceil(apiResponse.count / pageSize)  (or totalResults on legacy APIs)
                    console.log(
                        `Batch ${context.nextPage} of ${context.totalPages} (${context.accumulatedCount} rows so far)`,
                    );
                } else {
                    // Transactional message definitions APIs: `count` is not a reliable total; no context object.
                    console.log('Looping', type, accumulator.length);
                }
            },
            onRefresh: (options) => console.log('RefreshingToken.', options),
            logRequest: (req) => console.log(req),
            logResponse: (res) => console.log(res),
            onConnectionError: (ex, remainingAttempts) => console.log(ex.code, remainingAttempts),
        },
        requestAttempts: 1,
        retryOnConnectionError: true,
    },
);
```

**`onLoop` (REST `getBulk` pagination):** The handler is called when another page must be fetched. The first argument is always `undefined` (reserved). The second argument is the accumulated array for the iterator field (`items`, `definitions`, or `entry`). The optional **third argument** is a `context` object (TypeScript: `OnLoopContext`) with:

| Field | Meaning |
| --- | --- |
| `nextPage` | 1-based index of the page about to be requested. |
| `totalPages` | **Computed by this SDK** as `Math.ceil(totalRowCount / pageSize)`, where `totalRowCount` comes from the API response (`count`, or `totalResults` on legacy endpoints). The SFMC API returns total rows, not a page count; this SDK derives how many pages that implies. |
| `accumulatedCount` | Number of rows merged from completed batches so far. |

`context` is omitted for **transactional message definition** endpoints (`/messaging/v1/.../definitions`), where the `count` field does not represent the full dataset (see comment in `lib/rest.js`). For those URLs, keep using the two-argument form.

### Large result sets (`getBulkPages`)

`rest.getBulk(url, …)` merges every page into one in-memory array. For very large collections, use **`rest.getBulkPages(url, pageSize?, iteratorField?)`** instead: it is an **async generator** that yields one batch per HTTP response. The SDK does **not** retain prior pages in a merged array when using this method (it only tracks a running row count for pagination). Each yield includes:

| Field | Meaning |
| --- | --- |
| `pageItems` | Rows for this page only (same shape as one `getBulk` response slice). |
| `page` | Current page index (legacy APIs use 0-based `skip` semantics). |
| `totalPages` | Only on normal REST pagination: `Math.ceil(count / pageSize)` (SDK-derived). |
| `totalCount` | Raw `count` / `totalResults` from the batch when applicable. |
| `responseBatch` | Full API JSON for the page. |

`eventHandlers.onLoop` is **not** called for `getBulkPages`; use the yield fields for progress. Do not keep references to old `pageItems` arrays if you want to stay memory-bounded.

```javascript
for await (const { pageItems, page, totalPages } of sfmc.rest.getBulkPages(
    '/data/v1/…/rowset',
    2500,
)) {
    for (const row of pageItems) {
        // stream to disk, etc.
    }
}
```

Additionally, an informational catalog of known scopes can be retrieved using `auth.getSupportedScopes()`. This catalog is not authoritative or exhaustive: scope names absent from it are accepted without an error or warning. Supply requested scopes as an array; the authentication server determines which permissions are granted.

```javascript
const scopes = sfmc.auth.getSupportedScopes();
```

**Reusing a session:** after a token request, the auth object (returned by `auth.getAccessToken()` and passed to `onRefresh`) holds:

| Field | Meaning |
| --- | --- |
| `expiration` | Wall-clock expiry in milliseconds since the Unix epoch. The SDK requests a new token about a minute before it. |
| `scope` | The scopes the server **granted** (space-separated string, as returned by the server). |
| `requested_scope` | The scopes the caller **requested** (array; empty if none were requested). Only these are sent when the token is refreshed. |

You can store this object and pass it to `new SDK(…)` in a later process: because `requested_scope` is present, the SDK treats `scope` as the granted scopes and never sends them on refresh. Objects without `requested_scope` (fresh credentials, or sessions stored by version 4.0.2 or older) are read as before: a `scope` array is sent as the requested scopes.

### SOAP

SOAP currently only supports all the standard SOAP action types.
General format is

-   Object Name
-   Parameters/Object
-   Request Options

Some examples below

```javascript
const soapRetrieve = await sfmc.soap.retrieve('DataExtension', ['ObjectID'], {});
const soapRetrieveBulk = await sfmc.soap.retrieveBulk('DataExtension', ['ObjectID'], {
    filter: {
        leftOperand: 'CustomerKey',
        operator: 'equals',
        rightOperand: 'SOMEKEYHERE',
    },
}); // when you want to auto paginate
const soapCreate = await sfmc.soap.create(
    'Subscriber',
    {
        SubscriberKey: '12345123',
        EmailAddress: 'example@example.com',
    },
    {
        options: {
            SaveOptions: { SaveAction: 'UpdateAdd' },
        },
    }
);
const soapUpdate = await sfmc.soap.update(
    'Role',
    {
        CustomerKey: '12345123',
        Name: 'UpdatedName',
    },
    {}
);
const soapExecute = await sfmc.soap.execute(
    'LogUnsubEvent',
    [
        {
            SubscriberKey: '12345123',
            EmailAddress: 'example@example.com',
        },
    ],
    {}
);
```

### REST

REST supports GET, POST, PUT, PATCH and DELETE.

```javascript
const restResponse = await sfmc.rest.get('/interaction/v1/interactions');
const restResponse = await sfmc.rest.post('/interaction/v1/interactions', jsonPayload);
const restResponse = await sfmc.rest.patch('/interaction/v1/interactions/IDHERE', jsonPayload); // PUT ALSO
const restResponse = await sfmc.rest.delete('/interaction/v1/interactions/IDHERE');
const restResponse = await sfmc.rest.getBulk('/interaction/v1/interactions'); // auto-paginate based on $pageSize; optional onLoop context for batch progress — see Authorization / onLoop above
const restResponse = await sfmc.rest.getCollection(
    ['/interaction/v1/interactions/213', '/interaction/v1/interactions/123'],
    3
); // parallel requests
```

## Contributing

Pull requests are welcome. For major changes, please open an issue first to discuss what you would like to change.

Please make sure to update tests as appropriate.

## To Do

-   Look at persisting access tokens across sessions as an option
-   Validation improvement

## License

[BSD-3](https://opensource.org/licenses/BSD-3-Clause)
