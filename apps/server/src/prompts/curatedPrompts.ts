import type { Difficulty } from "@neontype/shared";

export interface CuratedPrompt {
  difficulty: Difficulty;
  text: string;
  source: string;
}

export const CURATED_PROMPTS: CuratedPrompt[] = [
  // EASY — 10 everyday passages (110-130 words each, common words, simple punctuation)
  {
    difficulty: "EASY",
    text: "The rain stopped before noon, and a cool breeze moved across the quiet street while the corner cafe opened its wooden doors. Early guests carried warm mugs to sunny tables by the window and watched bright leaves drift over the wet pavement. Inside the bakery kitchen, fresh loaves rested on iron racks beside jars of sweet honey and cinnamon. After a slow breakfast, friends walked toward the river trail where small white clouds floated high above the distant green hills. By midday the neighborhood felt awake, peaceful, and steady, with soft music playing near the open garden gate. Shoppers lingered along the brick sidewalk chatting about plans for the sunny weekend ahead.",
    source: "typr-curated-v2",
  },
  {
    difficulty: "EASY",
    text: "Every morning she checks the weather, brews a fresh cup of coffee, and walks down the shaded path near the wide river. Runners pass by at a steady pace while tall oak trees sway gently in the clean morning air. She carries a small blue notebook in her coat pocket to write down short ideas for her writing group. When she returns home, the kitchen smells faintly of toasted oats and dark roast beans. Ten quiet minutes of reading before work always clears her mind and sets a calm rhythm for the entire day ahead. Later that afternoon, she reviews those morning notes carefully and shares her favorite stories around the table.",
    source: "typr-curated-v2",
  },
  {
    difficulty: "EASY",
    text: "A steady rhythm helps your fingers glide smoothly over the keyboard without rushing past simple words or missing clean spaces. Good typists keep their shoulders relaxed, their wrists level, and their eyes focused slightly ahead of the active letter. When you slow down just enough to avoid silly slips, your natural pace improves far faster than forcing frantic bursts of speed. Over several short practice sessions, familiar letter pairs begin to feel almost effortless. Soon your hands move across whole sentences as naturally as speaking aloud in a quiet room. Before many weeks pass, long paragraphs stop feeling tiresome and turn into an easy daily warm up.",
    source: "typr-curated-v2",
  },
  {
    difficulty: "EASY",
    text: "Small lights glowed along the harbor as wooden boats returned home under a clear dark sky filled with bright silver stars. Crews tied thick ropes around weathered posts and lifted heavy baskets onto the stone pier while gulls circled overhead. Near the lighthouse wall, warm lanterns flickered beside a chalkboard listing the morning tides. Shopkeepers swept fine sand off wooden porches and stacked empty crates neatly behind low brick walls along the narrow lane. Within an hour the busy waterfront grew calm again, leaving only gentle harbor waves tapping slowly against the quiet stone steps until early dawn arrived over the bay. Watchmen poured warm soup before beginning another quiet shift outside.",
    source: "typr-curated-v2",
  },
  {
    difficulty: "EASY",
    text: "Good posture and relaxed hands make long typing sessions feel smooth, even when the clock is ticking down near the finish line. Sit upright with both feet flat on the floor so your elbows rest comfortably near your sides without tension. Let each finger return lightly to the center home row after pressing keys on the upper or lower edges. Rather than staring down at printed letters, trust your memory and watch the sentence unfold on screen. With calm focus and patient repetition, both speed and accuracy climb together week after week. Taking a quick breath before each new line keeps your shoulders loose from start to end.",
    source: "typr-curated-v2",
  },
  {
    difficulty: "EASY",
    text: "The afternoon train arrived right on time, carrying smiling travelers who wanted to reach the sandy coast before sunset. Bags were stacked neatly overhead while families shared fresh apples, cold water, and folded paper maps along the narrow aisle. Through wide dusty windows, green pastures slowly gave way to rocky cliffs and tall grass bending in the crisp sea wind. Children pressed their noses near the cool glass to count distant white sailboats crossing the sparkling blue bay. As the station bell rang out clearly, everyone stepped down onto the bright timber platform ready for a peaceful evening walk beside the warm ocean water. Shoppers soon gathered seashells and listened closely to waves crashing softly against smooth harbor boulders.",
    source: "typr-curated-v2",
  },
  {
    difficulty: "EASY",
    text: "Clean code is easy to read, simple to test, and clear to anyone who opens the project file many months later. Choosing honest variable names saves teammates from guessing what a helper function might return or change behind the scenes. Small modules with single clear tasks stay much easier to fix than giant tangled blocks hidden inside one file. Writing brief examples and simple checks around common edge cases catches subtle bugs long before players notice them. In the long run, clear habits always beat clever tricks that nobody can explain later. Careful documentation also welcomes new contributors and keeps every shared release predictable and safe.",
    source: "typr-curated-v2",
  },
  {
    difficulty: "EASY",
    text: "Practice for a few focused minutes each day and your accuracy will rise long before you notice your typing speed climbing. Treating every session like calm music practice teaches your hands how to stay light, even during unfamiliar or longer words. If a word feels clumsy, take a steady breath and type the whole shape smoothly instead of jabbing hard at single keys. Over a couple of quiet weeks, stubborn errors fade steadily away and long paragraphs feel surprisingly comfortable to complete. Consistency builds lasting real skill much more reliably than rare marathon sessions late at night when your tired eyes start drifting off the bright screen before finishing cleanly.",
    source: "typr-curated-v2",
  },
  {
    difficulty: "EASY",
    text: "A gray cat slept soundly on the warm kitchen windowsill while heavy silver clouds drifted slowly over the distant green hills. Outside in the yard, rainwater pooled around smooth garden stones and shiny drops hung from broad tomato leaves. Once the brief shower passed, small sparrows fluttered down to hop along the wooden fence and search for stray seeds. Someone opened the back door gently, letting fresh earth scent and cool breezes wash through the quiet hallway. The cat stretched both front paws forward, blinked twice in the soft light, and curled back asleep beside a stack of old woven wool blankets near the cozy brass floor lamp.",
    source: "typr-curated-v2",
  },
  {
    difficulty: "EASY",
    text: "Keep your eyes on the next word rather than down at your hands, and stay calm if a single letter goes slightly astray. Reading slightly ahead gives your brain a tiny head start so every finger moves smoothly in sequence instead of pausing between common words. When soft light shines cleanly from behind your desk, clear screen contrast keeps eye strain low during long evenings at home. Drinking plenty of cool water and taking brief stretch breaks keeps your wrists loose and nimble throughout every practice session. Before long, finishing full pages feels effortless, quick, smooth, calm, and genuinely fun every single sunny afternoon.",
    source: "typr-curated-v2",
  },

  // MEDIUM — 10 nuanced multi-sentence passages (110-130 words each)
  {
    difficulty: "MEDIUM",
    text: "Although the early prototype looked straightforward on paper, testing under realistic network jitter uncovered subtle timing hazards whenever multiple players typed simultaneously. Local browser clocks occasionally drifted apart, causing live progress bars to flicker backward whenever delayed packets arrived out of order. Engineers solved the conflict by anchoring every race countdown, broadcast tick sequence, and finish validation cleanly to one authoritative server clock. Clients still echo keystrokes instantaneously on screen so input feels razor sharp, yet final race placements rely exclusively on ordered events checked at the gateway. That disciplined boundary keeps multiplayer matches fair, deterministic, resilient, and remarkably responsive across uneven wireless connections around the world. Even latecomers joining noisy rooms receive crisp live state snapshots without any jarring delays.",
    source: "typr-curated-v2",
  },
  {
    difficulty: "MEDIUM",
    text: "Precision matters far more than frantic speed; a single careless punctuation slip often costs more rhythm than maintaining a measured cadence across whole paragraphs. When typists chase raw bursts without reading ahead, tiny hesitations accumulate at common consonant clusters and break smooth hand alternation. Conversely, keeping fingers light over the home row promotes steady recovery whenever unfamiliar vocabulary briefly interrupts automatic muscle memory. Skilled competitors listen to the quiet cadence of even keystrokes, treating clean spaces as tiny checkpoints rather than rushed afterthoughts. Over months of deliberate daily practice, remarkable typing velocity emerges naturally as a reliable byproduct of calm, relaxed mechanical control. Every accurate phrase builds quiet confidence under intense clock pressure.",
    source: "typr-curated-v2",
  },
  {
    difficulty: "MEDIUM",
    text: "When the mountain observatory dome rotated open shortly before midnight, astronomers carefully calibrated secondary mirrors, verified coolant loops, and awaited stable thermal equilibrium. Thin high-altitude air carried crisp starlight while automated servos countered slight structural flex across the steel telescope truss. Each long camera exposure required patient continuous monitoring: subtle wind gusts or distant passing aircraft could spoil delicate spectral frames captured deep inside faint nebulae. Back inside the warm control alcove, analysts inspected calibration curves line by line and cataloged newly resolved star clusters across wide digital plates. Dawn eventually painted soft amber light across snowy mountain peaks below as shutdown checklists concluded cleanly before sunrise.",
    source: "typr-curated-v2",
  },
  {
    difficulty: "MEDIUM",
    text: "Every competitive interface demands strict visual restraint: disciplined contrast, predictable keyboard focus order, and zero clutter keep human attention anchored squarely on performance. Flashing banners or decorative animations steal precious milliseconds of cognitive bandwidth right when players need crisp peripheral clarity. Instead, muted charcoal panels frame vibrant character highlights so typing mistakes register cleanly without dazzling dark-adapted eyes. Thoughtful keyboard shortcuts like stepping straight from active input to reload preserve natural momentum across repeated warmups and quick sprints. Good interface craft whispers quietly in the background, amplifying focus and precision rather than competing directly with the typist for attention during intense championship races.",
    source: "typr-curated-v2",
  },
  {
    difficulty: "MEDIUM",
    text: "Because independent browser clocks drift slightly across laptops and desktops, multiplayer engines designate a single unified authoritative timeline to arbitrate starts, checkpoints, and close finishes. Each client maintains a continuously updated clock offset calculated cleanly from fresh server timestamps embedded inside every handshake and progress broadcast. When several racers cross the final character within fractions of a second, deterministic server tiebreakers guarantee identical standings across every open player and spectator window. Meanwhile, atomic room membership locks prevent late arrivals from squeezing past active player capacity limits during sudden concurrent traffic bursts. Careful systems architecture ensures every competitive victory feels transparent, verified, consistent, reliable, and thoroughly earned.",
    source: "typr-curated-v2",
  },
  {
    difficulty: "MEDIUM",
    text: "Throughout late autumn, coastal cargo ferries navigated narrow rocky channels between volcanic islands, relying on steady radar sweeps and experienced captains whenever dense fog rolled inland. Deep ocean swells lifted steel bows steadily as alert deck crews checked heavy steel chains securing supply containers against sudden gusts. Inside the darkened wheelhouse, soft amber instruments illuminated tidal charts and harbor markers while distant coastal foghorns echoed softly across dark waves. Passengers lingered near warm cabin vents sipping hot spiced tea and watching pale foam trails vanish steadily astern. By early dawn, sheltered harbor waters welcomed their safe arrival alongside weathered timber wharves bustling quietly with busy morning fishing boats.",
    source: "typr-curated-v2",
  },
  {
    difficulty: "MEDIUM",
    text: "Seasoned mechanical keyboard enthusiasts rarely bottom out every switch forcefully; instead, they float lightly above actuation depth and let balanced spring tension rebound smoothly. Anticipating awkward consecutive shifts between opposite hands turns jagged finger stretches into fluid rolling motions across alternating keys. Recording personal practice runs reveals hidden habits, such as lingering briefly on double vowels or pausing unnecessarily right after tricky semicolons. Targeted drills aimed directly at those stubborn bigrams gradually transform awkward speed bumps into effortless rhythmic bridges. True keyboard mastery hides inside steady consistency across full lengthy paragraphs rather than lucky short sprints over overly familiar test phrases during relaxed daily warmups.",
    source: "typr-curated-v2",
  },
  {
    difficulty: "MEDIUM",
    text: "Before deploying critical services into production, platform engineers simulated abrupt socket disconnects, audited atomic database concurrency locks, and verified smooth live state recovery upon reconnection. During brief wireless network dropouts, active players retained their latest accepted character sequence inside resilient shared memory rather than losing hard-won race progress. Spectators entering mid-match immediately received complete active telemetry snapshots without disturbing racers or leaking hidden private controls. Automated integration test suites exercised dozens of parallel clients hammering event handlers at peak throughput to prove predictable low latency under load. Disciplined engineering verification transforms fragile weekend prototypes into dependable real-time competition platforms built cleanly for daily traffic.",
    source: "typr-curated-v2",
  },
  {
    difficulty: "MEDIUM",
    text: "Inside the soundproof mastering studio, audio engineers carefully adjusted ribbon microphone angles, trimmed subtle low-frequency resonance, and balanced stereo vocals with patient surgical precision. Classic analog preamps lent gentle harmonic warmth while calibrated digital meters monitored clean headroom across dynamic orchestral swells. Rather than compressing every track flat, the lead producer preserved natural quiet passages so dramatic choruses landed with crisp emotional weight. Session musicians gathered around studio monitors scribbling subtle tempo adjustments onto well-worn parchment sheets between acoustic takes. Late into the quiet evening, final reference playback filled the oak-paneled room with spacious, natural balance, rich depth, and warm acoustic clarity.",
    source: "typr-curated-v2",
  },
  {
    difficulty: "MEDIUM",
    text: "Despite brisk winds sweeping steadily across the limestone ridge, the geological survey crew logged elevation markers, packed delicate brass transits carefully, and descended well before dusk. Exposed trail switchbacks wound past ancient stunted pines whose twisted branches revealed decades of fierce winter gales blowing off the western plateau. At high base camp, field scientists sketched distinct rock strata inside waterproof notebooks and labeled mineral specimens wrapped neatly inside canvas pouches. Warm vegetable stew simmered steadily above a shielded camp stove while bright stars pierced crisp mountain darkness overhead. Clear morning skies promised sweeping open visibility across the distant rugged glacial valley far below.",
    source: "typr-curated-v2",
  },

  // HARD — 10 dense technical/punctuation/capitals/numbers passages (110-130 words each)
  {
    difficulty: "HARD",
    text: "In 1984, Dr. Vance wrote: \"Latency above 120ms breaks perceived immediacy\"; yet coalescing 8 Hz updates over WebSockets keeps 10-player races remarkably smooth! Look at telemetry batch #402: p95 round-trip stayed near 24ms, while 99.6% of frames arrived in sequence without dropping active connections. Whenever client payload evt-009 lagged behind server timestamp T=17000, the gateway discarded duplicate retries cleanly. Engineers verified every edge case across 16 simulated rooms using strict TLS 1.3 ciphers and zero external polling loops. Even under heavy burst traffic across 64 concurrent shards, median frame jitter remained below human perception; uptime held at 99.98% all month across 12 busy edge nodes!",
    source: "typr-curated-v2",
  },
  {
    difficulty: "HARD",
    text: "Inspect config/env.ts carefully: PORT=4000, MAX_PLAYERS=10, GRACE_MS=30_000, and COUNTDOWN_SEC=3; any missing SESSION_SECRET fails startup immediately! During boot, ensureMongoIndexes() creates unique keys on rooms.code, users.usernameLower, and sessions.tokenHash before HTTP listeners open port 4000. Remember why CORS_ORIGINS handles comma-separated URLs cleanly: Vercel previews deploy alongside https://play.typr.dev without wildcard credential leaks! If Redis reports ECONNREFUSED on port 6379, exponential retry backoff logs a crisp structured JSON error at level=50. Always keep private .env secrets strictly untracked outside git commits, verify staging keys against Render vaults, run smoke tests @ 500ms intervals, and inspect startup latency logs!",
    source: "typr-curated-v2",
  },
  {
    difficulty: "HARD",
    text: "Compare Net WPM formulas: max(0, (C/5)/T) over correct words vs. Accuracy = (Correct / max(1, Attempted)) * 100%; deterministic ties resolve via serverTimestamp! Notice why mistyped words contribute 0 verified characters toward Net WPM even though total typing length advances cleanly toward 100% passage completion. In 15s, 30s, and 60s timed sprints, top 3 podium placements award rank #1, #2, and #3 strictly by verified Net WPM! Suppose Racer A logs 112.4 WPM at 98.5% accuracy across 25 words, while Racer B hits 96.0 WPM with 12 backspaced errors: clean precision separates championship podium finishes decisively across heated 10-player grand finals and nightly time trials.",
    source: "typr-curated-v2",
  },
  {
    difficulty: "HARD",
    text: "During Sector-7's 03:45 UTC drill, Telemetry Node #19 logged 99.42% packet delivery across 2,048 frames; zero out-of-order sequences slipped past! Operators checked cluster metrics inside Redis cache: 64 active sockets held p99 latency at 18.7ms with total memory overhead under 42 MB. Alert threshold P-1 triggers only if reconnect failures exceed 5% within any rolling 60-second window. Backup snapshots rotated cleanly onto primary disk array B at 04:10 UTC without pausing player matches. Audit logs confirmed zero privilege escalations across all 12 read-only spectator channels; finally, team leads signed release ticket #814 before morning traffic peaked past 350 concurrent API requests cleanly!",
    source: "typr-curated-v2",
  },
  {
    difficulty: "HARD",
    text: "Wait: did Alex's atomic query protect rooms.playerCount under 15 concurrent HTTP joins? Yes! Look closely at rooms/service.ts: atomic filter { _id, status: \"WAITING\", playerCount: { $lt: 10 } } guarantees join #11 triggers HTTP 409 ROOM_FULL reliably! Meanwhile, unlimited read-only viewers join with role=\"SPECTATOR\" and receive live snapshots synced smoothly at 8 Hz. If Host A disconnects past the 30s reconnect grace window, ownership transfers deterministically to the earliest connected player! Every state transition increments version += 1 so stale out-of-order packets never overwrite newer room members; even across 100 rapid join/leave stress cycles, MongoDB and Redis stayed 100% consistent under heavy load spikes without race leaks!",
    source: "typr-curated-v2",
  },
  {
    difficulty: "HARD",
    text: "Under RFC-6455 & TLS 1.3, binary WebSocket frames eliminate repetitive HTTP/1.1 header bloat; however, reverse proxies still require strict Origin checks (e.g., https://play.typr.dev). Notice how SameSite=None; Secure cookies let Vercel frontends authenticate cleanly against Render APIs over HTTPS! Without app.set(\"trust proxy\", 1), rate limiters read local proxy loopback IPs instead of real client headers like X-Forwarded-For. Check smoke endpoints GET /api/health & GET /api/metrics: MongoDB ping=1ms, Redis PONG=2ms, zero unhandled promise rejections logged across 24 hours! Even when traffic surged 4x during weekend qualifiers, edge TLS handshakes settled cleanly under 19ms across 8 regional clusters without dropping active WebSockets.",
    source: "typr-curated-v2",
  },
  {
    difficulty: "HARD",
    text: "Q3 Benchmark Report: 64-byte Socket.IO payloads @ 8 Hz yielded p95=18.7ms and p99=31.4ms; meanwhile, Argon2id (m=19456, t=2, p=1) guarded all 4,500 user credentials. Password resets issue single-use 32-byte random tokens stored exclusively as SHA-256 digests with a strict 15-minute TTL index! Rate limits cap POST /api/auth/login at 20 requests/60s via atomic Redis INCR + EXPIRE pipelines. Even if 10 rooms run 100-word HARD races simultaneously, CPU load averages under 28% across 2 vCPU workers. Quantitative server telemetry beats optimistic guesswork every single release cycle; check log field deltaMs <= 12ms before tagging final Docker images v2.4 across staging cluster #3!",
    source: "typr-curated-v2",
  },
  {
    difficulty: "HARD",
    text: "\"Hold Shift, mind the semicolon; don't skip apostrophes!\" Coach Reyes' rule sounded pedantic at first, until 98.5% accuracy decided Tiebreaker #4 by 0.12s. Pressing Ctrl+Backspace clears a tangled camelCase token cleanly, whereas blindly hammering keys drops Gross WPM while spiking unverified error counts! Compare expressions like array[0], {ok:true}, fn=>res, and @types/node across dark terminal editors: steady rhythm minimizes travel away from home row keys. Before finals start at 19:30 UTC, each competitor runs two 25-word warmups, verifies USB-C polling @ 1000 Hz, checks server ping <= 25ms, and locks custom keycap layouts cleanly for heated 30s head-to-head sprints.",
    source: "typr-curated-v2",
  },
  {
    difficulty: "HARD",
    text: "If clientSequence <= lastAppliedSeq, drop the stale packet immediately; idempotency keys (evt-001 to evt-999) ensure duplicate network retries never inflate Net WPM. Rate guards also cap keystroke updates at 60 events/sec and reject impossible deltaChars > 30 jumps caused by pasted clipboard text! Notice how server validation stores authoritative serverTimestamp on start & completion, preventing forged client clocks from claiming fake 450 WPM records on Global Leaderboard. Any solo attempt exceeding maxPlausibleSoloWpm=320 triggers suspicious_solo_wpm audit logging and cleans Redis session state safely. Verify audit trails daily via `GET /api/metrics`, rotate signing secrets every 90 days, and keep error rates under 0.1%!",
    source: "typr-curated-v2",
  },
  {
    difficulty: "HARD",
    text: "Route `/api/rooms/A7K2PQ/join` returned HTTP 409 (ROOM_FULL): players=10/10, spectators=14; fallback role `SPECTATOR` granted immediate read-only live telemetry! Look inside Redis keyspace: `typr:race:meta` holds countdownEndsAt, while `typr:leaderboard:EASY` caches top 50 ranked solo entries for 60s. When an admin deploys build #92f4a1, recoverInterruptedRaces() safely marks orphaned RUNNING races ABORTED and returns intact rooms back to WAITING! Clean shutdown hooks close Socket.IO, Redis, and MongoDB pools in under 150ms without dropping queued database writes. Check replica-set status primary=1 & replicas=2 on port 27017 before flipping live DNS weights above 50%; monitor latency graphs closely for 30 minutes afterward!",
    source: "typr-curated-v2",
  },
];
