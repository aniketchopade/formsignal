# FormSignal in Angular

Tested in a new Angular 22 app with the 0.6.0 package file.

## 1. Install

From the file, before anything is published:

```bash
npm install ./aniketchopade-formsignal-0.6.0.tgz
```

Keep the file in your repository, because `package.json` points to it. Once the package is on GitHub Packages, use this instead:

```bash
npm install @aniketchopade/formsignal
```

That needs an `.npmrc` file next to your `package.json`:

```
@aniketchopade:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${GITHUB_PACKAGES_TOKEN}
```

Each developer and your build system set `GITHUB_PACKAGES_TOKEN` to a GitHub personal access token (classic) with the `read:packages` scope. Never write the token itself into the file.

If you added a `<script>` tag for FormSignal to `index.html`, remove it. Use the tag or the package, not both.

## 2. Start it

In `src/main.ts`, before `bootstrapApplication`:

```ts
import { FormSignal } from '@aniketchopade/formsignal';

FormSignal.init({ site: 'pos', device: true });
```

To name each till, add `terminal: 'store-12-till-3'`. Read the name from that till's own settings, so it differs per device.

## 3. Restart the measurement on each page change

In your root component (`app.ts` or `app.component.ts`):

```ts
import { inject } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { FormSignal } from '@aniketchopade/formsignal';

// inside the class
constructor() {
  inject(Router).events.subscribe(e => {
    if (e instanceof NavigationEnd) FormSignal.reset();
  });
}
```

## 4. Send the signals from your HTTP interceptor

Create `form-signal.ts`:

```ts
import { HttpRequest } from '@angular/common/http';
import { FormSignal } from '@aniketchopade/formsignal';

const API = '/api/'; // the start of YOUR API's address

/** Adds the current signals to requests that change something on your own API. */
export function withFormSignal<T>(req: HttpRequest<T>): HttpRequest<T> {
  if (req.method === 'GET' || !req.url.startsWith(API)) return req;
  const result = FormSignal.getResult();
  if (!result) return req;
  const { id, score, verdict, reasons, openedIn, terminal } = result;
  const json = JSON.stringify({ id, score, verdict, reasons, openedIn, terminal });
  // Headers carry plain characters only, so others are written as \uXXXX.
  const safe = json.replace(/[^\x20-\x7e]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  return req.clone({ setHeaders: { 'X-Form-Signal': safe } });
}
```

Then change one line in your existing interceptor:

```ts
// class interceptor
return next.handle(withFormSignal(req));

// functional interceptor
return next(withFormSignal(req));
```

If yours already clones the request, pass the clone: `withFormSignal(cloned)`.

- If the API is on another domain, its CORS settings must allow the `X-Form-Signal` header, or the browser will block those requests.
- Until the server reads the header, it has no effect.
- The full device details are too big for a header. Send them once, for example after login, in a request body:

```ts
const device = await FormSignal.getDevice();
this.http.post('/api/devices', device).subscribe(); // needs a matching server route
```

## 5. Mark special fields

- `data-formsignal-prefilled` on forms you fill with `patchValue` or `setValue`.
- `data-formsignal-ignore` on barcode scanner and on-screen keypad fields.

Without these, real staff can look like bots.
