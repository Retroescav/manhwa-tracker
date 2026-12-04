# MangaUpdates API investigation

## Documented contract

The official OpenAPI reference gives the base URL `https://api.mangaupdates.com/v1`. These findings describe the published schema. [Official reference](https://api.mangaupdates.com/)

| Operation | Documented purpose |
| --- | --- |
| `POST /series/search` | JSON title search with `search`, `page` and `perpage`; results contain series records |
| `GET /series/{id}` | Series details using the numeric API identifier |
| `POST /releases/search` | Search reported releases, including by series; the operation declares bearer authentication |
| `GET /releases/{id}` | Detail for a release ID |

Series detail and search models include integer `latest_chapter`. Treat it as MangaUpdates' reported chapter when supplied. Release ordering, translation groups, special chapters and site-specific publication schedules make it unsuitable for inferring what is available at a personal reading URL.

The schema describes `series_id` as a JSON integer without a documented JavaScript-safe maximum. JavaScript safely represents integers through 9007199254740991. The application accepts a positive safe integer or exact decimal string and stores canonical text. Reject unsafe parsed numbers. If a real response exceeds that range, capture the original numeric token before conversion and review a lossless parsing approach.

The provider describes most operations as public and user-specific operations as account-based. Series search and series detail GET do not declare operation-level bearer authentication. Anonymous release search remains unconfirmed. Supabase Auth is independent of MangaUpdates authentication.

Credit MangaUpdates when displaying its data, space requests and cache responses. The policy prohibits deceptive, illegal, spammy and database-damaging uses. The reviewed policy specifies neither a numerical quota nor a cache lifetime. Use an expiring local cache, deduplicate requests and back off on throttling. A refresh interval is an application decision. [Official acceptable-use policy](https://api.mangaupdates.com/)

## Live observations and remaining checks

### GitHub Pages browser check

The deployed tracker returned HTTP 200. In Edge, fetching `GET /v1/series/21549918470` from `https://retroescav.github.io` returned HTTP 403 without `Access-Control-Allow-Origin`. Edge reported `MissingAllowOriginHeader` and JavaScript received `TypeError: Failed to fetch`. The same GET from the terminal returned series JSON with HTTP 200 when the request omitted `Origin`. Adding either the GitHub Pages origin or `http://127.0.0.1:5173` reproduced the 403. The browser-style OPTIONS for series search also returned 403.

These observations show that the tested cross-origin requests fail. They do not identify the provider-side policy or which upstream component issued the rejection. The public reference does not describe an origin registration process.

### Initial investigation

The documentation homepage returned HTTP 200. Unauthenticated JSON POSTs to series search and release search for Solo Leveling, a detail GET to `/series/1`, and an OPTIONS preflight for series search returned HTTP 403 from the test environment using origin `https://example.github.io`. No successful metadata payload or usable cross-origin response was verified. These results do not identify the cause or establish behavior in a user's browser.

Before building the integration, open the deployed Pages origin and run the following in its browser console. Inspect OPTIONS and POST in the Network panel. Check whether the browser can read the response, then use an exact returned series ID for the detail GET. Repeat with release search and inspect its authentication response.

```js
const base = 'https://api.mangaupdates.com/v1'
const response = await fetch(base + '/series/search', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ search: 'Solo Leveling', perpage: 1 })
})
console.log(response.status, await response.text())
```

Browser access is an architectural dependency for a static client. If Pages is blocked, report the limitation for a decision before introducing a workaround.
