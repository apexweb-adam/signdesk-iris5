# Submission kit

Ready to paste into the form at sign-speak.com/hackathon#submit. Limits are the form's own, and `tests/submission.test.ts` checks them.

## Before you submit

- [ ] Register and activate API access with your own name, email and country.
- [ ] Run SignDesk once with your key and check that the inspector shows `Live` calls with a `request-id`. Sign-Speak compares entries with its API usage records.
- [ ] Run `npm run record-samples`, so the public demo plays real avatar signing instead of placeholder clips. Commit the result.
- [ ] Record the video with [DEMO_SCRIPT.md](DEMO_SCRIPT.md), upload it to YouTube or Vimeo, and paste the link below.
- [ ] An entry is final once sent. The deadline is December 31, 2026, 11:59 PM ET.

## Project name (100)

SignDesk

## Short description (300)

A sign-first counter for pharmacies, clinics and transit desks. Sign what you need in ASL, check your own words before staff see them, and get an answer you can see: giant text plus a signing avatar. Built on IRIS 5.

## What problem does it solve, and who is it for? (1000)

Picking up a prescription takes a hearing person two minutes. For a Deaf signer it often means passing notes in a second language, lip-reading, or missing a name called out loud. Interpreters are booked for surgery, not for a refill, and a wrong dose or a lost "not" can do harm.

SignDesk is for Deaf and hard of hearing people who sign, and for the staff across the counter. The customer signs. IRIS 5 writes the English. The customer checks it first, with the medicines, numbers and denials it knows underlined, and fixes any line. Only then does staff see it, as a clear card: the request, any danger words, allergies, and what to ask next.

Staff reply with a tap. The answer fills the customer's side in large text and in ASL. If staff type "We will call your name", SignDesk warns that this relies on hearing.

Turns are shown with a pulsing edge, never a sound. "I want an interpreter" and "Emergency" are always one tap away. SignDesk covers short errands. It does not replace interpreters.

## Which parts are new? (1000)

Everything. SignDesk was started from an empty folder during the Submission Period. New work:

- The signer-approves-first flow, with line-by-line fixes that can go back to Sign-Speak as feedback.
- Rules that turn approved ASL translations into an intake card for three places. They never drop a danger word, quote what they do not fully understand, keep allergies apart from medicines, and add later answers to the same card.
- A reply composer that warns about hearing assumptions, jargon and long sentences.
- A typed Sign-Speak client that runs through our server, straight from the browser, or against a simulator.
- A camera recorder with a framing guide, a low-light warning and a visual countdown.
- An API inspector with sanitized calls, latency, request-id and copy as curl.
- A second customer-facing screen, a printed summary, and automatic erasing for shared kiosks.

Not ours: React, Vite, the Atkinson Hyperlegible font and two openly licensed ASL clips, credited in the repository.

## Working prototype (500)

https://apexweb-adam.github.io/signdesk-iris5/ No sign-up. Press "Refill before it runs out" for a labelled, simulated demo in 10 seconds. To run live IRIS 5, press "Demo: add a key" and paste a Sign-Speak key. It stays in your tab. Or run it locally: npm ci, npm run build, npm start.

## Demo video (500)

(paste the YouTube or Vimeo link here)

## How is Sign-Speak's technology integrated? (1000)

Sign-Speak carries both directions of the conversation.

Customer to staff: a camera clip, an upload or a sample goes to POST /v1/sign/translations with iris.5.glance (glimpse, view and gaze can be picked) and a hint for the place, such as a pharmacy counter. SignDesk polls GET /v1/sign/translations/{id}, then shows each returned segment as a line the signer can approve or fix.

Staff to customer: each reply goes to POST /v1/sign/generations (slg.3.md), so the answer is signed by an avatar next to the text.

Learning loop: if the signer agrees, each fixed line goes to POST /v1/feedback with its segment_id and correction.

Soundness: every job has an Idempotency-Key, so a retry is not billed twice. 429, 500 and 503 back off and respect Retry-After. Canceling stops the upload, or cancels the job once it has an id. The server keeps the key, forwards only eight routes, and logs nothing. The inspector shows each visit's last 60 calls with status, latency and request-id.

## Technical verification (1000)

Public repository: https://github.com/apexweb-adam/signdesk-iris5

1. Open the prototype, add a key and press "API inspector". Run any sample. The last 60 calls are listed with method, path, status, latency and Sign-Speak request-id, which you can match against your usage records. "Copy as curl" gives the same call, with your key and video left out for you to fill in.
2. shared/signspeak.ts is the whole client. server/app.ts is the whole proxy.
3. "npm run verify" checks types, builds, and runs the unit, contract and browser tests. The contract tests use a strict stand-in written from your OpenAPI document. The browser tests check AAA contrast on each screen at 1280 and 375 px.
4. Demo mode is labelled as simulated on screen, in the inspector and in the printed summary. It refuses to translate a video it cannot read.

## Code repository link (500)

https://github.com/apexweb-adam/signdesk-iris5

## Product feedback: what worked well? (500)

(edit after your own live run) The docs are precise. The published OpenAPI file, stable error codes and Idempotency-Key made it possible to build and test the full client before the first live call. Having translation, avatar generation and segment feedback in one API is what makes a two-way counter possible.

## Product feedback: what should we improve? (500)

(edit after your own live run) A test key with fixed responses would help teams test in CI without spending credit. A per-segment signal for uncertain names and numbers would help us point signers to the words most worth checking. It would also help if the docs said whether a generated video's file_id can be used as translation input.
