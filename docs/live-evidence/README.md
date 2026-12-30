# Live Sign-Speak API evidence

Real calls from SignDesk's server-side key to `https://api.sign-speak.com/v1` on December 30, 2026, between 09:58 and 10:11 Budapest time (CET). No key, video bytes or signed download URL is stored here.

## Calls

| What | Endpoint | Job | Result | Time |
| - | - | - | - | - |
| Real signer, Richard Goodrow, `real-book.mp4` (14.0 s) | `POST /v1/sign/translations`, `iris.5.glance` | `slrtx_d1b80ac78a02424db0d8aea08c8ff489` | "Books. My daughter and I read a book every day. B-O-K." Confidence 0.99. The author publishes "BOOK. B-O-O-K. My daughter and I read everyday together. BOOK." | 23 s from create to done |
| Staff reply "Your refill will be ready in 20 minutes." | `POST /v1/sign/generations`, `slg.3.md` | `slggen_fd811e3b79bb4ec0bd30530490108f7f` | Avatar video, 2.4 s, `file_971a0d247dbb4488aad1419f8466e2dd` | 3 s |
| Pharmacy script signed by the avatar | `POST /v1/sign/generations`, `slg.3.md` | `slggen_d5151c9f75a94dd7bb21fc39253277d1` | Avatar video, 9.8 s | 9 s |
| That avatar clip translated back (the sample flow) | `POST /v1/sign/translations`, `iris.5.glance` | `slrtx_faeaa2fd81654556b9584c14db05afe2` | "Hello, I'm Deaf. I need to refill my Lion Cop Rill, 10 milligrams. I have two refills left. I'm allergic to penicillin. Please text me when it's ready." Confidence 0.84 | 32 s including polling |
| Feedback on its first segment | `POST /v1/feedback` | `fb_06b116055aaa41f7b95411a7d07291b6` | 201 | 712 ms |
| Real signer, Amy E. Peterson, CDI, `real-cdc.mp4` (14.0 s) | `POST /v1/sign/translations`, `iris.5.glance` | `slrtx_e2f22e5c88264ab79fd782f24e7b8fa7` | "Children and adults respond to COVID-19 differently." Confidence 0.76 | 26 s including polling |
| Three samples recorded with `npm run record-samples` | generation, then translation | `slrtx_8053ed7d668248a698ac397c05710cf3`, `slrtx_d8ca49629c314e3c8e0f6fa5f543773b`, `slrtx_9cd2aab1b7ad49c79ecc1ee171901b0c` | See `recorded-samples.json` | |
| Thirteen staff replies signed by the avatar | `POST /v1/sign/generations` | see `list-generations.json` | `public/samples/replies/*.mp4` | |

Account usage after these runs: 136.3 input seconds of the 36,000 second rolling 30 day quota, 2.39 credits.

## What the live runs showed

IRIS 5 read the real signers well. On avatar signing it made mistakes that matter at a counter: "lisinopril" came back as "Lion Cop Rill", "two pills left" as "two refills left", "Dr. Rivera" as "my doctor", and "My chest has felt tight" as "I've had a funny feeling". This is why SignDesk shows every line to the signer for checking before staff see it.

## Files

- `live-calls.json`: every request and response of the first session, with status, latency and Sign-Speak `request-id`.
- `live-summary.json`: one entry per job with ids, timings, text, segments and usage.
- `recorded-samples.json`: the recorded sample runs bundled in the app (`src/recorded.json`).
- `list-translations.json`, `list-generations.json`: the key's job lists as Sign-Speak returns them.
- `usage-after.json`: `GET /v1/usage` after the runs.

## Hosted live run

hosted-live-run.json is a browser run of the hosted app at https://signdesk-iris5.2-31-119-135.sslip.io/ on December 30, 2026, 10:21 CET. Pressing "Refill before it runs out" sent POST /api/v1/sign/translations through the SignDesk server, which holds the key. Sign-Speak answered 202 with job slrtx_40e0ae8a433143fa8a3dc6a51b7f5552 (request-id req_a0f4d4069a784a889c1c4269eebbd255) and finished with "Hello, I'm Deaf. I need to refill my lisinopril, 10 milligrams. I'm allergic to penicillin. Please text me when it's ready." The screen labelled it "Translated by IRIS 5". The key is not in the page.
