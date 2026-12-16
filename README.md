# Enquiry Desk: thread-aware enquiry linking

A React prototype of the Leads → Enquiries screen. When a brand starts a **new email thread** instead of replying, the platform still works out which enquiry it belongs to. It shows the new thread under a divider in the conversation, feeds it into the AI context, and asks a human to confirm. No email is sent automatically and no real email is used.

```bash
npm install
cp .env.example .env.local   # then set GEMINI_API_KEY (never commit it)
npm run dev        # http://localhost:5173
npm test           # unit tests + linking and grounding evals (no API calls)
npm run eval:llm   # evaluates the real Gemini calls; writes src/llm/llm-eval-results.json
```

## What is rules and what is Gemini

| Part | How |
| --- | --- |
| Linking a new thread to an enquiry, identity / company / artist detection, safety rules | Deterministic rules (`src/engine`). Explainable, testable, no API calls. |
| Summary + draft reply | **Gemini** (`/api/llm/draft`), from the context packet. Rules template only if Gemini is unavailable, and labelled. |
| Second opinion on review-queue items | **Gemini** (`/api/llm/judge`). Advisory only: nothing links until a person clicks. |
| Groundedness | Rules check every Gemini output: amounts and dates must come from the emails, cited emails must contain the cited figures, floor, other artists, placeholders. |

