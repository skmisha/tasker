# Tasker: design

Collaborative preparation for events (camping, trips, BBQ) with friends. Target: ~5 friends, hosted web app.

## Stack
- Next.js (TypeScript), hosted on Vercel
- Postgres (Neon) with Drizzle ORM
- Auth: username + password (argon2), httpOnly session cookie, login rate limiting
- Mobile-first web UI; no real-time sync in v1 (refresh/poll)

## Roles
- **Per event:** `owner` (exactly one, the creator) and `collaborator`.
- **Global:** `admin` (support/cleanup only, never shown in the event UI).

## Data model
- **User**: id, username, password_hash, global_role
- **Event**: id, name, date, location, owner_id, invite_token, invite_expires_at, invite_max_members
- **Membership**: user_id, event_id, role (owner | collaborator)
- **Item**: id, event_id, title, type (task | buy), mode (single | per_person | quantity), quantity_total, notes, cost (optional)
- **Claim**: id, item_id, user_id, quantity, status (todo | done)
- **Activity** (append-only): id, event_id, actor_id, at, entity, entity_id, action, before (json), after (json)

Tasks and things to bring are one entity (`type`: `task` | `buy`), not two models. The stored value `buy` is shown as "Bring" in the UI.

### Item modes
| Mode | Example | Behavior |
|---|---|---|
| `single` | Stove, book campsite | At most one claim. Reassign moves it. |
| `per_person` | Tent, sleeping bag, beer | One claim per member, auto-created. Each marks their own done. |
| `quantity` | Water, 12 L | Several claims partly cover the total ("I'll take 4 L"). |

Item status is derived from its claims (unclaimed / partly claimed / claimed / done), never stored.

When a member joins, create their claims for every existing `per_person` item (in the join transaction).

## Invites
- One reusable link per event: `/join/<invite_token>` (random 128-bit token).
- Joins as `collaborator` only. Never grants owner/admin.
- Member cap (default 8), expiry (default 14 days).
- Owner can revoke/regenerate (old link dies immediately), and can see/remove members.
- Joining requires login + an explicit "Join event" button. A plain GET (e.g. a WhatsApp link-preview bot) must not consume a slot.
- No account yet: signup, then auto-join. Keep signup to username + password.
- Never log the token in the activity feed; log "joined via invite link".

## Activity log
Written in the same transaction as every change: add, edit, assign, reassign, claim, unclaim, done, undone, delete, join, leave, invite regenerated. Notifications later are built on top of these rows.

## v1 scope
1. Signup/login, invite link
2. Create event, per-event roles
3. Item list with the three modes, one-tap "take it", reassign, mark done
4. "My stuff" view, progress bar, "unclaimed" filter
5. Per-event activity feed
6. Camping template with seed items

Not in v1: notifications, costs/settlement, comments, per-item permissions, real-time sync, native apps.

## Design assets
Generated with Higgsfield (Recraft V4.1 vector). Candidate app icons are in `design/icons/` (`tent-1..4.svg`). Palette: forest green + sunset orange, flat, rounded. Pick one before use.

## Live updates
Open event pages poll `GET /api/events/:id/version` every 5 s (only while the tab is visible). It returns a fingerprint
(activity row count + newest timestamp, members only) and the page calls `router.refresh()` when it changes.
No websockets: Vercel functions are short-lived.

## Who did what
Everyone in an event can change anything, so every change is visible:
- The **activity feed** ("Who did what") turns the append-only `activity` rows into sentences
  (`src/lib/activity-text.ts`): "bob took “Gas stove”", "You renamed “Tent” to “Big tent”",
  "alice moved “Pot” from You to bob". Runs of "added" (e.g. the camping template) collapse into one line.
  Times are relative ("2 min ago"), the full date is in the tooltip.
- A row changed by someone else in the last 10 minutes shows a small tag: "bob took it · 2 min ago".
- **History** in an item's ⋯ menu lists everything that happened to that item.

