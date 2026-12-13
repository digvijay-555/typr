# NeonType --- Multiplayer Typing Race Platform

## Product Requirements, UX Specification, Technical Architecture & Build Plan

**Document type:** Implementation specification for Antigravity CLI\
**Status:** MVP build specification\
**Platform:** Desktop-first web application\
**Primary requirement:** All players and spectators in a room must see
the same race state in near real time.

------------------------------------------------------------------------

## 1. Product vision

Build a polished, desktop-first multiplayer typing platform where
authenticated users create or join private rooms and compete in
synchronized typing races. The platform selects one passage from its own
prompt library based on the room's chosen difficulty. Up to **10 active
players** can compete in a room. Additional authenticated users may join
as **spectators** and watch the same race without consuming player
slots.

The product should feel fast, focused, competitive, and premium. Its
visual identity is strictly dark: near-black surfaces, restrained neon
accents, crisp typography, and subtle motion. Avoid clutter, excessive
gradients, decorative cyberpunk imagery, and oversized cards. The typing
passage and live race standings must remain the visual focus.

### 1.1 Fixed product decisions

  Area                   Decision
  ---------------------- -----------------------------------------------------
  Application            Desktop-first web application
  Authentication         Registration and login required
  Room capacity          Maximum 10 active players
  Spectators             Allowed; do not count toward player capacity
  Passage source         Platform-managed prompt library
  Passage selection      Random selection within selected difficulty
  Difficulty             Easy, Medium, Hard
  Race synchronization   Live, server-authoritative synchronization
  Theme                  Black/dark only, neon accents
  Race visibility        Players and spectators see shared race state
  Results                Final leaderboard visible to players and spectators

### 1.2 MVP goals

1.  Users can register, log in, and maintain a profile.
2.  A user can create a room, receive a shareable room code/link, and
    invite others.
3.  Users can join a room as a player if a player slot is available, or
    as a spectator.
4.  The host chooses Easy, Medium, or Hard.
5.  The server selects one prompt and distributes the exact same prompt
    to every participant.
6.  The host starts a synchronized countdown.
7.  Players type the passage; all connected clients receive live
    progress and standings.
8.  The server validates input and calculates authoritative race
    statistics.
9.  A completed race produces a final leaderboard and saves the user's
    race history.
10. A disconnected player can reconnect and recover the current race
    state.

### 1.3 Out of scope for the first MVP

Do not build these before the core race loop is reliable:

-   Public matchmaking and ranked queues
-   Tournaments, teams, clans, and seasons
-   Voice/video chat
-   In-room text chat
-   Mobile-native application
-   Payments, subscriptions, or cosmetics
-   AI-generated passages at runtime
-   Complex anti-cheat machine-learning systems
-   Global rating/ELO system

Keep the architecture extensible for these features, but do not let them
delay the MVP.

------------------------------------------------------------------------

## 2. Product experience and navigation

### 2.1 Main navigation

Use a compact top navigation:

-   **NeonType logo** on the left
-   Home / Play
-   History
-   Leaderboard (can be a placeholder until global rankings exist)
-   Profile menu on the right

The primary call to action should be obvious: **Create Room**. A
secondary action should let a user **Join Room** using a room code.

### 2.2 Required screens

#### A. Authentication

Provide: - Sign up: username, email, password, confirm password - Login:
email and password - Forgot/reset password flow - Clear validation and
error states - Loading and success states

Use secure session handling. Never store plaintext passwords or expose
secrets in frontend code.

#### B. Home / Play dashboard

Show: - Greeting and compact profile summary - Primary `Create Room`
action - `Join Room` action with room-code input - Recent races /
personal best summary - Optional active/friends rooms only if supported
by actual backend data

Keep the dashboard sparse. Avoid a large marketing landing page after
login.

#### C. Create room

The host can configure: - Room name (optional; default to
`Username's Room`) - Difficulty: Easy / Medium / Hard - Visibility:
Private by default - Player capacity: fixed at 10 for MVP - Spectators:
enabled by default

Show a concise preview of the rules. On creation, generate a short,
collision-resistant room code and a shareable URL.

The room creator is the host and initially occupies one player slot.

#### D. Join room

Allow a user to: - Enter a room code - Open a shared room URL - Join as
Player or Spectator

If the player capacity is full, clearly explain that the user can still
join as a spectator. If the race has already started, joining as a
player should be disallowed for MVP; allow spectator entry instead.

#### E. Waiting room / lobby

Display: - Room code and copy/share action - Host identity -
Difficulty - Player list with ready state - Spectator count and
optionally spectator names - Player count, e.g. `6 / 10 players` -
Host-only Start Race button - Leave room action

Rules: - Only active players count toward the 10-player cap. -
Spectators never consume player slots. - Host can start only when at
least 2 players are present (MVP default). - Players must mark
themselves Ready before the host starts. - Host may change difficulty
only before the race starts. - If the host leaves before the race
starts, transfer host to the earliest joined active player. If no
players remain, close the room. - A room should expire after a
configurable idle period (recommended default: 30 minutes).