**Provider chain:** Gemini (primary model → fallback models) → **Grok** (only if `XAI_API_KEY` is set; xAI's API is paid / credit-based) → the rules template. The UI labels which one wrote each draft or opinion.

The key stays on the server: `server/llmPlugin.ts` runs inside the Vite dev/preview server and reads `GEMINI_API_KEY` from `.env.local`. The browser only calls `/api/llm/*`. Model: `GEMINI_MODEL` (default `gemini-flash-latest`), with `GEMINI_FALLBACK_MODELS` (default `gemini-flash-lite-latest`) on rate limits, overload or timeouts. The free tier allows about 20 requests per model per day. For production, put the route behind a real backend.

| Route | What it is |
| --- | --- |
| `/leads/enquiries/:id` | The main screen: negotiation, threads with dividers, AI summary, human-approved draft |
| `/mail` | **Mockmail**, a local mail server. Send as any external sender, in-thread or as a new thread. Pre-built scenarios by category, plus **Deliver all scenarios**. |
| `/leads/review` | Review queue: every non-header decision, with ranked candidates, feature scores, guardrails and the pipeline trace |
| `/evals` | 13 labelled scenarios, metrics, a threshold sweep, and production feedback (human overrides) |
| `/leads/all-emails`, `/leads/outbox`, `/leads/settings` | Thread→enquiry mapping, sent mail, thresholds and internal domains |

Open `/mail` in a second tab. The two tabs share state through `localStorage`, so mail you deliver shows up in the platform straight away.

## Pipeline (`src/engine/linker.ts`)

```
Ingest → Header match → Extract → Guardrails → Retrieve → Score → Rank → Classify → Human review
```

1. **Header match** (deterministic): `In-Reply-To` / `References` point to a known message, so it is the same thread. This wins even if the subject changed.
2. **Extract**: sender, org domain, artist and brand mentions, ₹ amounts (₹1,77,000 / 9.4L), deliverables, phone numbers, quoted history (`On … wrote:` / `>`), "new campaign" language. Forwarded mail from a teammate is unwrapped to the original sender.
3. **Score** each open enquiry on 10 weighted features, minus 3 penalties:

| Feature | Weight | Notes |
| --- | --- | --- |
| Sender | 0.23 | exact address 1.0 · same display name 0.6 · mentions a known participant 0.4 |
| Artist | 0.21 | name/alias mentioned |
| Org domain | 0.12 | 0 for free-mail and internal domains; 0.5 when the domain is shared across artists |
| Quoted history | 0.12 | token containment of the quoted block vs **every** email on the enquiry (not only the latest) |
| Brand | 0.09 | |
| Topic terms | 0.08 | words in the new email that appear in **only this enquiry's** history. Grows with thread length. |
| Commercials | 0.05 | amount within 15% of an offer, or the same deliverables |
| Subject | 0.04 | Jaccard after stripping Re:/Fwd: |
| Phone | 0.03 | signature phone |
| Recency | 0.03 | |
| *Artist conflict* | −0.35 | mentions a different artist |
| *Closed* / *New-brief language* | −0.10 each | |

4. **Classify**
   - `auto_link`: score ≥ 0.62 **and** margin over #2 ≥ 0.15 **and** ≥ 2 independent strong signals, with no multi-artist, new-brief or internal-sender flags. The thread is attached *provisionally*. Replies stay blocked until a human confirms.
   - **Sole-conversation rule**: if the sender's exact address is on exactly one open enquiry, that enquiry ranks first, and ≥ 3 strong signals agree, the auto-link bar drops to 0.50. This is the "10 emails in one thread, then they start a fresh email" case. Contradictions (new-brief language, multiple artists, ambiguity) still force review.
   - `review`: score ≥ 0.35. The thread is **not** attached. A banner appears on the likely enquiry and the item sits in the review queue.
   - `new_enquiry`: anything lower. A provisional enquiry is created; a human confirms it, links it elsewhere (the provisional enquiry is then removed), or marks it as not an enquiry.

## Email stream replay (from an empty inbox)

`src/data/stream.ts` holds 27 emails with a hidden true conversation each, including `yash.thakur@copods.co` as Nike's agency on Nike × Prateek and later on his own Copods offsite enquiry. `src/engine/simulate.ts` replays them and grades every placement. Current result: **8/8 enquiries, 0 wrong attachments, 0 duplicates, 16/16 review clicks were confirmations**, with a reviewer and without one. Run it in the app (mock mail server → *Replay email stream from an empty inbox*), see it on the Evals page, or run `npm test`.

## Long threads → new thread (the core problem)

Seed enquiry **e9, adidas × Anuv Jain**, is a 10-email negotiation in a single thread (₹3.5L → ₹4.2L, usage rights, whitelisting, Bandra shoot). The scenarios in `/mail` prefixed **Long thread** cover:

| Case | Expected |
| --- | --- |
| 11th reply in the same thread | header match |
| New thread from the same sender, **artist never named** ("PO + call sheet") | auto-link, via sender + exclusive domain + the agreed ₹4,20,000 + topic terms (Superstar Sessions, whitelisting, Bandra) + the sole-conversation rule |
| New thread from a colleague not on the 10 emails | review |
| New thread from a phone that dropped headers, quoting **email #5** | auto-link (quotes are matched against the whole history) |
| Same sender, explicitly a different campaign / artist | new enquiry |

How a long history stays usable:
- **UI**: long threads fold (first email · "N earlier emails" · latest 3). Each thread divider shows a digest: count, date range, offer range, topics.
- **AI context**: per-thread digest. Threads over 6 emails keep the latest 4 verbatim, and older ones become one line each with their offer amount, so the model gets the whole negotiation without the whole inbox.
- **Negotiation**: offers from every thread go into one timeline. A colleague restating the current number does not create a duplicate offer.

## Same-context rules (so a new email joins its enquiry instead of creating a new one)

| Situation | Parameter used | Outcome |
| --- | --- | --- |
| Original contact is on To/Cc of a new thread | `sender` = 0.7 for a known participant on To/Cc (strong) | linked / review |
| Client dropped the reply headers but kept the subject | identical normalized subject = strong signal | auto-link |
| Artist misspelt ("Prateik Kuhaad") | typo-tolerant match (1 edit for 5–7 letters, 2 for 8+, same first letter; names under 5 letters must be exact) | treated as the artist |
| Weak evidence, but the **same brand × artist** as an open enquiry | **No-duplicate rule**: never creates a second live enquiry for a brand × artist pair unless the email says it's a new brief | review, pointing at the existing enquiry |
| PR or media agency writing for the brand | same no-duplicate rule | review → existing enquiry |
| Rejected or archived deal comes back | links to it, but reopening always needs a human | review |
| Out-of-office or auto-reply without headers | never creates an enquiry, never auto-links | review |

## Groundedness

- Every ₹ figure in a generated draft must be one of: an offer, an amount in the emails, the rate-card total, the floor, or the computed counter. Otherwise sending is **blocked** for AI-written text, and you get a warning once a human has edited it.
- Dates in a draft (e.g. "14th September") must appear in the conversation, otherwise you get a warning.
- The summary lists its sources: each number links to the email it came from (sender, time, thread).
- The `/evals` page shows **Draft groundedness**: drafts are generated for every seed enquiry and after every scenario (33 drafts), and each is checked.

## Guardrails

- **Linking**: free-mail domain, internal domain (e.g. `copods.co`/`oml.in`), shared org domain, multiple artists, new-brief language, low-signal (likely spam), ambiguous margin, single strong signal.
- **Drafts**: amount below the artist's floor, other artist named, new recipient, unfilled placeholder, replying into an unconfirmed thread link. Sending also requires ticking "I've reviewed this reply".

## Evals

`src/engine/scenarios.ts` holds labelled cases: same-thread reply, edited subject, new thread from the same sender, forwarded by a teammate, quoted history from a new address, colleague at the same company, personal Gmail, explicit new brief, same company with a different artist, same artist with a different brand, two artists, a different enquiry's new thread, and spam. The key metric is **Unsafe auto-links = 0**, meaning nothing is attached to the wrong enquiry without a human. Every human override in the review queue is a new labelled example to add here.

## Where a real system would go next

- Add an embedding-similarity feature and learn the weights (e.g. logistic regression) from logged human decisions.
- Replace Mockmail with Gmail/Graph webhooks and keep `ingest()` as the single entry point.

## Deploy to Vercel

The app is a static Vite build plus one serverless function for the AI route.

- `api/llm/[action].js` serves `/api/llm/status`, `/api/llm/draft` and `/api/llm/judge`. It is **generated** from
  `server/vercelEntry.ts` (shared logic in `server/llmCore.ts`) by `npm run build:api`, because Vercel's Node runtime
  cannot resolve the extensionless TypeScript imports in `src/llm`. Re-run `npm run build:api` and commit the result
  whenever you change `server/` or `src/llm/`.
- `vercel.json` sends every non-API path to `index.html`, so links like `/leads/enquiries/e1` open directly, and
  gives the function up to 120 s (Gemini retries and fallbacks).

Steps:

1. In Vercel: **Add New → Project → Import** this GitHub repo. Framework, build command and output folder are read from `vercel.json`.
2. **Settings → Environment Variables**: add `GEMINI_API_KEY` (optionally `XAI_API_KEY`, `GEMINI_MODEL`, `GEMINI_FALLBACK_MODELS`) for Production and Preview, then redeploy.
3. Turn on **Settings → Deployment Protection**: the AI route has no login, so anyone with the URL could use the key's quota.

Data lives in each visitor's browser (localStorage), so every visitor gets their own demo data.