## CSV import / export
"Import or export CSV" under the quick-add box. Paste text into the box or pick a file (both work), see a preview, then add.
- Columns: `title, kind, who, amount, note`. Headers are optional and may be English or Russian, in any order. Without a header the
  columns are read in that order; one column of names also works. Comma, semicolon and tab delimiters are detected (Excel in
  many locales saves `;`), quotes, BOM and CRLF are handled.
- kind: bring / task. who: one / everyone / split. An amount with no "who" means split.
- The preview marks each row as OK, duplicate (same title, case-insensitive, optional "skip") or problem (skipped, with the reason).
- The parser (`src/lib/csv.ts`) is shared: the browser preview and the server run the same code. The server never trusts the preview:
  `importItems` re-parses, limits 200 rows / 200 KB, inserts in one transaction and logs one "added" line per item.
- Export (`GET /api/events/:id/export`, members only) writes the same format; cells starting with `= + - @` are prefixed with `'`
  so spreadsheets do not run them as formulas.

## Telegram notifications
- Linking: Notifications page (bell in the header) → "Connect Telegram" creates a one-time code (30 min, only its hash is stored) and a
  `t.me/<bot>?start=<code>` link. Pressing Start sends `/start <code>` to `/api/telegram/webhook`, which stores the chat id.
  `/stop` in the chat or "Disconnect" in the app unlinks. One chat belongs to one account.
- The webhook only accepts calls carrying `TELEGRAM_WEBHOOK_SECRET` (constant-time check). One-time registration with Telegram:
  open `/api/telegram/setup?key=<TELEGRAM_WEBHOOK_SECRET>` after deploying.
- Who is told (never the person who did it): the person a claim was handed to or taken from, someone removed from an item, the holder when
  someone else marks their line done, everyone holding an item that is edited or deleted, and the owner when a friend joins.
  Wording is the activity feed's wording.
- Mechanics: after each action `dispatchNotifications` claims the event's unhandled activity rows with `UPDATE … SET notified = true RETURNING`
  (so nothing is sent twice) and sends in `after()`, so a slow Telegram never slows a tap. No bot configured = rows are just marked.
  A chat that blocked the bot is forgotten automatically.

## Who is here
The 5 s check that keeps the page fresh doubles as a heartbeat (`presence` table, one row per event and person). The answer includes
the member ids seen in the last 20 s; the page shows a green banner ("bob is here now") and a dot next to each person in People.
A hidden tab or a closed page stops checking and drops off within ~25 s. Presence updates never re-render the server page,
so typing and open menus are not disturbed. Members only.

## Names
Everyone is shown by a display name, never by email. On the first visit after signup or login, any page sends the person to `/welcome`
("What should we call you?") and then back to where they were going. The name can be changed in Settings. Until it is set, the part of the
email before `@` is used as a fallback (existing accounts). 1-30 characters; the email stays private to the account.

## Forgot password
There is no email service, so the reset link is delivered over Telegram: `/forgot` takes an email and, if that account has Telegram
connected, the bot sends a one-time link (`/reset/<code>`, 30 min, only its hash is stored). The form answers the same for known and unknown
emails and for accounts without Telegram. Opening the link changes nothing; submitting a new password burns the code, signs the account out
everywhere and logs in. People without Telegram connected need the site owner to reset the password. Adding email later means sending the same
link through a mail provider (needs a domain).

## Testing Telegram
`TELEGRAM_API_BASE` (default `https://api.telegram.org`) lets tests point the bot at a fake server.

## Member icons
Each member has an animal icon (24 flat vector drawings in `public/avatars/`, made with Higgsfield Recraft V4.1; the database stores the matching emoji as the key, see `src/lib/icons.ts`), different for everyone in the same event (unique index on event + icon). It is picked at random among the
free ones when someone creates or joins an event, and shows next to names in rows, People, the feed, the assign menu and the "here now"
banner. You can change your own by tapping your icon in People; icons other people use are greyed out. A change is not logged in the feed,
but it is part of the page fingerprint, so everyone's page updates on its own. The migration gave existing members icons in joining order.