#### F. Race screen --- the most important screen

This screen must be optimized for focus and live competition.

Suggested desktop layout:

``` text
┌────────────────────────────────────────────────────────────────────────────┐
│ NEONTYPE       ROOM #A7K2       HARD       PLAYERS 6/10     ● LIVE          │
├────────────────────────────────────────────────────────────────────────────┤
│                                                                            │
│  RACE STARTS IN  3 ... 2 ... 1                                             │
│                                                                            │
│  THE PASSAGE                                                               │
│  ──────────────────────────────────────────────────────────────────────    │
│  The quick brown fox ...                                                   │
│  Render each character in a clear monospace font.                          │
│  Correct characters: completed neon highlight                              │
│  Current character: caret / subtle outline                                 │
│  Incorrect characters: red or pink error highlight                         │
│                                                                            │
│  [ Typing input / capture area — player only ]                             │
│                                                                            │
├────────────────────────────────────────────────────────────────────────────┤
│ LIVE RACE                                      STATS                        │
│ 1  Player A  ████████████████░░  82%       WPM  94   ACC  98%              │
│ 2  Player B  █████████████░░░░░  67%       WPM  81   ACC  96%              │
│ 3  Player C  ██████████░░░░░░░░  51%       WPM  73   ACC  97%              │
│ ...                                                                        │
│                                                                            │
│  YOUR WPM       YOUR ACCURACY       PROGRESS       ELAPSED TIME             │
└────────────────────────────────────────────────────────────────────────────┘
```

The diagram is conceptual; implement a clean responsive desktop layout
rather than copying it literally.

Race screen requirements: - All players see the same immutable
passage. - Passage characters are rendered with states: not typed,
correct, incorrect, current. - The actual text input must remain
accessible and reliably focused. - Show a live progress bar for every
player, using a stable unique accent color per player in that room. -
Show each player's display name, progress percentage, live WPM, and
accuracy. - Clearly distinguish the current user from other players. -
Show connection status and reconnecting state. - Show elapsed time and
race state. - Spectators see the exact same race and live standings but
have no typing input and cannot submit player actions. - Do not make
neon glow so strong that text becomes hard to read. - Use smooth
progress animation, but do not visually interpolate beyond the latest
authoritative server state by a large amount.

**Important input implementation:** Use a real controlled or carefully
managed input element (or textarea) as the source of local keystrokes.
Do not make a decorative text block the only input surface. Handle paste
according to the anti-cheat policy below. Preserve normal keyboard
behavior, selection, backspace, and focus.

#### G. Results screen

Show: - Winner / first-place highlight - Final ranked leaderboard - WPM,
raw WPM if available, accuracy, correct characters, incorrect
characters, completion time - Personal performance summary - Race prompt
difficulty - `Race Again` / `Create New Room` / `Back to Home`

The final result must be identical for every participant and spectator.
Only the server may finalize ranks and results.

#### H. Profile and history

Profile: - Username and avatar/initials - Total races - Wins - Best
WPM - Average WPM - Average accuracy

History: - Date - Difficulty - WPM - Accuracy - Rank - Room code

Do not show fabricated or placeholder statistics as if they were real.
Empty states should explain that stats appear after the first race.

------------------------------------------------------------------------

## 3. Visual design system

### 3.1 Design principles

-   Black-only dark appearance. No light theme.
-   Minimal, high-contrast, performance-oriented interface.
-   Neon accents used for hierarchy and player identity, not everywhere.
-   Monospace font for the passage and numeric race data.
-   Sans-serif font for navigation, labels, and explanatory text.
-   Consistent spacing, alignment, and restrained borders.
-   Motion should communicate state, not distract.

### 3.2 Suggested tokens

Use CSS variables so the theme is consistent and easy to tune.

``` css
:root {
  color-scheme: dark;

  --bg: #050505;
  --surface: #0b0b0f;
  --surface-raised: #111116;
  --border: #24242d;

  --text-primary: #f4f4f5;
  --text-secondary: #a1a1aa;
  --text-muted: #71717a;

  --neon-cyan: #00e5ff;
  --neon-purple: #a855f7;
  --neon-pink: #ff3cac;
  --neon-green: #b6ff00;
  --neon-yellow: #ffe66d;
  --danger: #ff4d6d;
  --success: #b6ff00;

  --radius-sm: 8px;
  --radius-md: 12px;
  --radius-lg: 18px;
}
```

Create a palette of at least 10 distinguishable player colors. Assign
colors deterministically when a player joins a room, avoid duplicate
colors while possible, and retain the assignment for the entire race. Do
not rely on color alone: show names and rank numbers too.

### 3.3 Typography

Recommended: - UI: Inter, Geist, or equivalent sans-serif - Typing
passage and race numbers: JetBrains Mono or equivalent monospace

Use a comfortable passage line-height and font size. The typing passage
should be the dominant content, not the scoreboard.

### 3.4 Interaction details

