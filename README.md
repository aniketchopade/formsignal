# FormSignal

One JavaScript file that any website can embed. It scores each visit from 0 to 0.95 using mouse, touch, typing, form-filling and browser signals. Low means signs of automation. High means nothing suspicious was seen, which is not proof of a human.

## Embed

Host `formsignal.js` anywhere and add one tag:

```html
<script src="https://your-cdn.example/formsignal.js"
        data-endpoint="https://your-api.example/signals"
        data-site="shop"
        data-forms="form.login" async></script>
```

| Attribute | What it does |
|---|---|
| `data-endpoint` | URL that receives the result as a POST when a form is submitted. The body is JSON, sent as `text/plain`. |
| `data-site` | Your label for the site, returned as `site`. |
| `data-forms` | CSS selector. Matching POST forms also carry the result in a field. Without it, forms are left alone. |
| `data-field` | Name of that field. Default `form_signal`. |
| `data-device` | Also report device details. Off by default. See [Device details](#device-details). |
| `data-terminal` | Your own name for this device, such as `store-12-till-3`. Returned as `terminal`. |
| `data-manual` | Load without starting; call `FormSignal.init({...})` yourself. |

All are optional. If a tag manager strips `data-` attributes, set `window.FormSignalConfig = { endpoint, site, forms, field, device, terminal, onResult }` before the script loads.

### With npm

```ts
import { FormSignal } from '@aniketchopade/formsignal';
FormSignal.init({ endpoint: 'https://your-api.example/signals' });
```

The package has types and works with bundlers. Imported this way, it starts only when you call `init()`. For Angular, see `angular-setup.md`.

If the site has a Content Security Policy, allow the script's host in `script-src` and the endpoint's host in `connect-src`.

## API

- `FormSignal.getResult()` returns the current result without sending it.
- `FormSignal.send('checkout')` scores and sends, for actions that are not forms.
- `FormSignal.getDevice()` returns a promise for the device report, or `null` when that option is off.
- `FormSignal.reset()` starts a new measurement, for example on a route change.
- `onResult(result)` runs whenever a result is sent.

## Result

```json
{ "id": "9f...", "score": 0.65, "behaviourScore": 0.65, "environmentScore": 1,
  "verdict": "suspicious", "reasons": ["fields_focused_not_typed"], "features": { } }
```

`behaviourScore` covers how the visitor moved, typed and filled the form. `environmentScore` covers the browser itself. `score` is the two multiplied, then capped at 0.95. A sub-score of 1 only means no flags in that half.

| `verdict` | Meaning |
|---|---|
| `bot` | Below 0.4 |
| `suspicious` | Below 0.7. A good point for a second check. |
| `nothing_suspicious` | 0.7 or more, and the person clicked, tapped or typed enough to judge |
| `not_enough_data` | 0.7 or more, but too little activity, or no field was filled by the person or their browser |

`software_graphics` is reported but never lowers the score, because remote desktops and older tills have it too.

Reasons with the same cause count once: only the heaviest in each group affects the score.

## Plain Safari on an iPad

`openedIn` says how the page was opened on an iPad or iPhone. It is separate from the score, because a person in Safari is still a person. On other devices it is `null`.

| `openedIn` | Meaning |
|---|---|
| `safari` | The Safari browser |
| `home_screen_app` | An icon on the home screen, including a full-screen web clip |
| `app_web_view` | Inside an installed app |
| `other_browser` | Chrome, Edge, Firefox and similar |

To catch it as soon as the page opens, run this after the script has loaded:

```js
if (FormSignal.getResult()?.openedIn === 'safari') FormSignal.send('opened_in_safari');
```

**Check this on a real iPad first.** Open the demo page through your installed app and then in Safari, and compare the "opened in" row. If both say `safari`, the app uses Safari's own view or a web clip that is not full screen, and no script can tell them apart.

## Disguised browsers

| Reason | What it catches | Alone gives |
|---|---|---|
| `webdriver_hidden` | The browser's automation flag was deleted or replaced by script | 0.20, `bot` |
| `navigator_replaced` | Browser details such as the platform were replaced by script | 0.65, `suspicious` |
| `user_agent_mismatch` | The browser's name, version or system disagree with each other | 0.65, `suspicious` |

Privacy extensions that change browser details can cause the last two for real people. So can a kiosk app that sets its own user agent for a different system.

A bot that turns the flag off when it starts the browser leaves no trace here.

## Fields filled by script

A field that gets content with no user input is flagged. These are not flagged:

- Browser autofill.
- Values already there when the page loads.
- A name and password filled by a password manager.

If your page fills fields after loading, such as a saved address, add `data-formsignal-prefilled` to the form or field. A click, tap or key press in a field shows that someone was in it, not that they filled it.

The weight grows with the share of fields a script filled, not counting prefilled fields and saved logins:

| Form | `score` with no other flags |
|---|---|
| Every field set silently | 0.30, `bot` |
| Every field clicked first, then set by script | 0.65, `suspicious` |
| Every field set by script with synthetic events | 0.65, `suspicious` |
| One address line typed, three fields completed by the page | 0.705, `nothing_suspicious` |
| Postcode typed, city completed by the page | 0.913, `nothing_suspicious` |

A form made only of date pickers looks the same as click-then-inject. Mark it with `data-formsignal-prefilled`.

## Device details

For point-of-sale apps on devices your company owns:

```html
<script src="https://your-cdn.example/formsignal.js"
        data-endpoint="https://your-api.example/signals"
        data-device data-terminal="store-12-till-3" async></script>
```

Each result then has a `device` object:

| Part | What it holds |
|---|---|
| `browser` | User agent, exact browser and system version, device model, languages, full-screen or app mode |
| `hardware` | On managed ChromeOS: serial number, asset ID, location, hostname. CPU cores, memory, graphics chip, touch points, number of cameras, microphones and speakers, USB, HID and serial devices the site already has permission to use |
| `screen` | Size, window, pixel ratio, colour, orientation, pointer type, dark mode |
| `locale` | Time zone, language, calendar |
| `status` | Online, connection quality, battery, storage |
| `fingerprint` | Canvas and audio hashes, installed fonts from a short list |
| `deviceId` | One ID made from the parts that rarely change |

- **Mark scanner and keypad fields.** A barcode scanner types faster than any person, and an on-screen keypad sets values by script. Unmarked, tests scored them `suspicious` (0.40) and `bot` (0.30). Add `data-formsignal-ignore` to the field, or to an element around it, to leave its typing and content out of the score. Pointer checks still apply. If the scanner types with no field selected, put the marker on `<body>`; no typing on that page is then judged.
- **Set `data-terminal` for every device.** Tills of the same model and setup get the same `deviceId`, so the ID alone cannot tell them apart. The name is only a label and can be copied.
- `deviceId` can change after a browser, graphics driver or font update, and it differs between `http` and `https`.
- Anything the browser does not offer is `null`. Safari and Firefox offer less than Chrome, so expect no memory, battery, connection, device model or USB details from an iPad.
- No permission prompt is shown.
- It does not change the score.
- If a form is submitted before collection finishes, `device.complete` is `false`.
- A web page cannot read the IMEI, MAC address or IP address. It can read the serial number only on a managed ChromeOS device, over `https`, in an app your admin policy allows. That part is tested only with a simulated device. Your server sees the IP address of each request.

## Limits

- **A bot that imitates human movement and typing and hides its browser flags gets `nothing_suspicious`.**
- A bot that types something in enough fields, then sets or replaces values by script, can pass. So can one that overwrites a prefilled field.
- Any script on the page can tamper with the measurement.
- Password managers that fill a whole address form can come out as `suspicious`.
- **The result can be forged**, because it is computed in the visitor's browser. Use it to trigger a second check, not a hard block.
- **The weights are starting guesses**, not calibrated on real visitors.
- Activity inside iframes from another site, such as hosted card fields, is not visible.

## Privacy

It never records or sends which keys were pressed or what was typed. To time a key press it holds the key's code in memory until release, and it checks whether a field is empty without keeping the value. It sends the site's origin but not the path or query string, and sets no cookies or storage. With `data-device` on, it also sends details that can identify the device, so keep that option for devices you own, and tell staff if your rules require it. It does send interaction statistics, so check whether your privacy notice needs to mention it.

## Working on it

Edit `formsignal.js`, `index.d.ts` and `demo.src.html`. `npm run build` makes `formsignal.mjs` and `demo.html` from them.

- Test: `npm install`, `npx playwright install chromium`, then `npm test`.
- Publish: raise the version in `package.json` and in `formsignal.js` (two places), then run "Publish package" from the Actions tab or create a release. It goes to GitHub Packages as a private package.
