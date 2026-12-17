# n8n-nodes-fiwano

n8n verified community node for **[Fiwano](https://fiwano.com)** — a unified messaging API for **WhatsApp, Instagram DM, and Facebook Messenger**.

## What is Fiwano?

Fiwano is a verified Meta Tech Provider that abstracts the complexity of WhatsApp Cloud API, Instagram Messaging API, and Facebook Messenger API into a single, consistent REST API. Connect your Meta-verified business accounts once via simple Facebook auth — no Meta developer portal, no app creation, no Meta app review.

**Fiwano is a messaging API, not a full Meta platform API.** It does one thing well: receive inbound messages and send replies (plus WhatsApp templates) across WhatsApp, Instagram DM, and Messenger. It deliberately stays out of comments, posts, stories, ads, and page analytics — just conversations with people.

Key benefits:
- **Official Meta APIs only** — built on WhatsApp Cloud API, Instagram Messaging API and Facebook Messenger API. No browser automation, no unofficial client simulation, no account ban risk. Production-safe at any scale.
- **One API for three channels** — identical request format across WhatsApp, Instagram DM, and Facebook Messenger
- **Real-time webhooks** — incoming messages and delivery statuses delivered to your endpoint, HMAC-signed
- **WhatsApp template management** — create, manage, and send approved templates directly from the API
- **Secure by default** — tokens encrypted at rest, message content is not stored permanently

Built for AI assistants, CRMs, helpdesks, and any product that needs conversational messaging at business scale.

**[7-day free trial](https://fiwano.com/auth/login) — no credit card required.**

## License Tiers

One license covers a slot bundle: **1 WhatsApp + 1 Instagram + 1 Facebook Messenger** channel, with unlimited messages.

| Tier | Monthly | Capabilities |
|------|---------|-------------|
| Starter | $12 | Text messages in/out and delivery statuses |
| Pro | $19 | Everything in Starter + inbound media and files, outbound media via HTTPS URL (signed URLs supported), interactive messages (buttons, cards, quick replies, lists), read receipts and typing indicator, WhatsApp template management and sending |

New accounts start with a **7-day free trial on the Pro tier** (full functionality).

## Nodes

| Node | Type | Description |
|------|------|-------------|
| **Fiwano** | Action | Send messages, manage channels, check subscriptions and available slots, WhatsApp templates, contact profile enrichment, redirect URIs |
| **Fiwano Trigger** | Webhook Trigger | Receive incoming messages and delivery status webhooks |

### Action node — operations

| Resource | Operations |
|----------|-----------|
| Message | Send Text, Send Media, Send Interactive (buttons, cards, quick replies, list), Send Template (WhatsApp), Mark as Read (read receipt and typing indicator) |
| Channel | Get Many, Get, Generate Setup URL, Exchange Setup Code, Update (webhook settings + subscription binding), Register Number (WhatsApp), Deactivate |
| Media | Download (saves received file as binary data, named as the original file) |
| Contact | Get Profile (Instagram, Facebook — enriches sender with name, profile picture, follower count) |
| Template | Get Many, Get, Create, Update, Delete (WhatsApp only) |
| Redirect URI | Get Many, Add, Delete |
| Subscription | Get Many (subscriptions with an optional status filter, the channels on each, available slots by channel type and tier, credit balance of a prepaid subscription) |

### Trigger node — events

The trigger starts your workflow for any of these events:

| Event | Channels |
|-------|---------|
| `message.received` | WhatsApp, Instagram, Facebook |
| `message.echo` | WhatsApp (Coexistence only), Instagram, Facebook |
| `message.delivered` | WhatsApp, Instagram, Facebook |
| `message.read` | WhatsApp, Instagram, Facebook |
| `message.sent` | WhatsApp |
| `message.failed` | WhatsApp, Instagram, Facebook |
| `conversation.referral` | Instagram, Facebook |

Choose the events in the trigger's **Event Types** — a new trigger starts with **Message Received** only; nothing you have not selected is delivered. HMAC-SHA256 signature verification is built in.

---

## Installation

Fiwano is [verified by n8n](https://n8n.io/integrations/fiwano/) and can be installed directly from the n8n editor by an instance owner or admin.

### n8n app (verified community node)

1. Open the editor canvas and open the nodes panel with **+** or **N**.
2. Search for **Fiwano**.
3. Select **Fiwano** under **More from the community**.
4. Click **Install**.
5. Add the **Fiwano** or **Fiwano Trigger** node to your workflow.

See n8n's [verified community node installation guide](https://docs.n8n.io/integrations/community-nodes/installation/verified-install/) for details. On n8n Cloud, installation may need to be enabled by the instance owner in the Cloud Admin Panel. On self-hosted n8n, the related community-node settings are controlled by environment variables.

### Manual install fallback

Use manual npm installation only when the in-app verified-node installation is unavailable in your environment.

#### Self-hosted npm


```bash
mkdir -p ~/.n8n/nodes
cd ~/.n8n/nodes
npm install n8n-nodes-fiwano
# Restart n8n
```

### Self-hosted Docker

No custom image required — install Fiwano in-app via **Settings → Community Nodes** (or the nodes panel above). The package is stored in the n8n data volume, so keep `~/.n8n` (`/home/node/.n8n` in the official image) on a persistent volume and it survives restarts and upgrades.

To bake it into a custom image instead, follow n8n's [community-node installation guide](https://docs.n8n.io/integrations/community-nodes/installation/).

---

## Credentials

1. [Sign up at fiwano.com](https://fiwano.com/auth/login) and create an API key in **API Keys**
2. In n8n: **Credentials → Add → Fiwano API** → paste the key (starts with `mip_live_`)
3. *(Optional)* Set a **Webhook Secret** on the credential to reuse one HMAC secret across all workflows — the trigger and the **Exchange Setup Code** / **Update** operations fall back to it when their own secret field is empty.

All Fiwano action nodes use this credential. The **Fiwano Trigger** node works without credentials in manual mode (it only verifies the webhook signature you configure per-channel). Add the same credential to the trigger **only** if you want it to auto-register its webhook on your channels — see [Setting Up the Trigger](#setting-up-the-trigger-webhooks).

---

## Connecting a Channel

Two ways to connect a channel — pick based on **whose** channel it is:

- **Your own channels** → the [Fiwano portal](https://fiwano.com) UI (no code). Simplest when you just need your own WhatsApp / Instagram / Facebook in your automation.
- **Your customers' channels** → the API (the nodes below, or the [Connect a Channel workflow](#example-workflows)). This embeds a "connect your channel" step into your own product, so an external client authorizes their own Meta account through *your* interface — they never need a Fiwano account.

The API flow runs once per channel (WhatsApp number / Instagram account / Facebook Page). The user connects the channel in Meta's window: Embedded Signup for WhatsApp, Facebook Login for Business for Instagram and Facebook.

1. Add a **Fiwano** node → Resource: **Channel** → Operation: **Generate Setup URL**
   - Select channel type, provide your redirect URI (must be registered via **Redirect URI → Add**)
   - Run the node → copy the `setup_url` from the output
2. Open that URL in a browser and connect the channel in Meta's window
3. Add another **Fiwano** node → **Channel → Exchange Setup Code**
   - Paste the `code` from the redirect URL query parameter — it is single-use and short-lived, so exchange it promptly
   - On failure the redirect carries `error` instead: `access_denied` (user cancelled or did not complete the Meta dialog), `slot_occupied` (the user connected a *different* Meta account than the one holding your subscription slot — `message` names the channel to reconnect or release), `session_expired` (the setup URL expired; generate a new one) or `setup_failed` (anything else). **Branch on `error` only** — the companion `message` is free-form English for display and may change
   - Optionally set `webhook_url` and `webhook_secret` in Additional Fields
4. The response contains `channel_id` — save it for all subsequent nodes

The same **Generate Setup URL** operation also **reconnects** an inactive channel — there is no separate reconnect operation. Run the flow again for the same Meta account and Fiwano updates the existing channel, so **Exchange Setup Code** returns the channel ID you already stored.

Alternatively, manage everything from the [Fiwano portal](https://fiwano.com) UI.

### Turning webhook delivery off

**Channel → Update** → additional field **Clear Webhook URL** removes the webhook from a
channel. Event delivery stops until a URL is set again; the channel keeps its secret and
its event selection, so restoring is just setting the URL back.

Leaving the **Webhook URL** field blank does *not* clear it — clearing is always the
explicit toggle.

An **Update** with nothing to send — no field added, or only empty text fields and
switched-off toggles — fails with *Nothing to update* before any request is sent. To update
only some items, put an IF node before it.

### Channel health

Every channel returned by **Channel → Get** and **Channel → Get Many** carries `health`.
`health.status` is `ok`, or `action_required` when Meta no longer lets Fiwano work with
the account or number (access or a permission revoked, a WhatsApp number removed, an
account blocked by Meta); `health.reason` is Meta's error text and `health.since` when it
was detected. The channel stays active, but sends may fail until the cause is fixed in
Meta or the same account is connected again with **Generate Setup URL**. A scheduled
workflow that checks `health.status` can alert you. See
[Channel health](https://fiwano.com/documentation/channels#channel-health).

**WhatsApp number not registered.** Sometimes Meta does not accept the registration of a
new WhatsApp number — for example, when it already has a two-step verification PIN. Fix it
without reconnecting: **Channel → Register Number**. Run it without a PIN first; on
`whatsapp_pin_incorrect`, ask the number's owner for its current 6-digit PIN and run it
again with **PIN** added in Additional Fields. Meta allows only a few attempts per number, and a wrong PIN uses
one. On success the node returns the channel with `health.status: ok`. See
[Registering a WhatsApp number](https://fiwano.com/documentation/channels#registering-a-whatsapp-number).

### Subscription slots

Each subscription grants **one slot per channel type** — one WhatsApp, one Instagram, one Facebook. Use **Subscription → Get Many** to see what is free:

- `available_slots.<channel_type>.total` is how many more channels of that type can be connected right now; `> 0` means a **new** one can.
- It does **not** gate reconnecting an inactive channel: a deactivated channel keeps its slot, and that reserved slot is what lets you bring it back.
- `channels` on each subscription lists every channel bound to it, connected or not. The reverse lookup is `subscription.id` on the channel itself in **Channel → Get Many**. (`assigned_channels`, the older per-slot view, is deprecated — read `channels`.)
- By default the list includes expired, canceled and frozen subscriptions. Add **Filters → Status** to narrow it — it starts with *Active*, the subscriptions that can carry channels. The filter narrows `subscriptions` and `total` only; `active_total` and `available_slots` always describe the whole account.

**Prepaid subscriptions** (`source: "prepaid"`) have no slots: one holds any number of channels of each type and is charged in credits per day. Its `prepaid` object carries `balance_credits` and `daily_cost_credits`, `expires_at` is a forecast of how long the balance lasts, and `assigned_channels` is `null`. Its credits are shared by all channel types, so the `available_slots` numbers of different types do not add up. See [Prepaid subscriptions](https://fiwano.com/documentation/subscriptions#prepaid-subscriptions).

**Generate Setup URL** tells you when a connect cannot go ahead: HTTP `402` means the account has no active subscription at all; HTTP `409` means subscriptions exist but every slot of that channel type is taken — the error lists the channels holding them, so you know what to reconnect or release. When a prepaid subscription would take the channel, the error is `402` `insufficient_credits` (buy credits, then retry) or `409` `channel_limit_reached` (the limit for that type is reached); the same errors come from **Channel → Update** when you move a channel onto a prepaid subscription. (In the API a *subscription* is what the portal's Billing page calls a *license* — same thing.)

**Deactivate is a soft delete.** It stops the channel sending and receiving, but keeps its ID, history and **its subscription slot**. Deactivating alone does not free a slot.

To actually replace a channel, release the slot in a second step with **Channel → Update** → **Release Subscription Slot**:

```
Channel → Deactivate            (channel_id = old channel)
Channel → Update                (channel_id = old channel, Release Subscription Slot = true)
Channel → Generate Setup URL    (user connects the new Meta account)
Channel → Exchange Setup Code   (new channel takes the freed slot)
```

Setting **Subscription ID** to an actual ID instead **moves** the channel to that subscription — no downtime, and the channel does not have to be deactivated first. An empty Subscription ID is ignored; releasing is always the explicit toggle.

> **Releasing a slot is effectively permanent.** Once another channel takes the freed slot, the released one can no longer be reconnected until a slot is free again. Treat it as retiring that channel, not pausing it. Moving a channel to a **Starter** subscription stops media and template sending immediately.

---

## Setting Up the Trigger (Webhooks)

The **Fiwano Trigger** node starts a workflow when a message arrives on your channel. There are two ways to wire it up.

### Option A — Automatic setup (recommended)

Let the trigger register its own webhook on your channel(s).

1. Add **Fiwano Trigger** and add your **Fiwano API** credential to it (needed for the auto modes — they error at activation if it's missing)
2. Set **Webhook Auto-Setup**:
   - **All Active Channels** — wire every connected channel (WhatsApp + Instagram + Facebook) that isn't already pointing elsewhere to this one trigger. One flow, three platforms.
   - **Specific Channel** — register on a single **Channel ID** (takes it over even if it already has a webhook).
3. Choose **Event Types** — these are **written to** each channel's `webhook_events` (overwriting what was there). Leave it empty to have auto-setup wire only the URL and **leave the channel's existing events unchanged** (manage them in the portal or via **Channel → Update**). New nodes start with `message.received` selected.
4. *(Recommended)* Set a **Webhook Secret** to verify incoming signatures — preferably on the **credential** (reused everywhere; see [Credentials](#credentials)). To override it for one trigger, set **Webhook Secret** on the trigger's **Settings** tab; the Parameters tab then shows a note that an override is active.
5. **Save and activate** the workflow — the trigger PATCHes the channel(s) with its webhook URL, events, and secret. Deactivating clears the webhook URL again (in "All" mode, only on channels still pointing at this trigger).

Auto-setup requires n8n's **Production URL** to use HTTPS and not point to
`localhost`, `127.0.0.0/8`, or `::1`. If n8n resolves an HTTP or loopback
Production URL, activation stops before changing any Fiwano channel and tells
you to configure `WEBHOOK_URL`, restart n8n, or use Manual setup. A domain that
merely contains the word `localhost` (for example `localhost.example.com`) is
not treated as localhost.

### Option B — Manual setup

Set **Webhook Auto-Setup** to **Manual** (no credential needed on the trigger).

1. Create a workflow, add **Fiwano Trigger**, choose event types (default: `message.received`)
2. **Save and activate** the workflow — n8n assigns a permanent webhook URL
3. Open the **Fiwano Trigger** node and copy its **Production URL** (format: `https://your-n8n.example.com/webhook/<uuid>`)
4. In a **Fiwano** node → **Channel → Update**, set the fields below, then execute the node once:
   - `channel_id` — your channel
   - `webhook_url` — the Production URL from step 3
   - Leave `webhook_secret` empty to auto-generate one, or provide your own
5. The response includes `webhook_secret` — copy it into the **Webhook Secret** field on the credential, or on the Trigger node's **Settings** tab
6. Re-save the workflow

> **n8n must be publicly accessible.** Fiwano delivers webhooks over the internet. Local `localhost` won't work — use a reverse proxy, ngrok, or n8n Cloud.

> **Event filter vs. channel subscription.** The trigger's **Event Types** filter is applied on the n8n side (empty = process every event that arrives). In **automatic** setup the same selection is also **written to** the channel's `webhook_events`, overwriting what was there — **except when it's empty**, in which case auto-setup leaves the channel's events untouched and you configure them yourself (portal or **Channel → Update**). In **manual** setup, make sure the events you enable on the channel match what the trigger expects.

> **When auto-setup runs.** Only on workflow **activation / deactivation** (and when n8n restarts active workflows) — never per message, so it adds no per-message overhead.
>
> - **Non-destructive, and silent about it.** "All Active Channels" only wires channels that aren't already pointing somewhere else; a channel wired to another URL is left alone — **and the workflow still activates without an error**. So if one channel isn't responding, check whether its webhook points elsewhere. To take a channel over deliberately, clear its webhook or use **Specific Channel**.
> - **Deactivating removes the webhook** from the channels pointing at this trigger — it clears the webhook URL only, it does not delete the channel, messages, or any data. While deactivated, inbound events are **neither relayed nor stored** — reactivate to resume delivery.
> - **Clean up before removing.** Deactivate the workflow (don't just delete it, and don't remove the credential first) so the trigger can clear the webhook. If cleanup can't run, a channel keeps pointing at an inactive n8n URL and Fiwano will log delivery failures and email you until you clear it (via **Update** or the portal).
> - Connect a new channel after activating? Re-activate the workflow so it gets wired.

### Webhook Payload Structure

Every event from Fiwano follows the same top-level shape:

```json
{
  "event": "message.received",
  "channel_id": "a1b2c3d4e5f67890",
  "channel_type": "whatsapp",
  "timestamp": "2025-01-15T10:30:00Z",
  "data": { ... }
}
```

Key fields available in expressions after the trigger:

| Expression | Value |
|---|---|
| `{{ $json.channel_id }}` | Channel that received the message |
| `{{ $json.channel_type }}` | `whatsapp` / `instagram` / `facebook` |
| `{{ $json.data.from }}` | Sender ID — use as `recipient` when replying. WhatsApp: the phone number, or the WhatsApp user ID (e.g. `US.12345678901234567890`) when WhatsApp does not share the phone |
| `{{ $json.data.user_id }}` | Who the user is — store it as the contact key. WhatsApp: the WhatsApp user ID (can be `null`); Instagram / Facebook: the same IGSID / PSID as `from` |
| `{{ $json.data.from_name }}` | Sender name (WhatsApp only; `null` on Instagram/Facebook) |
| `{{ $json.data.text }}` | Message text (for `type: text` messages) |
| `{{ $json.data.button_id }}` | Present only when the user tapped a button, quick reply or list row: the ID you set (see below) |
| `{{ $json.data.type }}` | `text`, `image`, `audio`, `video`, `document`, `share`, or `unsupported` (see below) |
| `{{ $json.data.reply_to.message_id }}` | Present when the user replied to a specific message: the id you already hold for it — your send's `message_id` (UUID) or the `data.message_id` of an earlier inbound message (see below) |
| `{{ $json.data.reply_to.story.url }}` | Instagram reply to your story: the story media link; `reply_to.story.id`, `.expires_at`, `.link_url` alongside |
| `{{ $json.data.share_type }}` | On `type: "share"` — `post`, `reel`, or `story_mention` |
| `{{ $json.data.share.url }}` | On `type: "share"` — link to the shared post / reel / story; `share.expires_at` is set for story mentions only |
| `{{ $json.data.media.media_id }}` | ID to download file via `GET /api/v1/media/{media_id}` (Pro license) |
| `{{ $json.data.media.voice }}` | `true` for WhatsApp voice messages (boolean, WA only; omitted for IG/FB) |
| `{{ $json.data.media.sticker }}` | `true` when the image is a sticker (WhatsApp WebP, Facebook); omitted for ordinary photos. Instagram stickers arrive as plain GIF images without it |
| `{{ $json.data.media.sticker_id }}` | Facebook only — Meta's sticker id; send it back with Media Type `sticker` |
| `{{ $json.data.media.download_url }}` | Authenticated download URL — fetch with your `X-API-Key`. `null` if the file is unavailable: the download from Meta failed or the file is over 10 MB (`file_size` still shows its real size). Any file type is delivered. **Cannot be used directly as `media_url` for outbound sends** — re-host the bytes first. |
| `{{ $json.data.media.mime_type }}` | MIME type of the received file |
| `{{ $json.data.media.file_size }}` | File size in bytes |
| `{{ $json.data.media.filename }}` | Original filename (documents only; `null` otherwise). On Facebook Messenger it is the name as Meta delivers it — spaces become `-`, some punctuation is dropped |
| `{{ $json.data.media.duration_ms }}` | Duration in ms (audio/video only; `null` otherwise) |
| `{{ $json.data.media.expires_at }}` | ISO 8601 expiry timestamp — file deleted after this time |
| `{{ $json.data.media.error }}` | Present only when the file is unavailable (the download from Meta failed, or the file is over 10 MB); `download_url` is then `null` |
| `{{ $json.data.caption }}` | Text the user wrote together with media or a share (all channels). Plain text messages use `data.text` instead |
| `{{ $json.data.referral.text }}` | Present when the conversation started from an ad or an m.me / ig.me link: the ad copy the user saw; `referral.source`, `.image_url`, `.ref`, `.raw` alongside (see [Referral context](#referral-context--ads-and-links)) |
| `{{ $json.data.unsupported_type }}` | On `type: "unsupported"` — what Meta actually sent (see below) |
| `{{ $json.data.upgrade_required }}` | `"pro"` if channel lacks a Pro license for this message |
| `{{ $json.data.status }}` | On `message.delivered` / `read` / `failed` — `"delivered"`, `"read"`, `"failed"` |
| `{{ $json.data.errors }}` | On `message.failed` — Meta's raw error array, e.g. `[{"code":131047,"title":"..."}]`. `data.error` holds the readable summary |

### Messages with several attachments

When a user sends an album (several files in one Instagram or Facebook message), Fiwano delivers **one `message.received` event — and one trigger execution — per attachment**. There is never an array of events in a single execution, so a workflow that handles one file already handles albums.

What to rely on:

- Events arrive in Meta's attachment order.
- `data.caption` is on the **first** event only.
- The first event keeps Meta's own message ID; later parts get `.2`, `.3`, … appended. **Treat `data.message_id` as an opaque idempotency key** — do not parse the suffix and do not pass the ID back to Meta.
- Retries are independent per event, so a failing endpoint can see a later part before a retried earlier one. Do not assume strict arrival order.
- One failed download does not suppress the rest: that event carries `media.download_url: null` and `media.error`.

WhatsApp is unaffected — Meta already delivers each WhatsApp media message separately.

### Button taps and menu choices

When a user picks one of the options you offered, it arrives as an ordinary `type: "text"` whose `data.text` is the label the user saw and `data.button_id` is the option's ID. This covers buttons, quick replies and list rows sent with **Message → Send Interactive**, WhatsApp template quick-reply buttons, and Messenger/Instagram buttons configured outside Fiwano (Get Started, ice breakers, persistent menu). One text branch handles typed answers and taps alike; `data.button_id` tells them apart — it is present only on a tap.

`data.button_id` is the ID you set in Send Interactive, or in Send Template for a quick-reply button (without one, the button text). For buttons configured outside Fiwano it is the payload set there. On WhatsApp, `data.reply_to.message_id` is the `message_id` you got from Send Interactive or Send Template, so you also know which send the tap answers. Instagram and Messenger do not report that — there `data.button_id` is how you recognise the tap.

### Replies — `data.reply_to`

When the user replies to a specific message (WhatsApp "Reply", Instagram/Messenger swipe-to-reply), `data.reply_to.message_id` is **the id you already have** for the quoted message: the Fiwano UUID if you sent it through Fiwano (or received it as `message.echo`), or the `data.message_id` of an earlier inbound message. Compare it with the ids you stored to know what was quoted. An Instagram reply to your story carries `data.reply_to.story` (`id`, `url`, `expires_at`, `link_url`) instead of a message id. `reply_to` is absent when the message is not a reply, and also appears on `message.echo`.

### Shares — `type: "share"`

On Instagram and Facebook Messenger a user can share a post or a reel into the chat, or mention your account in their story. These arrive as `type: "share"` with `data.share_type` (`post`, `reel`, `story_mention`), `data.share.url` (Meta's link to the content; a story mention links to the story media), `data.share.expires_at` (story mentions only — about 24 h) and `data.caption` (text the user wrote with the share, if any — the shared post's own caption is not included). Nothing is downloaded and there is no `data.media` block: a post belongs to its author, and Meta does not allow storing story media.

### Referral context — ads and links

When a conversation starts from a Click-to-WhatsApp, Click-to-Instagram or Click-to-Messenger ad, or from an m.me / ig.me link with a `ref` parameter, the `message.received` that follows the click carries `data.referral`. An ice breaker or Get Started tap arrives as `type: "text"` and carries it the same way; for a message with several attachments it is on the first part only.

| Expression | Value |
|---|---|
| `{{ $json.data.referral.source }}` | `ad`, `link` (m.me / ig.me with `ref`), `product` (Instagram Shop). Open set: another value Meta reports arrives in lower case, `unknown` when Meta sent none |
| `{{ $json.data.referral.text }}` | The ad copy the user saw (WhatsApp: headline and primary text joined by a newline; Instagram / Messenger: the ad title). `null` for links |
| `{{ $json.data.referral.image_url }}` | The creative as an image — the picture of an image ad or the thumbnail of a video ad; `null` when Meta sends none |
| `{{ $json.data.referral.ref }}` | Your own marker from the `ref` parameter of an m.me / ig.me link or an Instagram / Messenger ad. Always `null` on WhatsApp |
| `{{ $json.data.referral.raw }}` | Meta's referral object exactly as received — ad id, `ctwa_clid` (WhatsApp, for the Conversions API), `welcome_message`, … Field names differ per channel |

`text` and `image_url` are meant to go straight into an AI Agent prompt: the user is replying to an ad that said this and looked like this.

**A returning user — `conversation.referral` (Instagram, Messenger).** When someone who already has a conversation with you clicks an ad or an m.me / ig.me link, Meta sends the attribution as a separate event with no message: `data.from`, `data.from_name` and the same `data.referral` block. The click reopens the 24-hour window, so you may reply. Select **Conversation Referral** in the trigger's **Event Types** to receive it. WhatsApp has no equivalent — there the attribution always arrives with a message.

What to expect:

- **One-shot.** The block is on the event that follows the click and is not repeated on later messages — store it on the conversation when it arrives.
- **Creative links are temporary.** `image_url` and the URLs in `raw` are public Meta CDN links with an undocumented lifetime; fetch the image when the event arrives if you want to keep it.
- **No `referral` ≠ organic.** Only ads and `ref` links carry attribution; Meta may also omit `raw.ctwa_clid` (Status ads, web clicks, a deleted ad).

Full contract: [Receiving Messages → Referral context](https://fiwano.com/documentation/webhooks#referral).

### `type: "unsupported"`

`data.type` is `text`, `image`, `audio`, `video`, `document`, `share` or `unsupported` — never a raw provider value, so it is safe to switch on (treat a value you do not know like `unsupported`). A sticker is an `image` with `data.media.sticker: true` (WhatsApp, Facebook; on Instagram a plain GIF image). `unsupported` means Fiwano cannot hand you the content as a file, and `data.unsupported_type` says what it was. Two cases, told apart by `upgrade_required`:

| Case | Looks like | What to do |
|---|---|---|
| Media on a **Starter** license | `unsupported_type` is the media type (`image`, …) **and** `upgrade_required: "pro"` | Upgrade to Pro to receive the file |
| Content that is not a file | `unsupported_type` is Meta's own name — `location`, `contacts`, `order`, `edit`, `nfm_reply`, … (WhatsApp); `template`, `ephemeral` (Instagram); `template`, `location`, `appointment_booking` (Facebook) — and **no** `upgrade_required` | No tier delivers these as files; handle or ignore |

There is no `data.media` block on `unsupported`. An unfamiliar `unsupported_type` is still just unsupported content — treat the list as open. Message reactions, edits, deletions and WhatsApp group messages are dropped entirely and never arrive as events. A Messenger link preview never becomes `unsupported`: the text with the link arrives as `text`.

### Message echoes (messages sent outside Fiwano)

When someone on your side answers a customer **without going through Fiwano** — the WhatsApp Business App, the Instagram inbox, the Facebook Page Inbox, Meta Business Suite, or another integration — Meta echoes that message back, and Fiwano can deliver you a copy so your workflow sees the whole conversation, not just its own half.

Enable it by selecting **Message Echo** in the trigger's **Event Types** (in auto-setup mode this registers `message.echo` on the channel). Available on Starter and Pro; on WhatsApp it fires only for **Coexistence** numbers (a Cloud-API-only channel has no external messages to echo).

A `message.echo` event uses the same envelope as every other event; the `data` block looks like:

| Expression | Value |
|---|---|
| `{{ $json.data.message_id }}` | A Fiwano UUID, **stable** across redeliveries — deduplicate on it |
| `{{ $json.data.recipient }}` | Who the message was sent to, in the same format the send operations accept — reply to it directly |
| `{{ $json.data.user_id }}` | The same user's stable ID, as in `message.received` |
| `{{ $json.data.status }}` | Always `"sent"` (the message exists in the conversation; there is no separate `message.sent` for echoes) |
| `{{ $json.data.type }}` | `text`, `image`, `audio`, `video`, `document`, `share`, or `unsupported` — same values as `message.received` |
| `{{ $json.data.text }}` / `{{ $json.data.caption }}` | The text, or the caption on a media echo |
| `{{ $json.data.reply_to.message_id }}` | When the operator replied to a specific customer message — that message's `data.message_id` |

> **Never mirror an echo back into the same conversation without deduplicating by `message_id`.** Your own reply generates no echo (Fiwano's sends are filtered out), but a bot on the other side — or a second integration echoing too — can create a loop.

**Media in echoes is not delivered.** An echoed media message keeps its real `data.type` and caption, but the file is skipped: `data.media` arrives with `download_url: null` and `unavailable: "echo_media_not_supported"`. The rule you already apply to inbound media — check `data.media.download_url` before fetching — covers this with no extra code. Multi-attachment Instagram/Messenger messages split into one echo per attachment, each with its own `message_id`.

**Not delivered as echoes:** reactions, message edits, and message deletions (unsend) — they are changes to an existing message, not new messages, and are silently skipped.

#### Tracking delivery/read status for echoes

By default an echo is a one-off copy with no `delivered`/`read` follow-ups. To get the same status lifecycle echoes as messages you send through Fiwano, turn on **Track Echo Statuses** on the channel via **Channel → Update** (or **Exchange Setup Code**) — it maps to the API's `echo_statuses`. Subsequent `message.delivered` / `message.read` / `message.failed` webhooks then reference the same echo `message_id` and are filtered by your Event Types exactly like ordinary statuses.

Statuses and echoes are delivered independently and at-least-once — a status can occasionally arrive **before** the echo it belongs to. Correlate by `message_id` and upsert rather than relying on arrival order. WhatsApp/Facebook deliver both `delivered` and `read`; Instagram delivers only `read` (Meta does not provide `delivered`).

---

## Sending Messages

### Reading the send result

All four send operations answer HTTP `200` even when the send fails, and report the
outcome in the item's `success` and `status` fields:

| `status` | `success` | What it means |
|---|---|---|
| `sent` | `true` | Meta accepted it. Track the rest via `message.delivered` / `read` / `failed` webhooks. |
| `queued` | `true` | Meta did not give a final answer in time (transient failure, or a slow response — usually a large media download). Fiwano finishes the send in the background, retries transient failures (7 attempts over ~20 min), and emails the channel owner if they run out. Never resend a `queued` message yourself. Send Template is `queued` only when Meta answers slowly; a template is never retried or resent. |
| `failed` | `false` | Not sent, and Fiwano will not retry it. `error` carries Meta's text and `error_code` Meta's code. For Send Text, Send Media and Send Interactive the channel owner also receives a delivery digest email. |

`message_id` is a Fiwano UUID, not a Meta ID. Every later delivery-status webhook
references that same UUID.

#### Error on Failed Send

What happens on `failed` is controlled by the **Error on Failed Send** option on the
four send operations:

- **On** (default on node version 2 — what you get when adding a Fiwano node): the node fails with
  `Send failed: <Meta's text> (Meta error <code>)` and a hint on what to do. Handle it
  like any other node error — with **Settings → On Error → "Continue (using error
  output)"** the failed send lands on the node's error output as an item made of your
  input fields plus an `error` **object**: `error.message`, `error.hint`,
  `error.meta_error` (Meta's own text), `error.error_code`, `error.status`,
  `error.message_id`, `error.success: false`. Branch on it directly, e.g.
  `IF {{ $json.error.error_code }} is equal to 131047 → Send Template`. (Other node
  errors, such as an empty recipient or an HTTP `400`, keep `error` as a plain string.)
- **Off** (default on node version 1): the failed send comes back as a normal item with
  `success: false` and the node stays **green**.
  Branch on it yourself:

  ```
  IF  {{ $json.success }}  is false   → your failure path
  ```

  A note in the output pane reminds you of this before a run, and after a run tells you
  how many sends were rejected. **With the option off, "Continue (using error output)"
  does not catch rejected sends** — n8n routes only thrown errors there, and a returned
  item is not an error.

A node's version is shown in its **Settings** tab and never changes on its own; the
option can be switched either way on both versions. A version 1 node moves to version 2
only by being replaced with a fresh Fiwano node from the palette.

#### What the failure means

`error_code` is Meta's code, passed through unchanged, and the error hint repeats the
advice from this table:

| `error_code` | What it means | What to do |
|---|---|---|
| `100` | Meta rejected a parameter (recipient, text, media URL or size) | Read `error`; check the recipient format, `media_url`, `media_type` and file size |
| `10` | Unrelated causes; the text in `error` says which: Messenger / Instagram 24-hour window closed, another app controls the conversation, the Page is restricted by Meta; WhatsApp account billed through another business's line of credit; or Meta denies the action for the account | Window: wait for the user to write again. Routing: make Fiwano the *Default routing app*. Restricted Page: check Account Quality in Meta Business Suite. WhatsApp *Application does not have permission for this action*: the account is billed through another business's line of credit (for example a previous WhatsApp provider) — add your own payment method in WhatsApp Manager → Overview. Otherwise check the account in Meta Business Settings — see [Error 10](https://fiwano.com/documentation/errors#error-10) |
| `200` | Meta does not allow this account to send — **not** a token problem, the channel stays connected | Check the account in Meta Business Settings |
| `190` | Access token expired or revoked | Reconnect the channel |
| `551` | Messenger / Instagram: this person cannot be messaged now (blocked the Page, closed the chat, never messaged it) | Nothing on your side; only they can lift it. Do not resend automatically |
| `803` | Meta does not know this recipient | Check the identifier |
| `131026` | Recipient is not reachable on WhatsApp | Verify the number |
| `131031` | Meta restricted or disabled the WhatsApp Business account, or could not verify its data | See the reason and request a review in Business Support Home (Meta Business Suite → Account Overview) |
| `131037` | The WhatsApp number has no approved display name; until it is approved, a Meta-provided +1 555 number sends only 5 messages in 24 hours | Check the display name in WhatsApp Manager → Phone numbers; if Meta declined it, change it and submit again |
| `131042` | Payment problem on the WhatsApp Business account (no payment method attached, credit line over its limit, …) — Meta's billing, not your Fiwano subscription | Fix billing for the account in Meta, then resend (see below) |
| `131047` | Outside the 24h window (WhatsApp) | Switch to Send Template |
| `131052` | Meta could not download from `media_url` | URL unreachable, expired signature, or wrong Content-Type — verify the URL works in a fresh request |
| `131053` | Format/size unsupported, or Meta rate-limited your hosting provider's network | Retry; if persistent, use AWS S3 / GCS / Cloudflare R2 |
| `131000` | WhatsApp: an internal error at Meta (*Something went wrong*). Send Text / Send Media / Send Interactive retry it and come back `queued` | Nothing to fix; send again |
| `131056`, `131057` | Send Template: too many messages to this recipient in a short time, or the WhatsApp Business account is in maintenance mode (Send Text / Send Media / Send Interactive retry these and come back `queued`) | Wait, then send again |
| `131062` | Send Template: an authentication template cannot be sent to a WhatsApp user ID | Send it to the user's phone number |
| `132000`, `132012` | Send Template: the variables do not match the template | Check the values and their count for each component |
| `132001` | Send Template: Meta does not have this template approved in this language | Check the template name, language and status (Template → Get Many) |
| `132015`, `132016` | Send Template: Meta paused or disabled the template (low quality) | Check it in WhatsApp Manager, or use another approved template |
| `133010` | The WhatsApp number is not registered on the WhatsApp Business Platform — the *WhatsApp Business App* connection was not completed | Reconnect the channel choosing *WhatsApp Business App* and finish the connection step in the app |

Codes outside the table are passed through as Meta returns them; the full list is in the
[API documentation](https://fiwano.com/documentation/errors#send-error-codes).

**`131042` and paid WhatsApp replies.** Replies inside the 24h window are free for the
first 1,000 a month per number; Meta bills the replies after that, and every template.
Without a payment method on the WhatsApp Business account, the free 1,000 still go out,
and later replies fail with `131042`. Send Template returns the error right away as `failed`. Send Text and
Send Media come back `queued` and are retried for ~20 minutes, so fixing billing in that
time still gets them out; after that the send stops and the channel owner is emailed.
Meta may also accept a send and report `131042` later — that arrives as a
`message.failed` webhook with the code in `data.errors`. See
[Messaging Costs](https://fiwano.com/documentation/messaging-costs).

#### Requests Fiwano refuses before calling Meta

These are ordinary node errors (HTTP `400`/`422`), independent of the option above:

- **Recipient** empty, or without any digit (a common sign of a broken expression —
  `{{ $json.data }}` becomes `[object Object]`, a missing field becomes empty), or not a
  numeric PSID/IGSID on a Messenger/Instagram channel → `invalid_recipient`. On WhatsApp
  the recipient is a phone number or a WhatsApp user ID — pass `data.from` unchanged. The node
  checks the first two cases itself before making the request and tells you to use
  `{{ $json.data.from }}`. Note that delivery-status events (`delivered`, `read`) carry
  `data.recipient`, not `data.from` — there is no sender to reply to.
- **Text** empty or whitespace-only → `422`; over the channel limit → `text_too_long`.
- A WhatsApp send to the channel's own number → `recipient_equals_sender`.
- An interactive message the channel does not have (quick replies on WhatsApp, a list on
  Instagram/Messenger, mixed WhatsApp buttons, …) → `invalid_interactive_request`, with
  the rule and the fix in the error description.

### Text message

```
Resource: Message → Operation: Send Text
Channel ID: <channel_id>
Recipient: {{ $('Fiwano Trigger').item.json.data.from }}
Text: Hello!
```

**Link Preview** (Additional Fields) makes WhatsApp show a preview card for the first `http(s)://` link in the text; without it WhatsApp sends the link as plain text. Meta fetches the page when the message is sent, so it must be publicly reachable. Instagram and Messenger always show link previews, so the option has no effect there.

Per-channel length caps are WhatsApp 4096, Facebook 2000, Instagram 1000, and Fiwano does not auto-split. Empty text and invalid recipients are refused before Meta is called — see [Requests Fiwano refuses before calling Meta](#requests-fiwano-refuses-before-calling-meta).

Sends are limited to **10 accepted sends per second per channel**, shared across all API keys; every other operation is limited to **20 requests per second per API key**. Exceeding either returns HTTP `429` with `Retry-After`, which the node surfaces in the error description.

### Interactive message (buttons, cards, quick replies, list)

Messages the user answers with a tap. **Requires a Pro license**, and like text they are sent inside the 24-hour window — outside it on WhatsApp, use a template with quick-reply buttons. Pick the **Type**; each channel gets its native message:

| Type | What the user sees | WhatsApp | Instagram / Messenger |
|---|---|---|---|
| Buttons (1–3) | Text with buttons under it | Reply buttons, or exactly one URL button | Any mix of reply and URL |
| Cards (1–10) | Picture, title, subtitle and buttons; 2+ scroll sideways | ✓ | ✓ |
| Quick Replies (1–13) | Text with chips that disappear after a tap | — | ✓ |
| List (up to 10 rows) | Text with a button that opens a list of options | ✓ | — |

```
Resource: Message → Operation: Send Interactive
Channel ID: <channel_id>
Recipient: {{ $('Fiwano Trigger').item.json.data.from }}
Type: Buttons
Message Text: Which size do you need?
Buttons: Reply · Title "S" · ID size:S
         Reply · Title "M" · ID size:M
```

A **Reply** button sends its title back as `message.received` with `data.button_id` = its **ID**; a **URL** button opens the link and sends nothing. Titles are up to 20 characters; IDs up to 256 and unique within the message. **Message Text** is required for buttons, quick replies and lists.

**Buttons and quick replies from data.** Set **Specify Buttons** (or **Specify Quick Replies**) to **Using JSON** when the options come from earlier nodes or from an AI agent — the number of fields in the editor is fixed, a JSON array is not:

```
Buttons (JSON):        {{ $json.sizes.map(s => ({ type: 'reply', id: 'size:' + s, title: s })) }}
Quick Replies (JSON):  [{"id": "colour:red", "title": "Red"}, {"id": "colour:blue", "title": "Blue"}]
```

**Cards** and **List Sections** are always JSON, like template components:

```json
[{"image_url": "https://cdn.example.com/rain-jacket.jpg", "title": "Rain Jacket", "subtitle": "$89 · sizes S–XL",
  "buttons": [{"type": "reply", "id": "add_to_cart:SKU-1", "title": "Add to cart"},
              {"type": "url", "title": "View on site", "url": "https://shop.example.com/p/1"}]}]
```

```json
[{"title": "Delivery", "rows": [
  {"id": "ship:express", "title": "Express", "description": "Tomorrow, $9"},
  {"id": "ship:standard", "title": "Standard", "description": "3–5 days, free"}]}]
```

With cards, **Message Text** is required on WhatsApp for 2 or more cards and not accepted on Instagram and Messenger — send the text first with Send Text. On WhatsApp every card carries the same buttons. Meta downloads card images while the request waits, as with media, so keep them small; Instagram shows cards and quick replies only in the mobile app. A shape the channel does not have fails with HTTP `400` `invalid_interactive_request`, whose reason and hint the node shows — Fiwano never sends something other than you asked for. Full rules: [Interactive messages](https://fiwano.com/documentation/sending-messages#interactive-messages).

### WhatsApp template

Outside the 24-hour conversation window, WhatsApp requires pre-approved templates.

```
Resource: Message → Operation: Send Template
Channel ID: <wa_channel_id>
Recipient: <phone_without_plus>
Template Name: order_confirmation
Language: en_US
Variables: {"body": ["John", "ORD-456"]}
```

Variable format:
- **Positional** (numbered `{{1}}`, `{{2}}`): `{"body": ["val1", "val2"], "header": ["val"], "buttons": [{"index": 0, "value": "abc"}]}`
- **Quick-reply button ID**: `{"buttons": [{"index": 0, "id": "confirm:ORD-123"}]}` — returned as `data.button_id` when the user taps that button (without it, `button_id` is the button text). `value` stays for the variable of a URL or copy-code button
- **Named** (custom keys): `{"body": {"customer_name": "John"}}`
- **Authentication** (one-time code): `{"body": ["482913"]}` — the code also fills the copy-code button
- Leave empty if the template has no variables

**Media header.** If the template header is an image, video or document (`variables.header_media` in **Template → Get**), pass the file in **Additional Fields → Header Media URL** — an HTTPS URL Meta downloads, as in Send Media.

**Managing templates.** Templates belong to the WhatsApp Business Account, so every number of the same account lists and sends the same ones. **Template → Get Many / Get** always return the current status from Meta; a `REJECTED` template carries Meta's `rejected_reason`, an approved one its `quality_score` (`GREEN`, `YELLOW`, `RED`, `UNKNOWN`). **Template → Create** takes a text header only; create image, video and document headers in the Fiwano portal. For an `AUTHENTICATION` template Meta sets the text — the components are the extras and one copy-code button:

```json
[
  {"type": "BODY", "add_security_recommendation": true},
  {"type": "FOOTER", "code_expiration_minutes": 10},
  {"type": "BUTTONS", "buttons": [{"type": "OTP", "otp_type": "COPY_CODE", "text": "Copy code"}]}
]
```

**Additional Fields → Message TTL (Seconds)** on Create sets how long Meta keeps trying to deliver a message sent with the template.

### Media message (image, audio, video, document)

Send a media file via HTTPS URL. **Requires a Pro license** on the channel's billing plan.

```
Resource: Message → Operation: Send Media
Channel ID: <channel_id>
Recipient: {{ $('Fiwano Trigger').item.json.data.from }}
Media Type: image
Media URL: https://my-bucket.s3.amazonaws.com/photo.jpg?X-Amz-Signature=...
Additional Fields → Caption: Check this out!
```

Meta fetches the file directly from `Media URL` — Fiwano does not download or store it.

**For non-public content, use a signed URL** — S3/GCS/R2 presigned, Azure SAS, or HMAC-signed URL on your own server. Set expiry to **≥ 20 minutes** so background retries can still fetch the file. Public URLs are accessible to anyone who learns them.

Send Media is **synchronous and can be slow**: Meta downloads your file inside the request, so the wait scales with file size and your hosting. Fiwano gives up on Meta after 30 seconds — set your own timeout to at least 35 seconds if you call this from outside n8n.

URL validation: HTTPS only, max 2048 chars, no credentials in URL (`user:pass@`), no private/loopback IPs. Violations return HTTP 422.

Supported types per channel:

| Media Type | WhatsApp | Instagram | Facebook |
|------------|----------|-----------|----------|
| image | ✓ | ✓ | ✓ |
| audio | ✓ | ✓ | ✓ |
| video | ✓ | ✓ | ✓ |
| document | ✓ | ✓ | ✓ (as file) |
| sticker | ✓ Media URL = WebP file (512×512, ≤100 KB static / ≤500 KB animated) | ✗ | ✓ Sticker ID from Meta's catalog (`369239263222822` = thumbs up) or an inbound `data.media.sticker_id`; no file |

**Stickers.** Choose Media Type `sticker`. On WhatsApp fill Media URL with a WebP;
on Facebook leave it empty and fill **Sticker ID**. The wrong field for the channel
(or any sticker on Instagram) returns HTTP 400 `invalid_media_request` before Meta is
called.

**Caption and Filename are WhatsApp fields.** Caption is shown under an image, video
or document, Filename names a document. Anywhere else they are accepted and ignored:
a WhatsApp audio or sticker has no caption, and on Instagram and Messenger the file
arrives on its own, named after its URL. To add text there, send it with Send Text
before or after the file.

**Handling errors.** A media send that Meta rejects follows the same rules as text —
see [Reading the send result](#reading-the-send-result). The media-specific codes are
`131052` (Meta could not download the URL) and `131053` (format/size, or Meta
rate-limited your hosting provider); `100` also covers a file above the size cap.

> Channels without a Pro license return HTTP 402. Upgrade at [fiwano.com/billing](https://fiwano.com/billing).

### Read receipt and typing indicator

**Message → Mark as Read** shows the user that their message was read and, with
**Show Typing Indicator**, that a reply is on its way — put it right after the trigger,
before an AI agent or a slow step prepares the answer. **Requires a Pro license.**

```
Resource: Message → Operation: Mark as Read
Channel ID: {{ $json.channel_id }}
Recipient:  {{ $json.data.from }}
Message ID: {{ $json.data.message_id }}
Additional Fields → Show Typing Indicator: on
```

Pass `data.from` and `data.message_id` of the `message.received` event unchanged — the
same fields on every channel. Not the `message_id` a send returns: that is a Fiwano ID,
refused with HTTP 400 `invalid_message_id`.

**Nodes after it read the trigger by name.** Like every operation, Mark as Read outputs
its own result, so after it `{{ $json.data.text }}` is empty. In the AI agent and the
reply, use `{{ $('Fiwano Trigger').item.json.data.text }}`,
`{{ $('Fiwano Trigger').item.json.data.from }}` and
`{{ $('Fiwano Trigger').item.json.channel_id }}` (with your trigger's node name).

| | WhatsApp | Instagram, Messenger |
|---|---|---|
| Marked read | This message and every earlier one (blue ticks) | The whole conversation ("Seen") |
| Typing indicator | Until your reply, up to about 25 seconds | Until your reply, a few seconds |

- **Show typing only when you will answer** — Meta asks for this. Meta hides the
  indicator on its own after the time above, even if your reply is not there yet.
- **Not a message:** no `message_id`, no retries, no status webhooks. The item is
  `success`, `error` (Meta's text) and `error_code` (Meta's code, e.g. `100` when
  WhatsApp does not know the message).
- **A refusal by Meta never fails the node** — a read receipt is not worth losing the
  reply over. The item comes back with `success: false` and a note in the output pane;
  **Error on Failed Send** does not apply here. Request errors (no Pro license, a Fiwano
  message ID instead of the incoming one) fail the node as usual.

---

## Enriching Sender Profile (Instagram & Facebook)

Instagram and Facebook webhooks do not include the sender's name. Use **Contact → Get Profile** immediately after a Fiwano Trigger to fetch it:

- **Instagram:** returns `username`, `name`, `profile_pic`, `follower_count`, `is_verified_user`
- **Facebook:** returns `first_name`, `last_name`, `profile_pic`
- Results are cached 5 minutes on Fiwano's side
- Not applicable for WhatsApp (name is always present in `data.from_name`)

---

## Common Patterns

**Reply to same channel and sender:**
```
channel_id: {{ $json.channel_id }}
recipient:  {{ $json.data.from }}
```

**Show "typing…" while an AI agent prepares the answer:**
Fiwano Trigger → **Message → Mark as Read** (Show Typing Indicator on) → AI Agent → **Message → Send Text**.
The agent's prompt and the reply read the message from the trigger:
`{{ $('Fiwano Trigger').item.json.data.text }}`, not `{{ $json.data.text }}`.

**Only process text messages:**
`IF → $json.data.type === 'text'`

**Get sender name on Instagram/Facebook:**
Add **Contact → Get Profile** (Channel ID: `$json.channel_id`, User ID: `$json.data.from`) immediately after the trigger.

**Filter by channel type:**
`IF → $json.channel_type === 'whatsapp'`

---

## Example Workflows

Two ready-made flows live in the [`workflows/`](./workflows/) directory. They assemble the pieces above (credential → channel → trigger → send), so you can import one and skip the manual wiring.

| File | Description |
|------|-------------|
| `fiwano-connect-channels.json` | **Connect channels via the API** *(optional)*. Only needed if you onboard channels **programmatically** — e.g. connecting your own clients' channels. If connecting from the [Fiwano portal](https://fiwano.com) UI is enough for you, you don't need this. Connects one channel at a time: pick a channel type, generate a Meta setup link, and a webhook callback auto-exchanges the returned code for a `channel_id` — no copy-pasting codes. |
| `fiwano-universal-auto-responder.json` | **Auto-reply to every message.** One trigger answers **every** message on WhatsApp, Instagram and Facebook — echoes text, and replies to attachments with file details. Includes a sticky recipe for a full media echo. **Needs at least one connected channel** — connect in the [portal](https://fiwano.com), or with the workflow above. |

**Import (works on any n8n, including Cloud):** create a new workflow → **⋮ menu → Import from File** → select the `.json`.

**After importing, finish setup before the workflow will run:**
1. Add your **Fiwano API** credential to the nodes that use it (see [Credentials](#credentials)).
2. For `fiwano-connect-channels.json`, add the **Setup Callback** node's **Production URL** to your whitelisted redirect URIs (**Redirect URI → Add**, or in the [portal](https://fiwano.com)).
3. **Activate** the workflow — the trigger and the Setup Callback webhook only fire while the workflow is active.

On **self-hosted** n8n you can also import from the command line, run on the machine where n8n is installed (the `--input` path is relative to your current directory; the workflow is imported **inactive** — activate it in the UI afterwards):
```bash
n8n import:workflow --input=workflows/fiwano-universal-auto-responder.json
```

---

## Links

- [fiwano.com](https://fiwano.com) — product page & free trial
- [API Documentation](https://fiwano.com/documentation)
- [Fiwano Cookbook](https://github.com/fiwano-com/fiwano-cookbook) — step-by-step guide for integrating the API directly in code (handy for AI coding agents)
- [Portal](https://fiwano.com/auth/login)

## License

MIT — see [LICENSE](LICENSE)