-   Buttons: subtle neon border/fill on hover and clear focus ring.
-   Primary action: one accent color, not a rainbow gradient.
-   Progress bars: player-specific accent color.
-   Countdown: large and clear, with restrained scale/fade animation.
-   Errors: red/pink, with text explanation.
-   Success: green/cyan accent.
-   Reduced-motion preference: disable nonessential animation.
-   All controls must have visible keyboard focus.

Do not use excessive blur, glow, glassmorphism, background videos, or
decorative image assets.

------------------------------------------------------------------------

## 4. Recommended technical architecture

### 4.1 Architecture principle: authoritative server

The server is the single source of truth for: - Room membership and
roles - Player capacity - Ready state - Selected prompt - Race start/end
timestamps - Accepted typed progress - Live player metrics - Final
ranking and results

Clients must never decide their own official progress, WPM, accuracy,
finish time, or rank. A client may calculate provisional local feedback
for responsiveness, but the server must validate and publish
authoritative state.

### 4.2 Recommended MVP stack

Prefer a TypeScript end-to-end stack unless the existing repository has
a strong established stack. Inspect the repository before making
framework or infrastructure changes.

  -----------------------------------------------------------------------
  Layer                   Recommendation          Purpose
  ----------------------- ----------------------- -----------------------
  Frontend                Next.js + React +       Desktop web UI and
                          TypeScript              routing

  Styling                 Tailwind CSS + CSS      Neon design system
                          variables               

  Components              Accessible component    Consistent UI
                          primitives              

  Backend                 Node.js + TypeScript    APIs and race logic
                          (NestJS or a            
                          well-structured         
                          Fastify/Express         
                          service)                

  Real-time               Socket.IO over          Room channels, events,
                          WebSocket               reconnects

  Database                PostgreSQL              Users, rooms, prompts,
                                                  race history

  ORM                     Prisma or Drizzle       Typed database
                                                  access/migrations

  Shared ephemeral state  Redis                   Presence, room
                                                  coordination, pub/sub
                                                  when horizontally
                                                  scaled

  Authentication          Secure server-side      Registration/login
                          sessions or a reputable 
                          auth library            

  Validation              Zod or equivalent       Validate API and socket
                                                  payloads

  Testing                 Vitest/Jest +           Unit, integration,
                          Playwright              browser tests

  Deployment              Frontend and persistent Reliable WebSocket
                          Node service on         support
                          suitable hosting        
  -----------------------------------------------------------------------

Do not use a serverless request-only runtime for the authoritative live
race loop unless its WebSocket lifecycle and state model are explicitly
designed for it. The race server needs reliable persistent connections.

If the repository already uses a suitable stack, preserve it and adapt
the architecture. Do not rewrite working infrastructure merely to match
this recommendation.

### 4.3 Logical components

1.  **Web client**
    -   Auth screens, dashboard, lobby, race, results, profile.
    -   Connects to the API and Socket.IO server.
    -   Maintains local input state and renders server snapshots.
2.  **HTTP API**
    -   Authentication/session endpoints.
    -   Room creation and room metadata.
    -   Prompt/admin operations.
    -   User profile, stats, and history.
3.  **Real-time gateway**
    -   Authenticates socket connections.
    -   Authorizes room membership and role.
    -   Receives player input events.
    -   Sends room snapshots and state updates.
    -   Handles reconnects and disconnects.
4.  **Race engine**
    -   Owns room state transitions.
    -   Selects prompt.
    -   Runs countdown/start/end lifecycle.
    -   Validates typing input.
    -   Calculates metrics and final ranking.
5.  **Persistence**
    -   PostgreSQL stores durable records.
    -   Redis stores ephemeral room coordination/presence when needed.
    -   Do not write every keystroke to PostgreSQL.

### 4.4 Live synchronization --- mandatory behavior

**Use Socket.IO/WebSockets for race state. Do not implement the race
with polling.**

Expected flow:

1.  Client authenticates over HTTPS and obtains a secure session.
2.  Client opens Socket.IO connection using the session/token.
3.  Client joins a room with a requested role: `player` or `spectator`.
4.  Server verifies identity, room status, role permissions, and
    capacity.
5.  Server sends a complete room snapshot to the new connection.
6.  Host starts the race.
7.  Server selects and locks the prompt, creates the race ID, and sets
    authoritative timestamps.
8.  Server broadcasts a countdown/start event to all room connections.
9.  Players send typing input/progress events.
10. Server validates input and updates canonical player state.
11. Server broadcasts authoritative progress snapshots to all players
    and spectators.
12. On completion or timeout, server finalizes results and broadcasts
    one final result payload.
13. Clients render the final state and fetch persistent history as
    needed.

### 4.5 Synchronization rules

-   Server time is authoritative. Never trust client clocks for race
    duration or ranking.
-   Use a server-generated `raceId` and monotonically increasing
    `sequence` number for race updates.
-   Every race event should include `roomId` and `raceId` where
    relevant.
-   Ignore stale updates with a sequence lower than the latest applied
    sequence.
-   A client joining mid-race receives a complete snapshot, not just
    future events.
-   Reconnect must restore the same user and role after
    re-authentication.
