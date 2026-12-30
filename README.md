# SignDesk

A sign-first counter for pharmacies, clinics and transit desks. The customer signs in ASL, checks the words, and only then does staff see them. The answer comes back in very large text and, with a key, in ASL.

Built on [Sign-Speak IRIS 5](https://docs.sign-speak.com) for The IRIS 5 Hackathon.

**Try it live on IRIS 5: https://signdesk-iris5.2-31-119-135.sslip.io/** (no sign-up, no key needed)

The same build on GitHub Pages, https://apexweb-adam.github.io/signdesk-iris5/, has no server, so it plays the recorded runs and says so.

![The customer checks the words before staff see them](docs/confirm.png)

## Try it in 10 seconds

1. Press **Refill before it runs out**.
2. Look at the lines the customer checks. Tap one to change it, then press **Yes, show staff**.
3. On the staff side, press a reply. It fills the customer's side.

You do not need to know ASL. Open **API inspector** to see the calls.

On the live host every sample, camera clip and upload goes to IRIS 5 through the SignDesk server, and the screen says "Translated by IRIS 5". On a static host without a key the samples replay recorded IRIS 5 runs, labelled "Recorded IRIS 5 run". SignDesk never makes up a translation for a video it cannot read. Record yourself in demo mode and it tells you a key is needed.

### Run it live on IRIS 5

Press **Demo: add a key** and paste a Sign-Speak key. The same buttons now call the real API:

| You press | SignDesk calls |
| - | - |
| A sample | `POST /v1/sign/generations` (the avatar signs the script), then `POST /v1/sign/translations` on that video |
| A real signer, the camera or an upload | `POST /v1/sign/translations` with `iris.5.glance`, then `GET /v1/sign/translations/{id}` until it is done |
| A staff reply | `POST /v1/sign/generations`, so the reply is signed too |
| Send my fixes to Sign-Speak | `POST /v1/feedback` for each line the signer changed |

The key stays in the memory of that tab. It is gone when you reload.

## Run it yourself

Needs Node 22.18 or newer.

```bash
npm ci
npm run build
cp .env.example .env   # optional: put SIGN_SPEAK_API_KEY in it
npm start              # http://127.0.0.1:8787
```

`npm run dev` starts the development server with the same backend.

## Why it works this way

**The signer has the last word.** A wrong medicine name or a lost "not" can hurt someone. Nothing reaches staff until the signer approves it. The medicines, numbers, names and denials SignDesk recognizes are underlined, because those are the mistakes that matter.

**Turns are visual.** The side whose turn it is gets a thick pulsing edge and a label. No sound is used anywhere, and the microphone is never opened.

**Staff get a card, not a paragraph.** Fixed rules turn the approved words into a topic, an alert when there are danger words, and next steps. No second AI is involved. The card grows with the conversation, so a birth date sent as a reply lands next to the question it answers. Every row is one of the customer's own sentences, word for word and in order, under a topic such as Medicine or Allergies, or under the staff words it answers. SignDesk does not restate them as facts, so when a customer corrects something, staff read both sentences. Only a plain greeting is left off. A danger word on the rules' lists always raises something, whether the customer says it or answers staff who said it: "I can't walk without chest pain" is an emergency, and even "No" to "Do you have chest pain?" asks staff to check.

**Replies are checked for hearing assumptions.** Type "We will call your name" and SignDesk points out that it relies on hearing. It also flags long sentences and jargon, because English may be the customer's second language.

**An interpreter is always one tap away.** The button is on the customer's side at every step. SignDesk covers the short errand. It does not replace a qualified interpreter.

## How it is built

```
browser ── SignSpeakClient ──┬── SignDesk server ── api.sign-speak.com   (server key, or your key)
                             ├── api.sign-speak.com                      (hosted page with your key)
                             └── simulator in the page                   (no key)
```

One typed client runs against all three, so the demo uses the code a live key uses.

- [`shared/signspeak.ts`](shared/signspeak.ts): the client. Job polling with backoff, `Idempotency-Key` on every translation and avatar job, `Retry-After`, deadlines, upstream cancel, and one sanitizer for everything the inspector shows.
- [`shared/simulator.ts`](shared/simulator.ts): answers only for the bundled samples.
- [`shared/intake.ts`](shared/intake.ts): the rules behind the card.
- [`server/app.ts`](server/app.ts): the proxy. Forwards eight routes and two model families, limits calls per address, accepts only this app's own requests and jobs on a shared key, passes `request-id` back, and logs nothing. It has no login, so put your own access control in front before you host it with a server key.
- [`src/`](src): the interface. React, with no other runtime library.

`npm run record-samples` uses a key to replace the placeholder sample clips with avatar signing and the words IRIS 5 returned for it. This was done on December 30, 2026: the three samples are Sign-Speak avatar signing, and demo mode replays the recorded IRIS 5 results, labelled "Recorded IRIS 5 run". The thirteen staff replies are avatar videos too.

## Accessibility

- All text is at least 7:1 (WCAG AAA). Automated tests check this on every screen at 1280 and 375 px.
- Status is always shown by text and shape as well as color.
- Everything works by keyboard. Main targets are 48 px or larger.
- Motion stops when the system asks for reduced motion.
- The camera view has a framing guide, a low-light warning, a visual 3-2-1 and a visual time bar.
- The font is Atkinson Hyperlegible Next, made for readability by the Braille Institute.

## Privacy

- The conversation stays in the tab. It is erased when the visit ends, the tab closes, or nobody touches it for six minutes. A visual warning comes one minute before.
- The camera records video only, never sound. An uploaded file is sent as it is. A clip leaves the device only when it is sent for translation.
- Clips go to Sign-Speak, which keeps results for 30 days ([docs](https://docs.sign-speak.com/guides/jobs)). A real deployment in health care needs its own agreement with Sign-Speak.
- Corrections go to Sign-Speak only if the signer ticks the box.

## Tests

```bash
npm run verify   # types, build, unit and contract tests, browser tests
```

The integration tests run against a strict stand-in written from Sign-Speak's published OpenAPI document. It rejects unknown fields, unknown models and reused idempotency keys. Browser tests need Chromium: `npx playwright install chromium`, or set `PW_CHROMIUM` to one you have.

## Limits

- IRIS 5 can be wrong. That is why the signer checks every line.
- The rules read English phrases they know, and miss a danger said in words that are not on their lists. The topic at the top and the next steps are a guess from those phrases, so staff should read the sentences. "No alert" means no known danger words, not that the customer is fine.
- Live calls were run with a real key on December 30, 2026. Job ids, latency and outputs are in [`docs/live-evidence/`](docs/live-evidence/README.md).
- The interface has not been tested with Deaf customers at a real counter yet. That is the next step, and it should shape what changes.

## Credits

Sample clips are listed in [`public/samples/CREDITS.md`](public/samples/CREDITS.md). Code is under the [MIT license](LICENSE).