-   A reconnecting player resumes from server-accepted progress; never
    trust local progress as canonical.
-   Use acknowledgements for input batches where appropriate.
-   Handle duplicate messages idempotently using event IDs or sequence
    numbers.
-   Do not broadcast every database mutation. Broadcast compact state
    updates.
-   Coalesce progress broadcasts (recommended initial target: 5--10
    updates/second per room) while accepting input events more
    frequently if needed.
-   Keep the input loop responsive locally; use server acknowledgements
    to reconcile.
-   Measure end-to-end update latency and dropped/reordered event
    behavior.

### 4.6 Event protocol

Use a typed event contract shared by frontend and backend. Suggested
event names:

**Client → server**

  Event                     Purpose                       Authorization
  ------------------------- ----------------------------- ---------------------------
  `room:join`               Join as player or spectator   Authenticated
  `room:leave`              Leave room                    Room member
  `room:ready`              Toggle ready                  Player only, lobby
  `room:start`              Start race                    Host only
  `race:input`              Submit typed input/batch      Player only, running race
  `race:request_snapshot`   Request current state         Room member
  `race:rematch`            Request rematch               Player/host policy

**Server → client**

  Event                    Purpose
  ------------------------ ----------------------------------
  `room:snapshot`          Full room state
  `room:member_joined`     Presence update
  `room:member_left`       Presence update
  `room:updated`           Lobby metadata/ready changes
  `race:countdown`         Countdown timing
  `race:started`           Race ID, prompt, start timestamp
  `race:progress`          Authoritative progress snapshot
  `race:player_finished`   Player finish update
  `race:completed`         Final ranked results
  `room:error`             Safe, structured error
  `connection:status`      Reconnect/presence status

Example progress payload:

``` ts
type RaceProgress = {
  roomId: string;
  raceId: string;
  sequence: number;
  serverTimestamp: number;
  players: Array<{
    userId: string;
    displayName: string;
    color: string;
    status: "typing" | "finished" | "disconnected";
    acceptedCharacters: number;
    correctCharacters: number;
    incorrectCharacters: number;
    progressPercent: number;
    wpm: number;
    accuracy: number;
    finishedAt: number | null;
  }>;
};
```

Example input payload:

``` ts
type RaceInput = {
  roomId: string;
  raceId: string;
  eventId: string;
  clientSequence: number;
  input: string;
};
```

The server must derive the authenticated user ID from the
connection/session, not trust a `userId` in the payload.

### 4.7 Race state machine

Implement explicit server-side states:

``` text
WAITING
  ├── host starts (all required players ready)
  ▼
COUNTDOWN
  ├── countdown completes
  ▼
RUNNING
  ├── all players finish OR time limit reached
  ▼
COMPLETED
  ├── rematch/new race
  ▼
WAITING (new race ID)
```

A room may also transition to `CLOSED` due to host/idle policy.

Rules: - Only the host can start a race. - A room needs at least 2 ready
active players by default. - Prompt and difficulty are immutable after
countdown begins. - A player cannot join as an active competitor after
the race starts. - Spectators may join during any non-closed room
state. - A player who disconnects remains reserved for a configurable
grace period (recommended 30 seconds); if they reconnect, restore their
accepted progress. - If a player does not reconnect, mark them
disconnected/forfeit according to the result policy. - The server, not
the client, decides when the race ends. - Recommended race timeout: 5
minutes, configurable by the server.

------------------------------------------------------------------------

## 5. Typing engine, scoring, and statistics

### 5.1 Prompt library

Store curated passages in PostgreSQL. Each prompt should have: - ID -
Text - Difficulty - Language - Character count - Word count (derived or
stored) - Active flag - Source/license metadata if applicable - Created
timestamp

Difficulty guidance (initial defaults; tune after playtesting):

  -----------------------------------------------------------------------
  Difficulty                          Content characteristics
  ----------------------------------- -----------------------------------
  Easy                                Common words, short sentences,
                                      simple punctuation

  Medium                              Longer sentences, mixed
                                      punctuation, less common words

  Hard                                Complex punctuation, numbers,
                                      capitalization, varied vocabulary
  -----------------------------------------------------------------------

Use a random prompt from the selected difficulty. Avoid immediately
repeating a prompt for the same room/host where possible. The server
must choose it once per race and send the same exact text to every
participant.

Do not call an LLM to generate the race passage at race start in the
MVP. Runtime generation introduces latency, nondeterminism, content
moderation requirements, and fairness problems. Curate a sufficiently
large library instead.

### 5.2 Input validation

For every submitted input: - Verify the sender is an active player in
this room. - Verify the room and race are in `RUNNING`. - Verify the
race ID matches the current race. - Enforce maximum payload size. -
Enforce reasonable event rate limits. - Compare the submitted text
against the assigned passage. - Derive accepted progress from the
canonical input, not a claimed percentage. - Reject impossible jumps,
stale sequence numbers, duplicate event IDs, and invalid state
transitions. - Never accept a client-submitted WPM, accuracy, finish
time, or rank as authoritative.

Choose and document one input model: - **Recommended MVP:** client sends
the current typed string or a small ordered input batch; server
validates it against the prompt and returns accepted progress. - Keep
the protocol consistent. Do not mix incompatible full-string and delta
semantics without explicit versioning.

### 5.3 Typing behavior

Define the typing rules before implementation: - Backspace is allowed. -
Incorrect characters are visibly marked. - Decide whether users must
correct errors before advancing. Recommended: allow normal typing but
calculate accuracy over all attempted characters; the player may
continue after a mistake. - The displayed passage should show
correct/incorrect/current states. - Prevent input after the server marks
a player finished. - Disable paste by default in competitive races; if
disabled, explain it in the lobby/rules. Treat this as a fairness
measure, not strong security.

### 5.4 Metrics

Use standard, clearly documented formulas.

Let: - `T` = elapsed time in minutes, calculated from server
timestamps. - `C` = total characters typed/accepted for metric
purposes. - `Correct` = number of correct characters. - `Incorrect` =
number of incorrect characters.

**Gross WPM:**

`grossWPM = (totalCharactersTyped / 5) / elapsedMinutes`

**Net WPM (recommended headline WPM):**

`netWPM = max(0, grossWPM - (incorrectCharacters / 5) / elapsedMinutes)`

Alternatively, use `correctCharacters / 5 / elapsedMinutes` as a simpler
net measure. Select one formula, document it in the UI/help text, and
use it consistently across live and final results.

**Accuracy:**

`accuracy = correctCharacters / max(1, totalCharactersTyped) * 100`

**Progress:**

`progressPercent = acceptedCorrectPrefixLength / promptCharacterCount * 100`

Be precise about the distinction between characters attempted and
correctly completed. Do not let a user with many incorrect characters
appear farther ahead than their verified correct position.

**Ranking:** 1. Players who complete the passage rank above incomplete
players. 2. Completed players rank by server-recorded finish time. 3.
Incomplete players rank by verified correct progress, then accuracy,
then server timestamp as a deterministic tie-breaker. 4. Persist the
exact final ordering.

If the product prefers highest WPM as the winner rather than fastest
completion, make that a deliberate product decision. For the MVP,
**first correct completion wins**; WPM and accuracy are performance
statistics, not an alternate winner calculation.

### 5.5 Per-race and lifetime stats

Per race: - Rank - Net WPM - Gross WPM (optional) - Accuracy - Correct
characters - Incorrect characters - Total attempted characters -
Completion time - Finished / incomplete / disconnected status -
Difficulty

Lifetime: - Total races - Wins - Best WPM - Average WPM - Average
accuracy - Best time by difficulty - Recent race history

Aggregate stats from persisted race results. Avoid maintaining
aggregates only in browser state.

------------------------------------------------------------------------

## 6. Data model

Use relational tables with foreign keys and indexes. Suggested schema
(adapt naming to the chosen ORM):

### `users`

-   `id` UUID primary key
-   `username` unique
-   `email` unique
-   `password_hash` (if using password auth)
-   `created_at`
-   `updated_at`

### `rooms`

-   `id` UUID primary key
-   `code` unique, indexed
-   `name`
-   `host_user_id` FK users
-   `difficulty` enum: `EASY | MEDIUM | HARD`
-   `status` enum: `WAITING | COUNTDOWN | RUNNING | COMPLETED | CLOSED`
-   `visibility` enum: `PRIVATE` (MVP)
-   `created_at`
-   `updated_at`
-   `expires_at`

### `room_members`

-   `id` UUID primary key
-   `room_id` FK rooms
-   `user_id` FK users
-   `role` enum: `PLAYER | SPECTATOR`
-   `status` enum: `CONNECTED | DISCONNECTED | LEFT`
-   `ready` boolean
-   `color` string
-   `joined_at`
-   `left_at`
-   Unique/constraint policy to prevent duplicate active membership for
    the same user/room.

### `prompts`

-   `id` UUID primary key
-   `text`
-   `difficulty` enum
-   `language`
-   `is_active`
-   `source`
-   `created_at`

### `races`

-   `id` UUID primary key
-   `room_id` FK rooms
-   `prompt_id` FK prompts
-   `difficulty`
-   `status`
-   `countdown_started_at`
-   `started_at`
-   `ended_at`
-   `created_at`

### `race_results`

-   `id` UUID primary key
-   `race_id` FK races
-   `user_id` FK users
-   `rank`
-   `net_wpm`
-   `gross_wpm`
-   `accuracy`
-   `correct_characters`
-   `incorrect_characters`
-   `attempted_characters`
-   `completion_time_ms`
-   `result_status`
-   `created_at`
-   Unique `(race_id, user_id)`.

Use Redis or in-memory room state for hot race updates. Persist durable
race lifecycle transitions and final results. Do not persist each
keystroke as a relational row.

------------------------------------------------------------------------

## 7. API and authorization outline

HTTP endpoints (adapt to project conventions):

  Method   Route                        Purpose
  -------- ---------------------------- -------------------
  POST     `/api/auth/register`         Create account
  POST     `/api/auth/login`            Authenticate
  POST     `/api/auth/logout`           End session
  GET      `/api/me`                    Current user
  GET      `/api/me/stats`              Lifetime stats
  GET      `/api/me/history`            Race history
  POST     `/api/rooms`                 Create room
  GET      `/api/rooms/:code`           Room metadata
  POST     `/api/rooms/:code/join`      Join with role
  POST     `/api/rooms/:code/leave`     Leave room
  GET      `/api/rooms/:code/results`   Completed results

The socket layer handles real-time lobby and race actions. Avoid
duplicating the same state-changing action through HTTP and socket APIs
unless there is a clear reason.

Authorization matrix:

  Action                              Host   Player   Spectator
  ---------------------------- ----------- -------- -----------
  View room                            Yes      Yes         Yes
  View live race                       Yes      Yes         Yes
  Change difficulty in lobby           Yes       No          No
  Start race                           Yes       No          No
  Ready/unready                        Yes      Yes          No
  Submit typing input            If player      Yes          No
  See final results                    Yes      Yes         Yes
  Kick member                    Host only       No          No

Enforce permissions on the server for every action. Hiding a button in
the UI is not authorization.

------------------------------------------------------------------------

## 8. Security, fairness, and abuse prevention

Minimum requirements: - HTTPS/WSS in production. - Secure, HTTP-only,
SameSite cookies for browser sessions where applicable. - Password
hashing with Argon2id or a reputable auth provider. - Validate all HTTP
and socket payloads. - Rate-limit login, registration, room creation,
joins, and socket input. - Check authorization on every room action. -
Protect against room-code guessing with sufficient entropy and rate
limits. - Enforce payload-size limits. - Prevent one account from
occupying multiple active player slots in the same room. - Do not expose
email or private account details to room members. - Sanitize usernames
and room names. - Avoid logging passwords, session tokens, or full
sensitive payloads. - Add CSRF protection if using cookie-authenticated
state-changing HTTP routes. - Apply origin checks to WebSocket
handshakes.

Anti-cheat MVP: - Server-authoritative progress and timing. - Input
sequence validation. - No client-provided score or finish time. - Paste
disabled in the race UI (best-effort only). - Rate limits and maximum
plausible input throughput checks. - Record suspicious events for
review, but do not automatically ban users based on one heuristic.

Do not claim that paste prevention or browser-side restrictions make
cheating impossible. A determined user can automate browser input. The
goal of MVP is to prevent trivial score spoofing and make results
reasonably fair.

------------------------------------------------------------------------

## 9. Reconnection, presence, and failure handling

This is a core feature, not a later polish item.

-   Socket disconnect should immediately mark the member as temporarily
    disconnected.
-   Keep the player's accepted progress on the server.
-   Permit reconnection for a 30-second grace period (configurable).
-   On reconnect, authenticate again, verify room membership, and send a
    full snapshot.
-   Resume from server-accepted progress.
-   Spectators can reconnect and receive the latest snapshot.
-   If the server restarts, recover or safely terminate active races. Do
    not silently invent results.
-   If a room is no longer available, show a clear room-expired/closed
    message.
-   Show `Connected`, `Reconnecting…`, or `Disconnected` status in the
    UI.
-   Ensure a duplicate tab/session cannot corrupt one user's race state.

------------------------------------------------------------------------

## 10. Performance and scalability

MVP target: - 10 active players per room. - Multiple spectators per
room, subject to sensible connection/rate limits. - Smooth updates under
normal broadband conditions. - Initial progress broadcast cadence around
5--10 Hz per room. - No polling for live progress. - Room updates should
be compact and avoid sending the full prompt on every progress event.

Scaling path: 1. Start with one persistent real-time server and one
PostgreSQL database. 2. Add Redis adapter/pub-sub when running multiple
Socket.IO instances. 3. Use sticky sessions if required by the chosen
Socket.IO deployment mode. 4. Keep room ownership/state coordination
explicit when horizontally scaling. 5. Add load tests before increasing
connection limits. 6. Consider regional deployment only when real usage
and latency justify it.

Do not introduce microservices, Kubernetes, Kafka, or complex
distributed infrastructure for the MVP without measured need.

------------------------------------------------------------------------

## 11. Observability

Capture structured logs and metrics for: - Socket
connections/disconnections - Room creation/join/leave - Race start/end -
Input validation failures - Reconnect attempts and success - Room
capacity rejections - Server errors

Track: - Active socket connections - Active rooms - Players and
spectators per room - Server-to-client progress update latency - Input
acknowledgement latency - Reconnection success rate - Race
completion/error rate - API error rate - Database latency

Never log passwords, session tokens, or unnecessary personal
information.

------------------------------------------------------------------------

## 12. Testing and acceptance criteria

### 12.1 Unit tests

Test: - Prompt selection by difficulty - Scoring formulas - Accuracy and
WPM edge cases - Ranking and tie-breakers - Room state transitions -
Role authorization - Player capacity enforcement - Event
sequence/idempotency handling - Input validation and rate limiting

### 12.2 Integration tests

Test: - Register/login/logout - Create room and join by code - Ten
players can join; the eleventh cannot join as player - Spectators can
join without consuming player capacity - Spectators cannot submit typing
input or start races - Host-only controls are enforced server-side - All
players receive the same prompt and race ID - Countdown uses the same
server start timestamp - Progress is broadcast to all players and
spectators - A late spectator receives the current snapshot - A
reconnecting player resumes accepted progress - Final results are
identical for all clients - Race history and lifetime stats are
persisted correctly

### 12.3 End-to-end acceptance criteria

The MVP is not complete until all of the following work in a real
browser session:

1.  Two or more authenticated users can create/join the same room.
2.  Ten active players can coexist in one room.
3.  An eleventh user cannot enter as a player but can enter as a
    spectator.
4.  A spectator sees live progress but cannot type or affect the race.
5.  Host starts the race and all clients receive the same prompt and
    synchronized countdown.
6.  When one player types, every other connected client sees that
    player's progress update without refreshing.
7.  Progress and final scores are computed by the server.
8.  A late spectator receives an accurate current-state snapshot.
9.  A disconnected player can reconnect within the grace period without
    losing server-accepted progress.
10. Results and ranks are consistent across every client.
11. Race history is saved and appears in the user's profile.
12. No light theme or accidental white surfaces appear in the
    application.

### 12.4 Load and browser testing

-   Simulate multiple rooms with 10 players each.
-   Add spectator connections and test broadcast fan-out.
-   Measure update latency under load.
-   Test Chrome, Edge, and Firefox desktop.
-   Test tab refresh, network loss, duplicate events, and server
    restart.
-   Test keyboard-only operation and reduced-motion preference.

------------------------------------------------------------------------

## 13. Development roadmap

Build in vertical slices. Each slice should run end-to-end before moving
on.

### Milestone 0 --- Repository inspection and foundation

-   Inspect existing files, package manager, scripts, framework,
    conventions, and current app behavior.
-   Identify whether an existing backend/database/auth setup should be
    reused.
-   Write a concise implementation plan before modifying the repository.
-   Establish environment configuration and local development
    instructions.
-   Add linting, formatting, type checking, and tests if absent.

**Exit condition:** The app runs locally and the architecture is
documented.

### Milestone 1 --- UI shell and authentication

-   Implement design tokens and shared layout.
-   Build signup/login/logout.
-   Add protected dashboard and profile shell.
-   Add loading, validation, and error states.

**Exit condition:** Users can register, log in, log out, and access
protected pages.

### Milestone 2 --- Rooms and lobby

-   Database schema and migrations.
-   Create room and generate unique room code.
-   Join room as player/spectator.
-   Enforce 10-player cap atomically on the server.
-   Host controls, ready state, lobby presence.
-   Share/copy room link.

**Exit condition:** Multiple authenticated browser sessions can enter
the same lobby with correct roles and capacity.

### Milestone 3 --- Real-time race engine

-   Socket authentication and room authorization.
-   Server-side room state machine.
-   Prompt library and difficulty-based selection.
-   Ready checks and synchronized countdown.
-   Input validation and authoritative progress.
-   Broadcast progress to all room clients.
-   Spectator read-only view.
-   Reconnection and snapshot recovery.

**Exit condition:** Two or more browsers can complete a synchronized
race and observe each other's live progress. This milestone is the
highest priority.

### Milestone 4 --- Scoring and persistence

-   WPM and accuracy calculation.
-   Deterministic final ranking.
-   Race result persistence.
-   Profile stats and race history.
-   Results screen.

**Exit condition:** The same authoritative result appears for all
participants and is saved.

### Milestone 5 --- Visual polish and reliability

-   Refine neon-dark design.
-   Animations and player color assignment.
-   Empty/loading/error/reconnect states.
-   Accessibility and keyboard focus.
-   Integration, E2E, and load tests.
-   Production deployment and monitoring.

**Exit condition:** All acceptance criteria pass and the app is
deployable.

------------------------------------------------------------------------

## 14. Suggested repository organization

Adapt to the existing repository. Do not force a monorepo if the current
structure is already clear.

``` text
/
├── apps/
│   ├── web/
│   │   ├── app/
│   │   ├── components/
│   │   ├── features/
│   │   │   ├── auth/
│   │   │   ├── rooms/
│   │   │   ├── race/
│   │   │   ├── results/
│   │   │   └── profile/
│   │   ├── hooks/
│   │   ├── lib/
│   │   └── styles/
│   └── server/
│       ├── src/
│       │   ├── auth/
│       │   ├── rooms/
│       │   ├── realtime/
│       │   ├── race-engine/
│       │   ├── prompts/
│       │   ├── results/
│       │   └── stats/
│       └── tests/
├── packages/
│   └── shared/
│       ├── types/
│       ├── events/
│       └── validation/
├── prisma/                 # or chosen ORM migrations/schema
├── docs/
├── .env.example
└── README.md
```

------------------------------------------------------------------------

## 15. Environment variables

Create `.env.example` with names and safe placeholders only:

``` dotenv
NODE_ENV=development
WEB_URL=http://localhost:3000
API_URL=http://localhost:4000
DATABASE_URL=
REDIS_URL=
SESSION_SECRET=
```

Add other variables only when the selected implementation needs them.
Never commit real credentials. Validate required environment variables
at startup and fail with a clear message.

------------------------------------------------------------------------

## 16. Antigravity CLI execution instructions

Use this section as the implementation contract for the coding agent.

### 16.1 Operating rules

1.  **Inspect before coding.** Read the existing repository, README,
    package scripts, environment files, database schema, and current
    components before changing anything.
2.  Preserve existing working code and conventions wherever reasonable.
3.  Do not assume a technology is installed. Verify dependencies and
    versions.
4.  Do not overwrite user work or delete files without a clear need.
5.  Build the application in the milestones above. Do not attempt a
    giant one-shot implementation.
6.  Prioritize a genuinely working real-time race over decorative UI
    polish.
7.  The real-time race must use WebSockets/Socket.IO. Polling is not an
    acceptable substitute.
8.  The server is authoritative for membership, race state, prompt,
    timing, progress, scoring, and ranking.
9.  Use shared typed event definitions and runtime validation for socket
    payloads.
10. Enforce spectator permissions and the 10-player cap on the backend,
    not only in the UI.
11. Add tests with every meaningful feature. Do not claim a test passed
    unless it was actually run.
12. Run formatting, lint, type checking, unit tests, and relevant
    integration/E2E tests after changes.
13. Keep README and `.env.example` updated.
14. If a requirement is ambiguous, choose the simplest secure behavior
    consistent with this specification and document the decision.
15. Do not add unrelated features or unnecessary infrastructure.

### 16.2 Critical implementation requirements

-   A race is one server-owned state machine, not independent client
    timers.
-   All players in a race use one server-selected prompt and one race
    ID.
-   All clients derive elapsed time from server timestamps with local
    display interpolation only.
-   The server validates player input and calculates official progress.
-   Every progress update includes a monotonic sequence number.
-   Late joiners and reconnecting clients receive a complete room/race
    snapshot.
-   Spectators are read-only at the protocol level.
-   The 10-player limit must be enforced atomically to prevent
    simultaneous join races.
-   Race results are persisted once and are immutable after completion,
    except for an explicit administrative correction mechanism.
-   A player disconnect must not erase accepted progress.
-   Do not persist every keystroke to PostgreSQL.
-   The UI must show clear connecting/reconnecting/disconnected states.
-   The interface must remain dark-only.

### 16.3 Definition of done

A feature is done only when: - It works in the browser. - Server-side
authorization is implemented. - Input validation is implemented. -
Loading, empty, error, and reconnect states are handled where
relevant. - Tests cover the important behavior. - Type checking and
linting pass. - Documentation is updated. - No fake data is presented as
real persisted data. - No critical console errors or unhandled server
errors remain.

### 16.4 First task for the agent

Do not immediately generate the entire application.

First: 1. Inspect the repository and report its current stack and
structure. 2. Identify existing code that can be reused. 3. Compare the
current state against this specification. 4. Propose a
milestone-by-milestone implementation plan with files/modules likely to
change. 5. Identify blockers, missing environment services, and required
secrets. 6. Then begin Milestone 0 and Milestone 1, unless the user
explicitly asks to start elsewhere.

After each milestone, provide: - What was implemented - Important files
changed - Commands executed - Tests and their actual results - Known
limitations - The next milestone

------------------------------------------------------------------------

## 17. Product decisions to keep configurable

Use sensible defaults, but centralize these values so they can be
changed without rewriting the race engine:

  Setting                                         MVP default
  ---------------------------- ------------------------------
  Maximum active players                                   10
  Minimum players to start                                  2
  Countdown                                         3 seconds
  Reconnect grace period                           30 seconds
  Idle room expiry                                 30 minutes
  Maximum race duration                             5 minutes
  Progress broadcast cadence                         5--10 Hz
  Room visibility                                     Private
  Spectators                                          Enabled
  Paste                          Disabled in competitive race
  Theme                                             Dark only

These are initial product defaults, not hard-coded assumptions scattered
across the codebase.

------------------------------------------------------------------------

## 18. Final product quality bar

The finished MVP should feel like a real multiplayer game, not a typing
form with a leaderboard attached.

The defining experience is:

1.  A user creates a room and shares a code.
2.  Friends join as players or spectators.
3.  Everyone sees the same passage and countdown.
4.  As players type, their color-coded progress moves live for everyone.
5.  The race ends with a server-verified leaderboard.
6.  Results are saved and contribute to each player's profile
    statistics.

**Non-negotiable:** Live synchronization, spectator read-only behavior,
server-authoritative scoring, and reconnection must work before the
product is considered an MVP. A visually impressive interface without
reliable multiplayer synchronization is not an acceptable
implementation.
