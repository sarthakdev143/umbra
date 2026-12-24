# UMBRA — CRITIQUE

**Volumes 1–12 + index.** Twelve volumes of criticism, each grounded in a CI run,
a screenshot set, an artifact or a parsed file — no claim without an observation.
Volume 1 judges the 2026-12-19 gallery; Volume 2 judges the completed 2026-12-21
CI run (50683559856, **FAIL**) and its twelve pictures; Volumes 3–10 audit the code,
the sounds, the words, the rooms, the spec, the reference, the assets, the exports,
the 52 browser tests and the missing pictures; Volume 11 judges the 2026-12-23
re-run (51222979075) — **same code, different night**, because the capture seed is
Date.now(), and the ghost now appears in its own photograph; Volume 12 reads that
run's concluded verdict (**FAIL**, 4 validators) and finds the failing set has
changed without a source line moving.
It is the work queue, not a report: every finding is a defect to close or a gap
with a reason written next to it. It grows by volume; the anti-pattern is to stop.

**Evidence base (what was actually looked at, 2026-12-21 → 2026-12-23):**

- Three CI screenshot sets, all read: run 50506603562 (Volume 1), run 50683559856
- (Volume 2 — shots FAILED on an empty ghost frame), run 51222979075 (Volume 11 —
- shots PASSED with a visible ghost: same code, different seed).
- The last concluded verification run before them: run 49894438081 (VAL-005, VAL-006,
- VAL-008 red at HEAD 3829ed6) and run 50506603562 (VAL-044 red on the Myling voice
- range; VAL-005 and VAL-042 green).
- STATE.md (takeover recon 2026-12-18 and every wave note since, through wave 94).
- docs/HANDOFF.md, including its own "Known gaps" section — the rare honest page in
- this repository, and still an indictment when read slowly.
- docs/superpowers/specs/2026-12-14-phasmophobia-web-clone-design.md (the design contract).
- The source tree: 124 TypeScript files under src/, 54,300 lines, of which
- src/main.ts alone is 5,966 lines.
- The node inspectors under tools/ (31 on disk) and the Gravitas contract
- (.gravitas/contracts/core-systems.json: 50 acceptance criteria, 44 validators).
- CI run 50683559856 (the push of 27473ff) was in flight when Volume 1 was written;
- it completed as a FAILURE and is judged in full in Volume 2.

**What was NOT done:** no browser was run on the development machine (compute
policy: the laptop has no GPU and software rendering is ~1 fps there). Every
picture judged below comes from a GitHub-hosted runner. That is the only honest
way this game can be looked at from this desk, and it is also an admission: the
team cannot look at its own game on the machine it develops on.

## The goal, restated so nobody drifts

Umbra is to become the #1 browser horror game: AAA quality, a masterpiece that
earns roughly $1,000/month, built for $0, running on Intel HD 4000-class laptops.
The reference bar is Phasmophobia — hand-authored maps, per-ghost models and
voices, recorded evidence behaviour, a truck, a journal, voice chat that works,
and a hunt that scares people in screenshots alone. Against that bar, judged
without charity, the game in the evidence above is not a rough draft of that
product. It is a systems skeleton wearing a horror game's clothes: the loop is
wired, the numbers are pinned, and almost nothing a player actually sees, hears
or feels is made.

This critique is written as the aggressive aunt at the wedding dinner: nothing
gets a compliment it did not earn in a screenshot or a test run, every claim in
HANDOFF.md is re-read as an accusation, and "the bars are at unlimited height"
means the comparison is never to other browser toy games. The comparison is to
the shipped commercial game this project names as its reference, every single
time. If a line below says a thing works, it says the evidence that showed it.
If it cannot say that, it says so in those words.

## Verdict in one page

- It is not playable in the sense the word matters. A player can boot it, enter a
- beige generated box, hold a torch that draws a hard-edged circle on the wall,
- and watch a grey hooded blob with two white triangle eyes glide at them.
- That is the product to date. Everything else is plumbing behind it.
- The atmosphere — the entire reason a horror game exists — is absent. The CI
- "in-world" screenshot (04) is a beige room, a muddy ceiling, one bookshelf of
- coloured boxes and two doorways. There is no dread in it. There is barely a room.
- The ghost — the only monster in a monster game — is one mesh shared by all 30
- roster entries: a 1,213-vertex hooded smear with a square face-hole and two
- white "^ ^" eyes (screenshot 09). Thirty ghosts, one body, one pair of eyes.
- The evidence loop, the game's intellectual core, leaks television static into
- the journal: identical bot messages ("I have a reading on it.") repeated by
- three bots in shot 07, a board that marks the same evidence three times under
- three names on the results screen (12), and evidence types that are sounds
- nobody recorded (the shipped manifest publishes no audio at all).
- The co-op — the product's reason to exist — has repeatedly failed its own CI:
- remote crucifix never reaching the host (VAL-006), objective placement
- disagreeing between clients (VAL-005), Trystero P2P messages silently dead
- on the default transport while the relay path worked (STATE.md, wave notes).
- Performance truth is one stale measurement: 40 fps at 0.45 render scale on an
- earlier build. Every other number in this repository is software rendering on
- a hosted runner, which HANDOFF.md itself says "is not the game".
- The process is heroic and the output is still a cupboard of boxes. 92 commits
- pushed in one round, five-plus 40–60 minute CI runs, 44 validators, 31
- inspectors — and the screenshot that reaches the player is a beige wall.
- The verification machine is larger than the game it verifies.

None of that is malice; it is arithmetic. The project writes very good
tests about a game that does not yet look, sound or feel like a game. This
document exists to keep saying so, in detail, per system, per screen, per ghost,
per file, until the pictures change.

## The bar, dimension by dimension (unlimited height, no charity)

"AAA" is not an adjective to sprinkle on a README. It is a list of crafts,
each of which the reference game demonstrably has and Umbra demonstrably does
not yet. The dimensions below are the yardsticks used in every later section.
A finding in this document is always of the form: the reference does X, Umbra
does Y (evidence), the gap is Z.

### Visual identity of the monster

Every ghost in the reference has its own model, proportions, gait and tell silhouette; you learn to fear shapes. Umbra ships one hooded mesh (1,213 vertices, render order 0/1/2 body/hollow/eyes per inspect-perf) tinted and scaled, with two white triangle eyes. Thirty roster entries, one body. A player who has seen the ghost once has seen every ghost.

### Maps as authored places

The reference maps are hand-built levels with named fingerprints: the farmhouse attic, the school hallway, the prison yard. Umbra's eight "locations" come from one BSP generator (src/game/level/generator.ts) fed by 53 room-archetype strings and a palette of four hex colours per map. The floor-plan screenshot (11) shows the truth: floating rectangles on a grid, several visibly disconnected from the corridor graph they claim to join.

### Light as the product

In the reference, darkness is graded: moonlight through windows, flickering fluorescents, the torch's falloff and colour. Umbra's torch is a spotlight whose penumbra the perf inspector measures to 0.1 opacity and whose on-screen result (shot 04) is a hard pale circle painted on a beige wall, edge visible at arm's length. No volumetrics, no dust, no bounce — one circle.

### Sound as evidence

The reference evidence is heard: spirit box voices, EMF beeps at distance, ghost whispers with direction. Umbra's shipped manifest publishes no recorded audio (recordedFilesPlayedByTheGame: false); the 81-sound catalogue exists on paper, 2 files in the repo, the rest synthesised Web Audio (HANDOFF.md, Known gaps). The ghost "announced its hunt in silence" until synthesis filled the hole.

### Evidence you can see

Real evidence in the reference is a thing in the world: writing on a page, a handprint on a door, breath fog. In Umbra, evidence is rows in a spreadsheet (shot 10) and checkboxes on the HUD (shot 04, top-right, 8-point grey text a player must squint at mid-hunt). The one world-space evidence object photographed, the bone in shot 06, is a white squiggle inside an orange crate.

### Two humans, one room

Co-op in the reference is the game: proximity voice, shared dread, a teammate dying audibly. Umbra's own STATE.md records the default transport delivering no P2P messages at all (trystero-transport.ts never subscribed onMessage), a remote crucifix the host never registered, and bots substituting for the missing second client in most proof.

### Performance on the player's machine

The reference runs on weak laptops because it was measured on them. Umbra's house baseline is Intel HD 4000; its only real-GPU datum is 40 fps at 0.45× render scale on an older build (HANDOFF.md). The menu screenshot (01) opens with the game apologising for its resolution. That toast is the honestest UI in the product.

### Writing and voice

The reference journal is written by humans who play-tested reading it. Umbra has generated lore text layered over wiki numbers, and bot chatter reduced to one sentence repeated three times in eight seconds of screenshot (shot 07). The words are numerous (456+ text keys) and the voice is still a template.

## The twelve pictures (CI shots job, run 50506603562)

These are software-rendered frames from a hosted runner, which is not the
player's machine — and the game still looks like this through them. A studio
would not ship a screenshot set like this as a store page; it would not ship
it as a stress test either. Each picture is judged as a player meeting it cold.

### Shot 01 — the menu

The first thing the game shows its player is an apology: "Resolution lowered to keep the game smooth" in a bordered toast floating over the title. Before the title, before the buttons, the game announces that it cannot render itself at full size. No shipped horror game opens by confessing.

The wordmark UMBRA is set in a plain sans, letterspaced, white on black, over a barely-visible generated room. There is no key art, no house, no figure, no dread image. Phasmophobia opens on its asylum; this opens on a type specimen.

Three equal buttons — CREATE ROOM, JOIN ROOM, PLAY ALONE — plus four more in a second row. Six rectangles, hairlines, tabular type. It reads like a well-kept password manager. Nothing about it says "ghost", "house" or "night".

The footer line — "Up to four investigators · host-authoritative netcode · no server required" — is engineering copy on a consumer screen. Players do not care about authority models. They care about whether grandma in Ohio can join. The sentence answers a question nobody asked, in words nobody uses.

The background room is so dark it might as well be black; the one light bloom behind the wordmark is the only crafted-looking pixel on the screen, and it is behind the title, wasted on a toast.

Settings and Credits sit at the same weight as How To Play and Career Record. A returning player and a first-time player are offered the same six doors with no hierarchy of intent: PLAY ALONE, the only button a cold visitor can use meaningfully, is third and dimmest.

There is no version, no build, no "35 commits ahead of main" humility anywhere on this screen — except the resolution toast, which is the accidental one.

Verdict: a competent admin panel for a game that has not been art-directed. The menu proves the UI system works. It also proves nothing else was asked of it.

### Shot 02 — the lobby

WAITING FOR INVESTIGATORS, an invite code JUA55P, and two dropdowns. Location: "6 Tanglewood Drive". Difficulty: Medium. Objective: "Identify the ghost".

The reference lobby shows you the contract: the map's photograph, its size, its weather, the ghost photo board. This lobby shows you a <select> element. The most consequential choice in the game — where you are going to be frightened — is a native browser dropdown, truncated in earlier builds (STATE.md records the objective label truncating; the fix wave claims the CSS, unproven on real hardware).

One investigator is listed: "Investigator — HOST". The social promise of a co-op game, in its only screenshot, is a single row. There is no avatar, no ready state worth the name, no loadout summary, no voice indicator. The room reads as a form with one field filled in.

The paragraph under the title explains the tier rules in prose ("one reading in twenty lies"). Design notes belong in a design doc; the lobby copy is a patch note wearing a heading. A player learning the game must read rules-lawyer text to find the Start button.

COPY CODE and COPY LINK duplicate each other; BEGIN THE INVESTIGATION and EQUIPMENT SHOP are wide flat buttons; LEAVE ROOM is stranded bottom-left while the hints ("Tab opens the board · M opens the plan") float bottom-right in a different type colour, as if two designers drew the panel and never met.

The panel itself — a charcoal rounded rectangle on black — is the best-looking surface so far, which is damning with faint praise: the game looks most alive when it is showing no game at all.

Verdict: a room ledger with a start button. It works the way a dentist's intake form works.

### Shot 03 — the truck shop

TRUCK SHOP, FUNDS AVAILABLE $250, and a grid of cards: FLASHLIGHT $30, EMF READER $45, SPIRIT BOX $50, THERMOMETER $30, SALT $15, UV LIGHT $35, VIDEO CAMERA $50, D.O.T.S. PROJECTOR $65, CANDLE $15 — and then the grid runs off the bottom of the panel. The screenshot itself is cut mid-card. The shop you are shown is literally incomplete.

There is not one picture of a tool. Not an icon, not a silhouette, not a price-tag photograph. The reference shop shows the object you are buying; this shop shows a paragraph about it in 11px grey. Horror equipment sold as text rows.

Every card carries BUY and UPGRADE $n and "Upgrade level 0 / 5" in green. Five upgrade ranks per tool, two catalogues (shop-side and tool-side) that HANDOFF.md admits had to be cross-checked programmatically because they drifted. The economy is a spreadsheet with two tabs.

The descriptive copy is good wiki paraphrase ("Reads EMF levels 1-5 in the current room") — which is the problem: it reads like documentation for a game, not like a store in a truck at night. No length of correct prose substitutes for a five-second look at the object.

Prices read as solved, not designed: $30/$45/$50/$30/$15/$35 — a ladder with no texture, no risk, no "this one costs because it saves your life". The crucifix, the single most important defensive tool in the genre, is not even visible in this frame; STATE.md records it was historically granted silently by the truck because the shop and loadout disagreed about owning it.

Verdict: a warehouse manifest. The truck is the game's home base and its most-seen screen after the HUD; here it is a table.

### Shot 04 — the HUD, first room

The money shot of the game: an empty beige room, two doorways, a bookshelf of magenta/cyan/green boxes, and a pale circle on the far wall where the torch lands.

Start with the circle. The torch — the player's primary sense organ in a horror game — renders as a flat disc with a visible edge, no falloff gradient worth the name, no colour temperature, no dust in the beam, no spill on the floor. It looks like a stencil was sprayed on the wall. In the reference, the torch beam is the cinematography. Here it is a decal.

The walls are untextured beige with a noise bump, the ceiling a muddy brown slab, the floor a dark void with no boards, no rug edge, no skirting shadow — well, there is a skirting board, the single most domestic line in the room, floating over darkness. The bookshelf books are coloured boxes with no spines, no variation, no shadows between them. STATE.md's own words: "bare beige rooms, single plant prop, muddy ceiling". The plant did not even survive to this frame.

Now the HUD, which is the actual protagonist of this screenshot. Top-left: SANITY / STAMINA / TORCH bars in red, blue and amber, labelled STEADY / FRESH / CHARGED. Top-centre: BRING THE BONE TO THE VAN in amber caps. Top-right: an EVIDENCE checklist of 14 items in two grey columns, counter 0 / 14, and under it "NEXT — FLAME · VOODOO DOLL · FOOTPRINTS", as if the game were giving homework hints. Bottom-centre: a ten-slot toolbelt as two-letter tiles — FL, EM, SB, TC, SA, UV, VC, DT, GB, CR — several of them physically overlapped by the interaction prompt "F put the torch away", which sits directly on top of the belt it interrupts. Bottom-right: "FLASHLIGHT In hand, Torch — 99 s left".

Every one of those elements is legible and none of them is scary. The reference HUD is minimal to the point of invisibility; this HUD is a cockpit. The evidence checklist in particular turns a ghost hunt into an inventory audit: fourteen empty checkboxes permanently on screen, reminding the player that the haunting is a form to complete.

The two-letter toolbelt deserves its own sentence of shame: FL EM SB TC SA UV VC DT GB CR. A horror game whose equipment is communicated in airport-code abbreviations, overlapped by its own prompt text, is a game whose UI was designed for the test that reads the DOM, not for the eyes that must read it at 1 a.m. with a ghost in the hall.

The prompt — "F put the torch away" — is centred over the belt, the crosshair, and the lower third of the screen simultaneously. It is the most prominent text in the frame. The game's idea of an interaction whisper is a billboard.

Verdict: this is the screenshot a player sends friends to explain why they stopped playing. The room is a suggestion; the spreadsheet is the reality.

### Shot 05 — the pause screen

PAUSED / "THE HOUSE IS HOLDING ITS BREATH" over a belt list ("1 FL Flashlight … 0 CR Crucifix") and a paragraph about the nerve, then RESUME / SETTINGS / LEAVE THE CONTRACT.

The one moment of intended poetry — the house holding its breath — is spent above a keybinding table. The belt is repeated here in full names, proving the HUD abbreviations were a choice, not a constraint: the game knows the words "Ghost Writing Book" and still shows GB.

STATE.md records that this menu's leave button was intermittently unclickable because .panel-foot intercepted the click (VAL-005, flaky at HEAD). A pause menu whose exit is occluded by its own footer is the whole project in miniature: the furniture is in front of the door.

The nerve paragraph ("Light is safe. Stand under a lamp…") is again patch-note prose doing the work of a tutorial the game does not have. How To Play exists on the menu; the pause screen re-teaches instead, because nobody trusts the first screen to have worked.

Verdict: a settings page with a poetic subtitle taped to it.

### Shot 06 — the objective item

The camera looks down at an orange crate on a brown floor. Inside the crate, small and white, is a squiggle: the bone. A thrown ball sits top-right like a stray planet.

The objective of this contract — "BRING THE BONE TO THE VAN" — is represented by a white curlicue inside a shipping crate rendered at the fidelity of a Minecraft mod. There is no femur, no knuckle, no weight. A player filming this for a store page would be laughed off the store.

The crate is the room's furniture now: the generator's props are boxes with lids, and the evidence object is stored in one like packing foam. The horror of carrying a dead thing out of a house becomes the chore of carrying a crate.

The prompt again — "F put the torch away" — sits on the toolbelt, unrelated to the object in the player's face. The game shouts about the torch while the player looks at the objective.

STATE.md adds the deeper shame: this placement was, at HEAD, nondeterministic between clients (y 1.21 vs 1.09; retry 18 vs 20) until a host-published placement landed. The bone was not even consistently the same bone.

Verdict: the quest object is a squiggle in a crate. Everything a player must feel about it — age, death, weight — is absent.

### Shot 07 — across the building

A corridor corner, two windows showing flat green-black panes, and three identical chat lines at bottom-left: "Morgan I have a reading on it." / "Casey I have a reading on it." / "Riley I have a reading on it."

Those three lines are the co-op, the AI investigators, and the evidence system's voice, all in one frame, all saying the same sentence. The bots do not banter, warn, scream, or name what they found. They file identical reports. A horror game whose teammates read like three copies of the same timesheet has not solved "AI investigators"; it has staffed the house with interns.

The windows are the only gesture at outside: dark green rectangles with a diagonal smear, no moon, no garden, no neighbour light, no rain. The reference windows are compositions; these are holes with paint in them.

The wall texture noise is doing all the work of "old house" and failing; the corridor is a beige tube with a skirting line. The torch circle is again a pale disc on the far wall, this time on a window, lighting nothing behind the glass.

Top-right, the evidence list has ticked two boxes (Freezing, Prints) in amber — the game's reward for three bots reading identical messages is two more checkboxes. The loop's emotional register is: file forms, watch boxes fill.

"NEXT — FLAME · VOODOO DOLL · FOOTPRINTS" still advertises evidence types (Flame, Doll) that require props and behaviours the next section will show are toys — a candle, a doll that gets grabbed. The HUD promises a haunted house; the house contains a crate and a bookshelf.

Verdict: the house is beige, the team is three photocopies, and the windows look into green nothing.

### Shot 08 — torch off

The same corner with the torch off. The room remains perfectly readable: ambient light washes every surface, the windows glow faintly green, the floor has full detail. Turning off the torch changes the mood by roughly ten percent.

This is the shot that refutes the game's own pitch. "The nerve is the clock", "the dark takes more", "light is safe" — the entire sanity design presumes darkness is dangerous and visible. Shot 08 shows a flashlight-off interior you could read a newspaper in. The horror lighting rig never actually turns the lights off; it dims a beige room to a browner beige room.

The prompt now reads "F turn on the torch" — the game begging, mid-frame, for the mechanic that does not matter. A design that cannot make darkness dark has no business lecturing the player about nerve.

Compare the reference: torch off in a Phasmophobia house is a black screen with sound. Players navigate by memory and fear. Here, torch off is a slight mood grade. The single most important visual state in the genre is decorative.

STATE.md's hunt/sanity sections confirm the systems underneath are exact (thresholds pinned, drain modelled) — numbers about a darkness that is not on screen. Precision in the dark, about the dark, without the dark.

Verdict: the lights-off screenshot is lit. That sentence is the critique.

### Shot 09 — the ghost

Centre frame: the ghost. A grey-blue hooded smear, taller than the door behind it, with a square black face-hole containing two small white triangles like a doodle of closed happy eyes. A white blob — the pendant light? the torch flare? — burns top-left. Two empty picture frames hang on the wall like placeholders for content that was descoped.

This is the monster. Thirty ghosts in the roster (Aswang to Yurei, evidence sets copied from the wiki, speeds to two decimal places) and this is the one body they all wear. The perf inspector measures it proudly: 1,213 vertices, one surface, hem at −0.030 m, eyes at y 1.538..1.582. The precision is real and the result is a sock puppet with a fresnel rim.

The eyes are "^ ^" — two white chevrons. Not glowing pupils, not hollow pits: emoticon eyes on a slug. A player's first reaction in screenshot 09 is not fear; it is the urge to draw a smile under them. Comedy is the enemy, and the ghost is funny.

The body resolves to full opacity when hunting and close (inspect-perf), which means the monster becomes MORE solid the closer it gets to killing you — the opposite of the reference, where manifestation is translucent and wrong at every distance. Here, dread is graded by a fresnel shader and a depthWrite toggle.

It has no hands, no feet, no face, no garment logic, no per-ghost silhouette, no gait — it glides, hem below the floor by design ("so it reads as victim-less" is nowhere; the hem sinks because the mesh does). The two picture frames on the wall behind it are empty white rectangles: even the room's decoration is a placeholder wearing a frame.

HANDOFF.md's defence — "a hooded dark shape with two cold eyes… turns to face whoever is looking at it" — is re-read here as the confession it is: the ghost turns to face you, eyes like "^ ^", and the documentation calls that cold.

The top-left white flare is either the ceiling light blown out by the grade pass or the torch beam cone clipping the lens; either way it is the brightest thing in the monster's portrait, brighter than the monster.

Verdict: the entity at the centre of a ghost-hunting game is a grey slug with emoticon eyes. Every other defect in this document is downstream of this photograph.

### Shot 10 — the evidence board

WHAT THE TEAM HAS FOUND. Fourteen tiles in a spreadsheet: EMF LEVEL 5 (not found), SPIRIT BOX (not found), ULTRAVIOLET (found by investigator), D.O.T.S. PROJECTOR (not found)… GHOST WRITING (found), FREEZING TEMPERATURES (unreliable, found by Casey, Riley and Morgan), FINGERPRINTS (unreliable, found by Morgan and Riley), GHOST ORB, FLAME, SALT DISTURBED, VOODOO DOLL, FOOTPRINTS, LIGHT FLICKER, SMUDGE BURN.

The board's job is deduction theatre; here it is a status table with hairline borders. Found readings get an amber outline; the rest get grey caps. There is no narrowing visualisation, no ghost list shrinking, no "these six remain" drama — the "NEXT" line exists only on the HUD. The journal of the reference game is a physical object you scribble in; this is a database view.

"UNRELIABLE, FOUND BY CASEY, RILEY AND MORGAN" — three bots found the same unreliable reading and the board lists all three names like a class attendance sheet. The deduction system's texture is administrative: who filed it, how many filed it.

Freezing Temperatures is simultaneously "look for" (header line: "Look for: D.O.T.S. Projector · EMF Level 5 · Freezing Temperatures") and already found-unreliable — the board contradicts its own advice in the same panel. STATE.md records the deeper version of this disease: a reading that lies (tier-driven) could rule out the true ghost until the board was taught to know lies from truths. The board's logic needed a patch to stop being wrong; its presentation still is.

The bar under the header — a thin progress line, amber, ~80% — is the roster narrowing rendered as a battery indicator. Deduction as battery life.

Verdict: the heart of the game, presented as a Jira ticket.

### Shot 11 — the floor plan

WHERE YOU ARE. Ground floor — 6 rooms. A blueprint grid with labelled rectangles: BASEMENT top-left (with a ladder glyph), LIVING ROOM top-right, KITCHEN bottom-left, an unlabelled room, HALLWAY, GARAGE. Coloured dots: you, team, ghost (red, in the unlabelled room), truck, objective (the BONE arrow in the hallway).

As a map, this is rectangles with name tags floating on graph paper. The basement — a different floor — is drawn on the same plane as the living room, connected by a corridor segment that goes nowhere; the ladder is a purple glyph with rungs, the only crafted drawing on the page. A player learns the building from this plan the way they learn a city from a subway diagram of a city that does not exist.

The ghost dot sits in an unnamed room. The plan's legend offers GHOST as a marker (red) — the game tells the player where the ghost is, on a map, on demand, with M. STATE.md records the ghost marker is host-global-truth, not per-client seen-through-camera: the plan leaks omniscient information the reference gates behind the truck monitors. The map is a cheat code with a border.

Markers are not floor-filtered and no stairs are drawn (STATE.md, floor-plan lane). The plan does not know what floor you are on, except for the caption. It is a poster of rooms, not a plan of a building.

The truck is a gold rectangle labelled TRUCK above the living room — the van, the home base, the whole framing device of the genre, drawn as a gold sticky note.

Verdict: a seating chart for a building that has not been built. The rectangles do not even connect honestly.

### Shot 12 — the results screen

THE NIGHT IS OVER / CONTRACT COMPLETE. "You got the objective out of the building." GHOST Mare, OBJECTIVE "Bring the bone to the van", DIFFICULTY Medium, TIME 0m 19s, SURVIVORS 3 of 4, WALLET $704.

Nineteen seconds. The contract — a 19-second night with a 3-of-4 survivor count and a full evidence haul — is the proof artifact the CI captured. In the reference, a night is fifteen to thirty minutes of deteriorating nerves. Here the flagship screenshot of completion took less time than making a cup of tea, because three bots did the work while the player filmed. The results screen is evidence of automation, not of play.

WHAT IT WAS: "It likes the dark. It hunts at sixty percent sanity in an unlit room and forty percent in a lit one — or sooner, when its patience runs out. It puts the lights out more often than the others do, and it never puts one back on." This is wiki flavour pasted under a payout table. The Mare's description is doing the haunting the model could not.

WHAT THE CONTRACT PAID: Base award $240, Difficulty award $0, Objective award $108, Ghost rating (4/5) $70, Survival bonus $36, A survivor's total $454, YOU WERE PAID $454. Five line items to explain $454 — the economy's love of itemisation on a screen whose ghost is an emoticon slug. (Difficulty award $0 on Medium: the tier pays nothing and the table proves it.)

EVIDENCE column: "Fingerprints — Morgan", "Freezing Temperatures — Casey", "Fingerprints — Riley", "Freezing Temperatures — Riley", "Ultraviolet — Investigator", "Ghost Writing — Casey", "Freezing Temperatures — Morgan", "Ghost Writing — Investigator". The same evidence is listed once per finder, so the results read like a roll call of clerks. Worse, STATE.md's career lane records the dedupe era: readings were triple-counted in the payout era's ancestors. The screen still shows the filing, not the finding.

RETURN TO THE TRUCK / LEAVE, with "Esc returns to the truck" bottom-right. The loop closes in a button the screenshot's player reached in 19 seconds having been carried by bots. This is what "playable" currently proves.

Verdict: a receipt for a night that did not happen, itemising $454 across five lines for a haunting that lasted nineteen seconds.

## The core loop, stage by stage, as a player lives it

### Boot and first frame

The game boots into a resolution toast (shot 01) because the adaptive governor has already given up pixels before the menu finishes loading. A first impression that begins with a downgrade notice is a first impression spent apologising. The reference boots into its truck-and-asylum key art at full res; Umbra boots into an apology over a black room.

Behind the toast: module graph load, physics WASM (Rapier compat), Trystero lazy chunk — STATE.md's perf lane records composer and physics loads being overlapped and raced because the naive order cost seconds. The boot is an engineering diagram the player experiences as waiting.

### Menu

Six hairline buttons on a void (shot 01). No continuation ("your last night"), no daily contract, no player identity, no friends list, no showcase of the house you are about to enter. The menu answers "what can the code do" (create/join/alone/settings) instead of "why tonight, why here, why us".

PLAY ALONE — the only door for a cold visitor — is the dimmest button. The menu's hierarchy serves the room system, not the player.

### Lobby

A form: invite code, three dropdowns, one investigator row (shot 02). The reference lobby is a staging area you inhabit; this lobby is a table you fill. Ready-up, loadout preview, voice test — the social furniture of co-op — are absent or vestigial; STATE.md's two-client checklist (lobby/ready/join, payout split, host handover) is still listed as future CI playtests.

Difficulty copy is rules-lawyer prose ("one reading in twenty lies") because the tier table (src/game/rules/difficulty.ts) is exposed to the player as text instead of being felt as weather.

### Truck and shop

The shop is a text grid that scrolls off its own panel (shot 03). No tool has an image. Five upgrade ranks per tool across two catalogues that drifted until a checker was written (HANDOFF.md). The crucifix — the genre's rosary — was historically not in the wallet at all until the truck granted it (HANDOFF.md), i.e. the shop could not be trusted to equip the player for survival.

Prices are a solved ladder ($15–$65) with no risk texture. The money the career record counts to five figures (inspect-career drives a $100,000 wallet in fixtures) has no sink a player can feel.

### Entering the site

Spawn is an algorithm's mercy: "the room nearest the van, on the ground floor, on solid ground, looking down the longest sightline" (HANDOFF.md). The reference spawns you at the door of a known house; Umbra spawns you at the solution of an optimisation problem, in a beige room whose only prop may be a bookshelf of coloured boxes (shot 04). Nine furniture placements per map in the tanglewood seed were dropped for doorway/overlap before the room was even dressed (inspect-perf logs).

The van — the genre's sanctuary and framing device — has no interior the player inhabits in evidence. You are teleported from a form into a corridor.

### The investigation walk

Walk, sprint, crouch — pinned, tested, and pointed at empty beige boxes (shots 04/07/08). The controller inspector (inspect-player) covers landing, crouch capsule and where corpses come to rest; STATE.md admits vertical motion bypassed the collision sweep and dead bodies sank into a fall-rescue teleport loop "forever on permadeath" until fixed. The body of the player ghost is a career-summary line, not a visible teammate in evidence: no shot shows another investigator who is not a name in chat.

Doors are visual-only by director ruling (STATE.md wave 62–74): "colliders rejected (no player reopen verb → ghost-slam soft-lock)". The player toggles doors with E (535cdcc) but walks through the ghost's slammed ones as theatre. A horror house whose doors do not block is a dollhouse with delusions of architecture.

### Gathering evidence

The tools exist, the signals are modelled, and the feedback is HUD text and chat filings (shots 04/07/10). Evidence arrives as checkboxes and identical bot sentences. The thermometer, EMF, spirit box — the sensory core of the genre — are readouts, not experiences: no held-device viewmodel appears in any screenshot.

STATE.md's own defect list is the review: loops.ts regex stripped the letter s and killed the spiritbox and dots loops in the shipped build; the D.O.T.S. projector formerly fabricated evidence (reported EMF Level 5 for ghosts that cannot leave one) until rewired to show a silhouette; salt evidence was a constant; evidence was measured from the nearest player, not the tool holder. The evidence loop — the one system that must be sacred — has been caught lying, dead, and misattributed, in the repo's own notes.

### Deduction

The board is a spreadsheet (shot 10); the verdict is a guess form. STATE.md records the board ruling the true ghost out on a lying tier reading until taught the difference, and a spiritbox signal leak (Yurei) masked only when ghostId was known — clients took the fallback and leaked. Deduction in Umbra is a logic puzzle over a table whose cells were, for whole waves, wrong.

The Mimic problem (ghosts.ts rules 1–2) is admitted in the data file itself: the Mimic's fake orb makes its set a superset of Hantu and Onryo, separable only by tells — tells that are props (salt, candle, fingerprints) in beige rooms.

### The hunt

The hunt has thresholds, grace periods and pinned timings (inspect-hunt, inspect-sanity) and its on-screen form is the slug at full opacity (shot 09) plus a heartbeat the manifest does not publish recorded audio for. STATE.md: bot smudge stuns froze a forced hunt for ~162 s in a test — the hunt can be paused by a bot's reflex. The Revenant's far-speed was unreachable because targetId was always set; the Yokai's hunt self-aborted beyond 8 m; the Goryo freeze-on-observed was an invented rule contradicting its own description. The monster's brain has been caught breaking its own promises in five separate lanes.

The crucifix — the hunt's counterplay — is the loop's longest-running shame: remote crucifix never registered on the host (VAL-006, AC-008, open across multiple CI runs), burn-down detected via a null holder position, the remote spot frozen at raise-time while the local follows the player, so "the host ghost can kill a protected walker" (STATE.md). Counterplay that works only for the host is not counterplay; it is a server setting.

### Death

Death exists as state: permadeath tiers, spectator by implication, career lines. No screenshot shows a corpse, a spectator cam, or a teammate's death from inside. inspect-player measures "where the dead come to rest" — the repo's own phrasing concedes the corpse is a physics outcome, previously a sinking teleport loop.

On the Challenge tier "the investigators who die stay dead" (HANDOFF.md) — the one death sentence the design writes in words, attached to a body the game cannot yet draw convincingly.

### Naming and voting

The contract ends when the host publishes the outcome (HANDOFF.md). The social beat the genre lives on — the van argument, the vote, the reveal — is a state publication. The results screen (shot 12) reveals the ghost as a data row (GHOST: Mare) beside a paragraph of wiki flavour.

Career record dedupe, payout-once guards and paidUnknown states are all pinned (inspect-career passes) — the money remembers you were there even if the night, at 19 seconds, barely did.

### Payout and results

Five itemised lines for $454 (shot 12), difficulty award $0 on the tier shown, evidence listed once per finder like a timesheet. The economy honours its own audit trail and the player honours it with their eyes closed.

The career's lifetime totals were, until this session's fix, not counting at all: an un-restored mutation check in record() left summary() reading counters nothing incremented — seven inspector checks red, caught by reading the diff, not by the army that wrote it. The record of your nights did not record.

### Return to the truck / debrief

RETURN TO THE TRUCK loops to the same form. There is no debrief scene, no van interior, no replay, no photograph wall — the genre's scrapbook is a $704 wallet line (shot 12). The night is framed, per HANDOFF.md, by synthesised bells and van doors; the frame is audio's best work, and the shipped manifest publishes none of it recorded.

## The thirteen tools, against their reference selves

The shop (shot 03) lists the tools as paragraphs. Each entry below states
what the tool is in the reference game, what Umbra's own files admit about its
state, and the gap. Prices are the shop's. "Evidence" uses the journal's names
(shot 10).

### Flashlight (torch) — shop $30

**In the reference:** The torch in the reference has a beam with falloff, a battery you manage, and a flicker when the ghost is near.

**In Umbra:** Umbra's torch is a spotlight disc (shot 04) whose beam cone the perf inspector measures to the vertex — and whose off-state is still lit (shot 08). Battery drains and can be dropped as a light source, per the shop copy; the drop is the most Phasmophobia sentence in the catalogue. The bench work is exact (beam alpha at camera is zero, cone 34°) and the photograph is a stencil.

**The gap:** a tool whose evidence, defence or sensation lives in HUD text, shop prose or inspector fixtures instead of in the player's hands and eyes. The reference sells you the object; Umbra sells you its description, and the description is the best-rendered part.

### EMF reader — shop $45

**In the reference:** EMF beeps scale with distance and level; Level 5 is a board entry.

**In Umbra:** The shop copy is wiki-accurate and the tool is inspector-pinned, but its evidence historically leaked (the D.O.T.S. fabricated EMF 5; the spiritbox variant leaked Yurei). In shots, EMF 5 stays NOT FOUND through nights the board calls complete — the reader's moment never arrives on camera.

**The gap:** a tool whose evidence, defence or sensation lives in HUD text, shop prose or inspector fixtures instead of in the player's hands and eyes. The reference sells you the object; Umbra sells you its description, and the description is the best-rendered part.

### Spirit box — shop $50

**In the reference:** Questions answered by a voice, in a dark room, close. The genre's signature séance.

**In Umbra:** STATE.md: the audio-director loops regex (/[s_-]+/) stripped the letter s and killed both spiritbox loops in the shipped build — the séance was mute by typo. The Yurei leak meant clients could hear a signal that should rule the ghost out, masked only host-side. Voice quality is synthesis-first; no recorded voice ships.

**The gap:** a tool whose evidence, defence or sensation lives in HUD text, shop prose or inspector fixtures instead of in the player's hands and eyes. The reference sells you the object; Umbra sells you its description, and the description is the best-rendered part.

### Thermometer — shop $30

**In the reference:** Breath fog and sub-zero readings in the ghost room.

**In Umbra:** Freezing Temperatures is the board's most-filed unreliable reading (shot 10: found by three bots, flagged unreliable, still headlined as "look for"). A tool whose flagship reading the board itself distrusts is a tool arguing with its own journal.

**The gap:** a tool whose evidence, defence or sensation lives in HUD text, shop prose or inspector fixtures instead of in the player's hands and eyes. The reference sells you the object; Umbra sells you its description, and the description is the best-rendered part.

### Salt — shop $15

**In the reference:** A line the ghost will not cross; disturbed salt is evidence.

**In Umbra:** STATE.md: salt evidence was a constant; the enraged Gallu walks over piles undisturbed (its own rule), the deployed pile costs a wallet spend per pour, and no screenshot shows salt doing anything. Two uses per container (shop copy).

**The gap:** a tool whose evidence, defence or sensation lives in HUD text, shop prose or inspector fixtures instead of in the player's hands and eyes. The reference sells you the object; Umbra sells you its description, and the description is the best-rendered part.

### UV light — shop $35

**In the reference:** Fingerprints, handprints, footprints glow on surfaces touched.

**In Umbra:** Shot 10: Ultraviolet FOUND BY INVESTIGATOR — the one finding credited to the human. The footprints evidence (shot 07 HUD) ticks amber from bot filings. No shot shows a glowing handprint; the evidence exists as a row.

**The gap:** a tool whose evidence, defence or sensation lives in HUD text, shop prose or inspector fixtures instead of in the player's hands and eyes. The reference sells you the object; Umbra sells you its description, and the description is the best-rendered part.

### Video camera — shop $50

**In the reference:** Orbs on camera, the truck monitors, the photo economy.

**In Umbra:** Orbs are a board row (NOT FOUND, shot 10) fed by a projector that used to invent readings (HANDOFF.md). The camera's screen — half the genre's tension — appears in no screenshot; the truck has no monitor wall in evidence.

**The gap:** a tool whose evidence, defence or sensation lives in HUD text, shop prose or inspector fixtures instead of in the player's hands and eyes. The reference sells you the object; Umbra sells you its description, and the description is the best-rendered part.

### D.O.T.S. projector — shop $65

**In the reference:** A silhouette assembles in the beam; the ghost's figure is the evidence.

**In Umbra:** HANDOFF.md's confession is the worst paragraph in the repo: the projector "reported whatever the ghost happened to be showing, so it put EMF Level 5 on the board for the ghosts that cannot leave one". Evidence fabrication in the evidence tool. Now rewired to a silhouette — the same silhouette as every ghost (shot 09).

**The gap:** a tool whose evidence, defence or sensation lives in HUD text, shop prose or inspector fixtures instead of in the player's hands and eyes. The reference sells you the object; Umbra sells you its description, and the description is the best-rendered part.

### Candle / firelight — shop $15

**In the reference:** Light the ghost hates; extinguished flames identify the Onryo.

**In Umbra:** The candle pool is eight pooled point lights; past the pool, candles burn flame-only (inspect-perf logs the exhaustion). The Onryo's tell relationship is real in data (ghosts.ts rule 2) — the prop exists, the flame photography does not.

**The gap:** a tool whose evidence, defence or sensation lives in HUD text, shop prose or inspector fixtures instead of in the player's hands and eyes. The reference sells you the object; Umbra sells you its description, and the description is the best-rendered part.

### Smudge sticks — shop shop

**In the reference:** Smoke that blinds and expels; the hunt's panic button.

**In Umbra:** Bot smudge froze a 162-second hunt in CI (STATE.md); bots re-burned an already-smoked ghost until an anchor guard landed; the client-side smudge reaches the host over a transport that for a wave did not deliver messages at all. The panic button's wiring is its own incident history.

**The gap:** a tool whose evidence, defence or sensation lives in HUD text, shop prose or inspector fixtures instead of in the player's hands and eyes. The reference sells you the object; Umbra sells you its description, and the description is the best-rendered part.

### Crucifix — shop granted

**In the reference:** Placed on the floor, it stops the hunt inside its radius and burns down.

**In Umbra:** The genre's rosary is Umbra's most-documented failure: not in the wallet until granted by fiat; remote crucifix never on the host (AC-008 red across runs 49894438081→50506603562); burn-down by null-position inference; remote spot frozen while local follows. The results-night screenshot shows a team that survived 3 of 4 — with the crucifix's reliability unphotographed, because it cannot be.

**The gap:** a tool whose evidence, defence or sensation lives in HUD text, shop prose or inspector fixtures instead of in the player's hands and eyes. The reference sells you the object; Umbra sells you its description, and the description is the best-rendered part.

### Sanity pills — shop shop

**In the reference:** A small mercy against the drain.

**In Umbra:** On the Challenge tier pills restore +30 sanity anyway (VAL-005 red, contract.spec:433) until the equipment layer gated noMedication; the main.ts restoreSanity still has no tier guard of its own (defence-in-depth gap, STATE.md). Medicine that works on the no-medicine tier is the design's rules-lawyer problem in pill form.

**The gap:** a tool whose evidence, defence or sensation lives in HUD text, shop prose or inspector fixtures instead of in the player's hands and eyes. The reference sells you the object; Umbra sells you its description, and the description is the best-rendered part.

### Ghost writing book — shop shop

**In the reference:** Writing appears in the book; strike-throughs are the scariest UI in the genre.

**In Umbra:** Writing is FOUND BY INVESTIGATOR on the board (shot 10) and by two bots on results (shot 12) — filed, never photographed. STATE.md's writing lane is about keys and counts, not about a single scribble a player has seen. The book's page, the genre's most intimate surface, does not appear in twelve pictures of the game.

**The gap:** a tool whose evidence, defence or sensation lives in HUD text, shop prose or inspector fixtures instead of in the player's hands and eyes. The reference sells you the object; Umbra sells you its description, and the description is the best-rendered part.

## The thirty ghosts

Roster source: src/game/data/ghosts.ts (30 entries parsed).
Every entry below quotes the ghost's own `description` — the promise the
data file makes — then judges it against the one body, one voice pipeline and
one beige house the game actually renders. HANDOFF.md's admission governs all
thirty: "the flavour and the numbers that only the original game has — is
still text". The wiki numbers are transcribed; the ghost is not.

### Aswang (aswang)

**Its promise (data file, verbatim):** "It speeds up faster than any other ghost while you are looking at it, topping out at 2.53 m/s after 8.7 seconds, and it hunts with no grace period at all."

- roam speed 1.7 m/s · aggression 0.75 · hunts at/below 50% average sanity · difficulty 4/5
- evidence set: dots, freezing, writing (first three identify; the rest are tells — ghosts.ts rules 1–2)
- sound ids: ghost_aswang_idle / _hunt / _event — a naming pattern, not a recording; the shipped manifest publishes no audio, so the voice is synthesis (src/audio/ghost-voices.ts)
- body: the shared hooded mesh — 1,213 vertices, square face-hole, two white chevron eyes (shot 09); Aswang wears the same slug as the Demon and the Spirit
- in the reference, Aswang is told apart by silhouette, gait, voice and behaviour you can learn by watching; here it is told apart by three rows of the evidence table and a paragraph
- STATE.md defect history attaches to several roster rules by name (Revenant far-speed unreachable; Goryo freeze invented; Yokai self-abort >8 m; Gallu dual rage mechanisms) — the roster's promises have each needed a lane to stop contradicting themselves

### Banshee (banshee)

**Its promise (data file, verbatim):** "It picks one investigator and leaves the rest of the team alone while that one is alive. It sings more often than the other ghosts do, and it is female only."

- roam speed 1.7 m/s · aggression 0.65 · hunts at/below 50% average sanity · difficulty 4/5
- evidence set: dots, ball, uv (first three identify; the rest are tells — ghosts.ts rules 1–2)
- sound ids: ghost_banshee_idle / _hunt / _event — a naming pattern, not a recording; the shipped manifest publishes no audio, so the voice is synthesis (src/audio/ghost-voices.ts)
- body: the shared hooded mesh — 1,213 vertices, square face-hole, two white chevron eyes (shot 09); Banshee wears the same slug as the Demon and the Spirit
- in the reference, Banshee is told apart by silhouette, gait, voice and behaviour you can learn by watching; here it is told apart by three rows of the evidence table and a paragraph
- STATE.md defect history attaches to several roster rules by name (Revenant far-speed unreachable; Goryo freeze invented; Yokai self-abort >8 m; Gallu dual rage mechanisms) — the roster's promises have each needed a lane to stop contradicting themselves

### Dayan (dayan)

**Its promise (data file, verbatim):** "Moves at a fixed 2.25 m/s while a player is moving within 10 metres and 1.2 m/s while that player stands still. It is female only."

- roam speed 2.25 m/s · aggression 0.65 · hunts at/below 65% average sanity · difficulty 3/5
- evidence set: emf5, ball, spiritbox (first three identify; the rest are tells — ghosts.ts rules 1–2)
- sound ids: ghost_dayan_idle / _hunt / _event — a naming pattern, not a recording; the shipped manifest publishes no audio, so the voice is synthesis (src/audio/ghost-voices.ts)
- body: the shared hooded mesh — 1,213 vertices, square face-hole, two white chevron eyes (shot 09); Dayan wears the same slug as the Demon and the Spirit
- in the reference, Dayan is told apart by silhouette, gait, voice and behaviour you can learn by watching; here it is told apart by three rows of the evidence table and a paragraph
- STATE.md defect history attaches to several roster rules by name (Revenant far-speed unreachable; Goryo freeze invented; Yokai self-abort >8 m; Gallu dual rage mechanisms) — the roster's promises have each needed a lane to stop contradicting themselves

### Deildegast (deildegast)

**Its promise (data file, verbatim):** "Hunts at a fixed speed between 0.4 and 3 m/s. It starts very fast and slows by 0.1 m/s for every unique prop the players move."

- roam speed 3 m/s · aggression 0.6 · hunts at/below 50% average sanity · difficulty 4/5
- evidence set: dots, writing, emf5 (first three identify; the rest are tells — ghosts.ts rules 1–2)
- sound ids: ghost_deildegast_idle / _hunt / _event — a naming pattern, not a recording; the shipped manifest publishes no audio, so the voice is synthesis (src/audio/ghost-voices.ts)
- body: the shared hooded mesh — 1,213 vertices, square face-hole, two white chevron eyes (shot 09); Deildegast wears the same slug as the Demon and the Spirit
- in the reference, Deildegast is told apart by silhouette, gait, voice and behaviour you can learn by watching; here it is told apart by three rows of the evidence table and a paragraph
- STATE.md defect history attaches to several roster rules by name (Revenant far-speed unreachable; Goryo freeze invented; Yokai self-abort >8 m; Gallu dual rage mechanisms) — the roster's promises have each needed a lane to stop contradicting themselves

### Demon (demon)

**Its promise (data file, verbatim):** "It hunts at 70 percent sanity, or sooner when its patience runs out; it barely waits between hunts, and it can rarely start a hunt at any sanity at all. Incense holds it off for a shorter time than it holds off the others, and its crucifix reaches half again as far as the placement indicator says."

- roam speed 1.7 m/s · aggression 0.95 · hunts at/below 70% average sanity · difficulty 5/5
- evidence set: writing, uv, freezing, smudge (first three identify; the rest are tells — ghosts.ts rules 1–2)
- sound ids: ghost_demon_idle / _hunt / _event — a naming pattern, not a recording; the shipped manifest publishes no audio, so the voice is synthesis (src/audio/ghost-voices.ts)
- body: the shared hooded mesh — 1,213 vertices, square face-hole, two white chevron eyes (shot 09); Demon wears the same slug as the Demon and the Spirit
- in the reference, Demon is told apart by silhouette, gait, voice and behaviour you can learn by watching; here it is told apart by three rows of the evidence table and a paragraph
- STATE.md defect history attaches to several roster rules by name (Revenant far-speed unreachable; Goryo freeze invented; Yokai self-abort >8 m; Gallu dual rage mechanisms) — the roster's promises have each needed a lane to stop contradicting themselves

### Deogen (deogen)

**Its promise (data file, verbatim):** "Always knows where the player is during a hunt, no matter what is in the way, and crosses the building at 3 m/s until it is within 2.42 m of its victim, where it drops to 0.4 m/s. It answers the Spirit Box with heavy breathing 33 percent of the time when asked from within one metre. It can barely be seen at close range: the shape is there, but it does not resolve until the torch finds it."

- roam speed 3 m/s · aggression 0.85 · hunts at/below 40% average sanity · difficulty 5/5
- evidence set: dots, writing, spiritbox (first three identify; the rest are tells — ghosts.ts rules 1–2)
- sound ids: ghost_deogen_idle / _hunt / _event — a naming pattern, not a recording; the shipped manifest publishes no audio, so the voice is synthesis (src/audio/ghost-voices.ts)
- body: the shared hooded mesh — 1,213 vertices, square face-hole, two white chevron eyes (shot 09); Deogen wears the same slug as the Demon and the Spirit
- in the reference, Deogen is told apart by silhouette, gait, voice and behaviour you can learn by watching; here it is told apart by three rows of the evidence table and a paragraph
- STATE.md defect history attaches to several roster rules by name (Revenant far-speed unreachable; Goryo freeze invented; Yokai self-abort >8 m; Gallu dual rage mechanisms) — the roster's promises have each needed a lane to stop contradicting themselves

### Gallu (gallu)

**Its promise (data file, verbatim):** "Switches between an enraged and a weakened state: it becomes more aggressive when the investigators use a crucifix, incense or salt, and calms down again after a hunt. An enraged Gallu walks over salt piles without disturbing them."

- roam speed 1.7 m/s · aggression 0.7 · hunts at/below 60% average sanity · difficulty 3/5
- evidence set: emf5, uv, spiritbox, salt (first three identify; the rest are tells — ghosts.ts rules 1–2)
- sound ids: ghost_gallu_idle / _hunt / _event — a naming pattern, not a recording; the shipped manifest publishes no audio, so the voice is synthesis (src/audio/ghost-voices.ts)
- body: the shared hooded mesh — 1,213 vertices, square face-hole, two white chevron eyes (shot 09); Gallu wears the same slug as the Demon and the Spirit
- in the reference, Gallu is told apart by silhouette, gait, voice and behaviour you can learn by watching; here it is told apart by three rows of the evidence table and a paragraph
- STATE.md defect history attaches to several roster rules by name (Revenant far-speed unreachable; Goryo freeze invented; Yokai self-abort >8 m; Gallu dual rage mechanisms) — the roster's promises have each needed a lane to stop contradicting themselves

### Goryo (goryo)

**Its promise (data file, verbatim):** "Only shows itself in a D.O.T.S. state when no player is in the room, and its silhouette can only be seen through a Video Camera. It stays near its favourite room and rarely roams."

- roam speed 1.7 m/s · aggression 0.5 · hunts at/below 50% average sanity · difficulty 3/5
- evidence set: dots, emf5, uv (first three identify; the rest are tells — ghosts.ts rules 1–2)
- sound ids: ghost_goryo_idle / _hunt / _event — a naming pattern, not a recording; the shipped manifest publishes no audio, so the voice is synthesis (src/audio/ghost-voices.ts)
- body: the shared hooded mesh — 1,213 vertices, square face-hole, two white chevron eyes (shot 09); Goryo wears the same slug as the Demon and the Spirit
- in the reference, Goryo is told apart by silhouette, gait, voice and behaviour you can learn by watching; here it is told apart by three rows of the evidence table and a paragraph
- STATE.md defect history attaches to several roster rules by name (Revenant far-speed unreachable; Goryo freeze invented; Yokai self-abort >8 m; Gallu dual rage mechanisms) — the roster's promises have each needed a lane to stop contradicting themselves

### Hantu (hantu)

**Its promise (data file, verbatim):** "It is slow in a warm room and quick in a cold one, and it reads the temperature of the room it is standing in. On a hunt with the power off you can hear it breathing. It takes the salt the investigators pour out and puts it down somewhere else, and it never lights a lamp. Disturbed salt is also its tell against the Mimic, whose fake orb otherwise leaves the same three readings."

- roam speed 1.7 m/s · aggression 0.6 · hunts at/below 50% average sanity · difficulty 4/5
- evidence set: ball, uv, freezing, salt (first three identify; the rest are tells — ghosts.ts rules 1–2)
- sound ids: ghost_hantu_idle / _hunt / _event — a naming pattern, not a recording; the shipped manifest publishes no audio, so the voice is synthesis (src/audio/ghost-voices.ts)
- body: the shared hooded mesh — 1,213 vertices, square face-hole, two white chevron eyes (shot 09); Hantu wears the same slug as the Demon and the Spirit
- in the reference, Hantu is told apart by silhouette, gait, voice and behaviour you can learn by watching; here it is told apart by three rows of the evidence table and a paragraph
- STATE.md defect history attaches to several roster rules by name (Revenant far-speed unreachable; Goryo freeze invented; Yokai self-abort >8 m; Gallu dual rage mechanisms) — the roster's promises have each needed a lane to stop contradicting themselves

### Jinn (jinn)

**Its promise (data file, verbatim):** "Travels at a fixed 2.5 m/s whenever it can see a player more than 3 metres away and the power is on. It bleeds the nerve off everybody near it, and every so often it takes a quarter of it in one go from somebody in the same room or within 3 metres."

- roam speed 2.5 m/s · aggression 0.6 · hunts at/below 50% average sanity · difficulty 4/5
- evidence set: emf5, uv, freezing, light (first three identify; the rest are tells — ghosts.ts rules 1–2)
- sound ids: ghost_jinn_idle / _hunt / _event — a naming pattern, not a recording; the shipped manifest publishes no audio, so the voice is synthesis (src/audio/ghost-voices.ts)
- body: the shared hooded mesh — 1,213 vertices, square face-hole, two white chevron eyes (shot 09); Jinn wears the same slug as the Demon and the Spirit
- in the reference, Jinn is told apart by silhouette, gait, voice and behaviour you can learn by watching; here it is told apart by three rows of the evidence table and a paragraph
- STATE.md defect history attaches to several roster rules by name (Revenant far-speed unreachable; Goryo freeze invented; Yokai self-abort >8 m; Gallu dual rage mechanisms) — the roster's promises have each needed a lane to stop contradicting themselves

### Kormos (kormos)

**Its promise (data file, verbatim):** "Hunts by sound rather than sight: it detects sprinting players from 30 m, walking from 15 m and crouching from 10 m, and it comes at 70 percent sanity while somebody nearby is running - or sooner, when its patience runs out. It finds you by ear and not by eye. Fingerprints are also its tell against the Mimic, whose fake orb otherwise leaves the same three readings."

- roam speed 1.7 m/s · aggression 0.6 · hunts at/below 50% average sanity · difficulty 4/5
- evidence set: ball, spiritbox, uv, fingerprints (first three identify; the rest are tells — ghosts.ts rules 1–2)
- sound ids: ghost_kormos_idle / _hunt / _event — a naming pattern, not a recording; the shipped manifest publishes no audio, so the voice is synthesis (src/audio/ghost-voices.ts)
- body: the shared hooded mesh — 1,213 vertices, square face-hole, two white chevron eyes (shot 09); Kormos wears the same slug as the Demon and the Spirit
- in the reference, Kormos is told apart by silhouette, gait, voice and behaviour you can learn by watching; here it is told apart by three rows of the evidence table and a paragraph
- STATE.md defect history attaches to several roster rules by name (Revenant far-speed unreachable; Goryo freeze invented; Yokai self-abort >8 m; Gallu dual rage mechanisms) — the roster's promises have each needed a lane to stop contradicting themselves

### Mare (mare)

**Its promise (data file, verbatim):** "Loves the dark: it hunts at 60 percent sanity in an unlit room and 40 percent in a lit one - or sooner, when its patience runs out. It puts the lights out more often than the other ghosts do, and it never puts one back on."

- roam speed 1.7 m/s · aggression 0.6 · hunts at/below 60% average sanity · difficulty 4/5
- evidence set: writing, ball, spiritbox, light, footprints (first three identify; the rest are tells — ghosts.ts rules 1–2)
- sound ids: ghost_mare_idle / _hunt / _event — a naming pattern, not a recording; the shipped manifest publishes no audio, so the voice is synthesis (src/audio/ghost-voices.ts)
- body: the shared hooded mesh — 1,213 vertices, square face-hole, two white chevron eyes (shot 09); Mare wears the same slug as the Demon and the Spirit
- in the reference, Mare is told apart by silhouette, gait, voice and behaviour you can learn by watching; here it is told apart by three rows of the evidence table and a paragraph
- STATE.md defect history attaches to several roster rules by name (Revenant far-speed unreachable; Goryo freeze invented; Yokai self-abort >8 m; Gallu dual rage mechanisms) — the roster's promises have each needed a lane to stop contradicting themselves

### Moroi (moroi)

**Its promise (data file, verbatim):** "Hunts faster the lower the average team sanity is and can curse the player who asked it a question, making them lose sanity far quicker. Incense blinds it for 50 percent longer than other ghosts."

- roam speed 1.7 m/s · aggression 0.6 · hunts at/below 50% average sanity · difficulty 4/5
- evidence set: writing, freezing, spiritbox, smudge (first three identify; the rest are tells — ghosts.ts rules 1–2)
- sound ids: ghost_moroi_idle / _hunt / _event — a naming pattern, not a recording; the shipped manifest publishes no audio, so the voice is synthesis (src/audio/ghost-voices.ts)
- body: the shared hooded mesh — 1,213 vertices, square face-hole, two white chevron eyes (shot 09); Moroi wears the same slug as the Demon and the Spirit
- in the reference, Moroi is told apart by silhouette, gait, voice and behaviour you can learn by watching; here it is told apart by three rows of the evidence table and a paragraph
- STATE.md defect history attaches to several roster rules by name (Revenant far-speed unreachable; Goryo freeze invented; Yokai self-abort >8 m; Gallu dual rage mechanisms) — the roster's promises have each needed a lane to stop contradicting themselves

### Myling (myling)

**Its promise (data file, verbatim):** "It is vocal, but you will not hear it from far off: its footsteps and its voice carry 12 m and no further, where the other ghosts carry 20 m. It makes a paranormal noise between 64 and 127 seconds, where the rest of the building waits between 80 and 127 seconds."

- roam speed 1.7 m/s · aggression 0.45 · hunts at/below 50% average sanity · difficulty 2/5
- evidence set: writing, emf5, uv (first three identify; the rest are tells — ghosts.ts rules 1–2)
- sound ids: ghost_myling_idle / _hunt / _event — a naming pattern, not a recording; the shipped manifest publishes no audio, so the voice is synthesis (src/audio/ghost-voices.ts)
- body: the shared hooded mesh — 1,213 vertices, square face-hole, two white chevron eyes (shot 09); Myling wears the same slug as the Demon and the Spirit
- in the reference, Myling is told apart by silhouette, gait, voice and behaviour you can learn by watching; here it is told apart by three rows of the evidence table and a paragraph
- STATE.md defect history attaches to several roster rules by name (Revenant far-speed unreachable; Goryo freeze invented; Yokai self-abort >8 m; Gallu dual rage mechanisms) — the roster's promises have each needed a lane to stop contradicting themselves

### Obake (obake)

**Its promise (data file, verbatim):** "Interacts with objects in a way that makes fingerprints disappear faster, sometimes leaves no fingerprints at all and sometimes leaves a unique fingerprint pattern. It can briefly blink out of sight while hunting: for a moment the shape you were following is not there."

- roam speed 1.7 m/s · aggression 0.45 · hunts at/below 50% average sanity · difficulty 2/5
- evidence set: emf5, ball, uv, fingerprints, footprints (first three identify; the rest are tells — ghosts.ts rules 1–2)
- sound ids: ghost_obake_idle / _hunt / _event — a naming pattern, not a recording; the shipped manifest publishes no audio, so the voice is synthesis (src/audio/ghost-voices.ts)
- body: the shared hooded mesh — 1,213 vertices, square face-hole, two white chevron eyes (shot 09); Obake wears the same slug as the Demon and the Spirit
- in the reference, Obake is told apart by silhouette, gait, voice and behaviour you can learn by watching; here it is told apart by three rows of the evidence table and a paragraph
- STATE.md defect history attaches to several roster rules by name (Revenant far-speed unreachable; Goryo freeze invented; Yokai self-abort >8 m; Gallu dual rage mechanisms) — the roster's promises have each needed a lane to stop contradicting themselves

### Obambo (obambo)

**Its promise (data file, verbatim):** "Alternates between a calm state (1.445 m/s, hunts at 10 percent sanity) and an aggressive state (1.955 m/s, hunts at 65 percent sanity), or sooner in either state when its patience runs out. Hunts started while aggressive are shorter."

- roam speed 1.445 m/s · aggression 0.65 · hunts at/below 65% average sanity · difficulty 4/5
- evidence set: writing, uv, dots (first three identify; the rest are tells — ghosts.ts rules 1–2)
- sound ids: ghost_obambo_idle / _hunt / _event — a naming pattern, not a recording; the shipped manifest publishes no audio, so the voice is synthesis (src/audio/ghost-voices.ts)
- body: the shared hooded mesh — 1,213 vertices, square face-hole, two white chevron eyes (shot 09); Obambo wears the same slug as the Demon and the Spirit
- in the reference, Obambo is told apart by silhouette, gait, voice and behaviour you can learn by watching; here it is told apart by three rows of the evidence table and a paragraph
- STATE.md defect history attaches to several roster rules by name (Revenant far-speed unreachable; Goryo freeze invented; Yokai self-abort >8 m; Gallu dual rage mechanisms) — the roster's promises have each needed a lane to stop contradicting themselves

### Oni (oni)

**Its promise (data file, verbatim):** "More active the closer players are and more visible while hunting, and it drains double sanity when it touches a player during a ghost event. It never performs the airball ghost event."

- roam speed 1.7 m/s · aggression 0.7 · hunts at/below 50% average sanity · difficulty 4/5
- evidence set: dots, emf5, freezing (first three identify; the rest are tells — ghosts.ts rules 1–2)
- sound ids: ghost_oni_idle / _hunt / _event — a naming pattern, not a recording; the shipped manifest publishes no audio, so the voice is synthesis (src/audio/ghost-voices.ts)
- body: the shared hooded mesh — 1,213 vertices, square face-hole, two white chevron eyes (shot 09); Oni wears the same slug as the Demon and the Spirit
- in the reference, Oni is told apart by silhouette, gait, voice and behaviour you can learn by watching; here it is told apart by three rows of the evidence table and a paragraph
- STATE.md defect history attaches to several roster rules by name (Revenant far-speed unreachable; Goryo freeze invented; Yokai self-abort >8 m; Gallu dual rage mechanisms) — the roster's promises have each needed a lane to stop contradicting themselves

### Onryo (onryo)

**Its promise (data file, verbatim):** "It cannot move while your torch is on it: the beam holds it still. It has no D.O.T.S. silhouette, so while it walks the building there is nothing to see. It is seen when it hunts, and the beam that holds it does not hide it. It answers the spirit box when you ask it a question. It hunts at 60 percent sanity until it has done enough, or sooner when its patience runs out, and then it comes at any sanity at all. What it does to fire is also its tell against the Mimic, whose fake orb otherwise leaves the same three readings."

- roam speed 1.7 m/s · aggression 0.7 · hunts at/below 60% average sanity · difficulty 4/5
- evidence set: ball, freezing, spiritbox, candle (first three identify; the rest are tells — ghosts.ts rules 1–2)
- sound ids: ghost_onryo_idle / _hunt / _event — a naming pattern, not a recording; the shipped manifest publishes no audio, so the voice is synthesis (src/audio/ghost-voices.ts)
- body: the shared hooded mesh — 1,213 vertices, square face-hole, two white chevron eyes (shot 09); Onryo wears the same slug as the Demon and the Spirit
- in the reference, Onryo is told apart by silhouette, gait, voice and behaviour you can learn by watching; here it is told apart by three rows of the evidence table and a paragraph
- STATE.md defect history attaches to several roster rules by name (Revenant far-speed unreachable; Goryo freeze invented; Yokai self-abort >8 m; Gallu dual rage mechanisms) — the roster's promises have each needed a lane to stop contradicting themselves

### Phantom (phantom)

**Its promise (data file, verbatim):** "Looking at it while it is manifesting drains sanity, it walks to a random player every now and then, and it stays invisible for longer periods during a hunt. Photographing or filming it makes it temporarily invisible."

- roam speed 1.7 m/s · aggression 0.5 · hunts at/below 50% average sanity · difficulty 3/5
- evidence set: dots, uv, spiritbox (first three identify; the rest are tells — ghosts.ts rules 1–2)
- sound ids: ghost_phantom_idle / _hunt / _event — a naming pattern, not a recording; the shipped manifest publishes no audio, so the voice is synthesis (src/audio/ghost-voices.ts)
- body: the shared hooded mesh — 1,213 vertices, square face-hole, two white chevron eyes (shot 09); Phantom wears the same slug as the Demon and the Spirit
- in the reference, Phantom is told apart by silhouette, gait, voice and behaviour you can learn by watching; here it is told apart by three rows of the evidence table and a paragraph
- STATE.md defect history attaches to several roster rules by name (Revenant far-speed unreachable; Goryo freeze invented; Yokai self-abort >8 m; Gallu dual rage mechanisms) — the roster's promises have each needed a lane to stop contradicting themselves

### Poltergeist (poltergeist)

**Its promise (data file, verbatim):** "Throws several objects at once and with great force, and each throw drains sanity. It is the only ghost that always throws during a hunt, and it is powerless in rooms with nothing to throw."

- roam speed 1.7 m/s · aggression 0.7 · hunts at/below 50% average sanity · difficulty 3/5
- evidence set: writing, uv, spiritbox, fingerprints, doll (first three identify; the rest are tells — ghosts.ts rules 1–2)
- sound ids: ghost_poltergeist_idle / _hunt / _event — a naming pattern, not a recording; the shipped manifest publishes no audio, so the voice is synthesis (src/audio/ghost-voices.ts)
- body: the shared hooded mesh — 1,213 vertices, square face-hole, two white chevron eyes (shot 09); Poltergeist wears the same slug as the Demon and the Spirit
- in the reference, Poltergeist is told apart by silhouette, gait, voice and behaviour you can learn by watching; here it is told apart by three rows of the evidence table and a paragraph
- STATE.md defect history attaches to several roster rules by name (Revenant far-speed unreachable; Goryo freeze invented; Yokai self-abort >8 m; Gallu dual rage mechanisms) — the roster's promises have each needed a lane to stop contradicting themselves

### Raiju (raiju)

**Its promise (data file, verbatim):** "Moves at a fixed 2.5 m/s while the investigators have their kit out within 10 metres of it, and hunts at 65 percent sanity while the equipment is near - or sooner, when its patience runs out. It never puts the power off."

- roam speed 2.5 m/s · aggression 0.65 · hunts at/below 50% average sanity · difficulty 4/5
- evidence set: dots, emf5, ball, light (first three identify; the rest are tells — ghosts.ts rules 1–2)
- sound ids: ghost_raiju_idle / _hunt / _event — a naming pattern, not a recording; the shipped manifest publishes no audio, so the voice is synthesis (src/audio/ghost-voices.ts)
- body: the shared hooded mesh — 1,213 vertices, square face-hole, two white chevron eyes (shot 09); Raiju wears the same slug as the Demon and the Spirit
- in the reference, Raiju is told apart by silhouette, gait, voice and behaviour you can learn by watching; here it is told apart by three rows of the evidence table and a paragraph
- STATE.md defect history attaches to several roster rules by name (Revenant far-speed unreachable; Goryo freeze invented; Yokai self-abort >8 m; Gallu dual rage mechanisms) — the roster's promises have each needed a lane to stop contradicting themselves

### Revenant (revenant)

**Its promise (data file, verbatim):** "Moves at 1 m/s while it has not detected a player and at 3 m/s the moment it does, then decelerates back down."

- roam speed 3 m/s · aggression 0.8 · hunts at/below 50% average sanity · difficulty 4/5
- evidence set: ball, freezing, writing (first three identify; the rest are tells — ghosts.ts rules 1–2)
- sound ids: ghost_revenant_idle / _hunt / _event — a naming pattern, not a recording; the shipped manifest publishes no audio, so the voice is synthesis (src/audio/ghost-voices.ts)
- body: the shared hooded mesh — 1,213 vertices, square face-hole, two white chevron eyes (shot 09); Revenant wears the same slug as the Demon and the Spirit
- in the reference, Revenant is told apart by silhouette, gait, voice and behaviour you can learn by watching; here it is told apart by three rows of the evidence table and a paragraph
- STATE.md defect history attaches to several roster rules by name (Revenant far-speed unreachable; Goryo freeze invented; Yokai self-abort >8 m; Gallu dual rage mechanisms) — the roster's promises have each needed a lane to stop contradicting themselves

### Shade (shade)

**Its promise (data file, verbatim):** "A very shy ghost: while any player shares its room it will not hunt and it will not work the world over, and it would rather the room were empty. It hunts at 35 percent sanity, the lowest in the building - or sooner, when its patience runs out."

- roam speed 1.7 m/s · aggression 0.35 · hunts at/below 35% average sanity · difficulty 1/5
- evidence set: emf5, freezing, writing (first three identify; the rest are tells — ghosts.ts rules 1–2)
- sound ids: ghost_shade_idle / _hunt / _event — a naming pattern, not a recording; the shipped manifest publishes no audio, so the voice is synthesis (src/audio/ghost-voices.ts)
- body: the shared hooded mesh — 1,213 vertices, square face-hole, two white chevron eyes (shot 09); Shade wears the same slug as the Demon and the Spirit
- in the reference, Shade is told apart by silhouette, gait, voice and behaviour you can learn by watching; here it is told apart by three rows of the evidence table and a paragraph
- STATE.md defect history attaches to several roster rules by name (Revenant far-speed unreachable; Goryo freeze invented; Yokai self-abort >8 m; Gallu dual rage mechanisms) — the roster's promises have each needed a lane to stop contradicting themselves

### Spirit (spirit)

**Its promise (data file, verbatim):** "The classic ghost, with no special strengths. Incense stops it hunting for 180 seconds, longer than for any other ghost."

- roam speed 1.7 m/s · aggression 0.35 · hunts at/below 50% average sanity · difficulty 1/5
- evidence set: emf5, writing, spiritbox, smudge (first three identify; the rest are tells — ghosts.ts rules 1–2)
- sound ids: ghost_spirit_idle / _hunt / _event — a naming pattern, not a recording; the shipped manifest publishes no audio, so the voice is synthesis (src/audio/ghost-voices.ts)
- body: the shared hooded mesh — 1,213 vertices, square face-hole, two white chevron eyes (shot 09); Spirit wears the same slug as the Demon and the Spirit
- in the reference, Spirit is told apart by silhouette, gait, voice and behaviour you can learn by watching; here it is told apart by three rows of the evidence table and a paragraph
- STATE.md defect history attaches to several roster rules by name (Revenant far-speed unreachable; Goryo freeze invented; Yokai self-abort >8 m; Gallu dual rage mechanisms) — the roster's promises have each needed a lane to stop contradicting themselves

### Thaye (thaye)

**Its promise (data file, verbatim):** "Very active at the start of a contract and slow and quiet once it has aged. Its hunt speed starts at 2.75 m/s and drops by 0.175 m/s per age step to 1 m/s, and its sanity threshold starts at 75 percent and drops to 15 percent as it ages - or it comes sooner, when its patience runs out."

- roam speed 2.75 m/s · aggression 0.75 · hunts at/below 75% average sanity · difficulty 4/5
- evidence set: dots, writing, ball (first three identify; the rest are tells — ghosts.ts rules 1–2)
- sound ids: ghost_thaye_idle / _hunt / _event — a naming pattern, not a recording; the shipped manifest publishes no audio, so the voice is synthesis (src/audio/ghost-voices.ts)
- body: the shared hooded mesh — 1,213 vertices, square face-hole, two white chevron eyes (shot 09); Thaye wears the same slug as the Demon and the Spirit
- in the reference, Thaye is told apart by silhouette, gait, voice and behaviour you can learn by watching; here it is told apart by three rows of the evidence table and a paragraph
- STATE.md defect history attaches to several roster rules by name (Revenant far-speed unreachable; Goryo freeze invented; Yokai self-abort >8 m; Gallu dual rage mechanisms) — the roster's promises have each needed a lane to stop contradicting themselves

### The Mimic (the_mimic)

**Its promise (data file, verbatim):** "Copies the abilities and traits of other ghost types one after another, changing behaviour every 30 seconds to two minutes. It always shows fake Ghost Orbs on top of its three real evidence types."

- roam speed 1.7 m/s · aggression 0.5 · hunts at/below 50% average sanity · difficulty 4/5
- evidence set: freezing, spiritbox, uv, ball (first three identify; the rest are tells — ghosts.ts rules 1–2)
- sound ids: ghost_the_mimic_idle / _hunt / _event — a naming pattern, not a recording; the shipped manifest publishes no audio, so the voice is synthesis (src/audio/ghost-voices.ts)
- body: the shared hooded mesh — 1,213 vertices, square face-hole, two white chevron eyes (shot 09); The Mimic wears the same slug as the Demon and the Spirit
- in the reference, The Mimic is told apart by silhouette, gait, voice and behaviour you can learn by watching; here it is told apart by three rows of the evidence table and a paragraph
- STATE.md defect history attaches to several roster rules by name (Revenant far-speed unreachable; Goryo freeze invented; Yokai self-abort >8 m; Gallu dual rage mechanisms) — the roster's promises have each needed a lane to stop contradicting themselves

### The Twins (the_twins)

**Its promise (data file, verbatim):** "Two spirits that mimic each other and alternate their attacks to confuse their prey, one slow and one fast. They are one ghost in the building, so they never work two rooms at once and only one of them hunts at a time."

- roam speed 1.7 m/s · aggression 0.6 · hunts at/below 50% average sanity · difficulty 3/5
- evidence set: emf5, spiritbox, freezing (first three identify; the rest are tells — ghosts.ts rules 1–2)
- sound ids: ghost_the_twins_idle / _hunt / _event — a naming pattern, not a recording; the shipped manifest publishes no audio, so the voice is synthesis (src/audio/ghost-voices.ts)
- body: the shared hooded mesh — 1,213 vertices, square face-hole, two white chevron eyes (shot 09); The Twins wears the same slug as the Demon and the Spirit
- in the reference, The Twins is told apart by silhouette, gait, voice and behaviour you can learn by watching; here it is told apart by three rows of the evidence table and a paragraph
- STATE.md defect history attaches to several roster rules by name (Revenant far-speed unreachable; Goryo freeze invented; Yokai self-abort >8 m; Gallu dual rage mechanisms) — the roster's promises have each needed a lane to stop contradicting themselves

### Wraith (wraith)

**Its promise (data file, verbatim):** "You cannot hear where it is: it makes no footsteps at all. It teleports to a random investigator and becomes active near them. It never disturbs the salt you pour out, and no salt ever slows it down."

- roam speed 1.7 m/s · aggression 0.5 · hunts at/below 50% average sanity · difficulty 2/5
- evidence set: dots, emf5, spiritbox (first three identify; the rest are tells — ghosts.ts rules 1–2)
- sound ids: ghost_wraith_idle / _hunt / _event — a naming pattern, not a recording; the shipped manifest publishes no audio, so the voice is synthesis (src/audio/ghost-voices.ts)
- body: the shared hooded mesh — 1,213 vertices, square face-hole, two white chevron eyes (shot 09); Wraith wears the same slug as the Demon and the Spirit
- in the reference, Wraith is told apart by silhouette, gait, voice and behaviour you can learn by watching; here it is told apart by three rows of the evidence table and a paragraph
- STATE.md defect history attaches to several roster rules by name (Revenant far-speed unreachable; Goryo freeze invented; Yokai self-abort >8 m; Gallu dual rage mechanisms) — the roster's promises have each needed a lane to stop contradicting themselves

### Yokai (yokai)

**Its promise (data file, verbatim):** "Talking in the same room temporarily raises its hunt sanity threshold to 80 percent - or it comes sooner, when its patience runs out. During a hunt it can only pick you up within 8 metres."

- roam speed 1.7 m/s · aggression 0.7 · hunts at/below 50% average sanity · difficulty 4/5
- evidence set: dots, ball, spiritbox (first three identify; the rest are tells — ghosts.ts rules 1–2)
- sound ids: ghost_yokai_idle / _hunt / _event — a naming pattern, not a recording; the shipped manifest publishes no audio, so the voice is synthesis (src/audio/ghost-voices.ts)
- body: the shared hooded mesh — 1,213 vertices, square face-hole, two white chevron eyes (shot 09); Yokai wears the same slug as the Demon and the Spirit
- in the reference, Yokai is told apart by silhouette, gait, voice and behaviour you can learn by watching; here it is told apart by three rows of the evidence table and a paragraph
- STATE.md defect history attaches to several roster rules by name (Revenant far-speed unreachable; Goryo freeze invented; Yokai self-abort >8 m; Gallu dual rage mechanisms) — the roster's promises have each needed a lane to stop contradicting themselves

### Yurei (yurei)

**Its promise (data file, verbatim):** "Drains the sanity of nearby players and slams doors on them. Smudging it puts it down for a while."

- roam speed 1.7 m/s · aggression 0.55 · hunts at/below 50% average sanity · difficulty 3/5
- evidence set: dots, ball, freezing, smudge (first three identify; the rest are tells — ghosts.ts rules 1–2)
- sound ids: ghost_yurei_idle / _hunt / _event — a naming pattern, not a recording; the shipped manifest publishes no audio, so the voice is synthesis (src/audio/ghost-voices.ts)
- body: the shared hooded mesh — 1,213 vertices, square face-hole, two white chevron eyes (shot 09); Yurei wears the same slug as the Demon and the Spirit
- in the reference, Yurei is told apart by silhouette, gait, voice and behaviour you can learn by watching; here it is told apart by three rows of the evidence table and a paragraph
- STATE.md defect history attaches to several roster rules by name (Revenant far-speed unreachable; Goryo freeze invented; Yokai self-abort >8 m; Gallu dual rage mechanisms) — the roster's promises have each needed a lane to stop contradicting themselves

Thirty ghosts is a number for a store page. One mesh, one synth voice pipeline,

one set of beige rooms and a spreadsheet is the game. The roster count is the

most successful piece of marketing in the repository and the least visible

asset in the build.

## The eight locations

### 6 Tanglewood Drive (tanglewood)

**Spec:** "Suburban house in Bramblewood. Two bedrooms, a garage and a basement." 2 floors · archetypes: the house — garage, hobby room, laundry.

- palette (maps.ts): wall 0xe8dcc8, floor 0xb08a5e, ceiling 0xf2ece0, trim 0x6f6a60 — four flat colours carry the whole identity of the place; tanglewood's wall is the beige of shots 04/07/08
- measured by inspect-perf (seed 20251214): 10 rooms, 113 draw calls of the 200 budget, 57,764 triangles of 300,000, 17 lights before culling
- the reference location is a hand-authored building a player learns by heart and fears by name; this one is a BSP graph (src/game/level/generator.ts) seeded per night — the same generator, the same skirting boards, the same pendant-per-room lighting (HANDOFF.md: "Every room is lit: a pendant, a sconce, a bulb or a lantern, chosen by the room")
- furniture placement drops are logged per build (unknown kind / density / doorway / overlap) — the dressing room rejects part of its own set before the player arrives; shot 04's empty corners are the survivors
- the floor plan (shot 11) is drawn from this generator's rooms, which is why it shows rectangles that do not visibly connect: the plan is honest about the building
- lighting values in maps.ts (ambientIntensity 0.09, moonIntensity 0.46 for tanglewood) are tuned numbers producing the torch-off readability of shot 08 — the night is graded, not dark
- ambience beds differ per location in the audio director (HANDOFF.md) — the strongest identity claim any map makes, and it is inaudible in every screenshot and unshipped as recorded audio in the manifest

### Grafton Farmhouse (grafton)

**Spec:** "Three storey farmhouse with an attic, a workshop and pullstring dolls in the child bedroom." 3 floors · archetypes: the mansion — work room, attic, utility room.

- palette (maps.ts): wall 0xe4d3ae, floor 0xa87a4e, ceiling 0xf4ead6, trim 0x5d5344 — four flat colours carry the whole identity of the place; tanglewood's wall is the beige of shots 04/07/08
- measured by inspect-perf (seed 20251214): 12 rooms, 133 draw calls of the 200 budget, 75,212 triangles of 300,000, 19 lights before culling
- the reference location is a hand-authored building a player learns by heart and fears by name; this one is a BSP graph (src/game/level/generator.ts) seeded per night — the same generator, the same skirting boards, the same pendant-per-room lighting (HANDOFF.md: "Every room is lit: a pendant, a sconce, a bulb or a lantern, chosen by the room")
- furniture placement drops are logged per build (unknown kind / density / doorway / overlap) — the dressing room rejects part of its own set before the player arrives; shot 04's empty corners are the survivors
- the floor plan (shot 11) is drawn from this generator's rooms, which is why it shows rectangles that do not visibly connect: the plan is honest about the building
- lighting values in maps.ts (ambientIntensity 0.09, moonIntensity 0.46 for tanglewood) are tuned numbers producing the torch-off readability of shot 08 — the night is graded, not dark
- ambience beds differ per location in the audio director (HANDOFF.md) — the strongest identity claim any map makes, and it is inaudible in every screenshot and unshipped as recorded audio in the manifest

### Brownstone High School (brownstone)

**Spec:** "Shut down due to unnatural deaths, this isolated school has been abandoned for decades." 2 floors · archetypes: the school — classroom, science lab, gym, cafeteria, lockers.

- palette (maps.ts): wall 0xd6e0d2, floor 0x9a9484, ceiling 0xe8ece4, trim 0x4f5f63 — four flat colours carry the whole identity of the place; tanglewood's wall is the beige of shots 04/07/08
- measured by inspect-perf (seed 20251214): 22 rooms, 165 draw calls of the 200 budget, 235,468 triangles of 300,000, 28 lights before culling
- the reference location is a hand-authored building a player learns by heart and fears by name; this one is a BSP graph (src/game/level/generator.ts) seeded per night — the same generator, the same skirting boards, the same pendant-per-room lighting (HANDOFF.md: "Every room is lit: a pendant, a sconce, a bulb or a lantern, chosen by the room")
- furniture placement drops are logged per build (unknown kind / density / doorway / overlap) — the dressing room rejects part of its own set before the player arrives; shot 04's empty corners are the survivors
- the floor plan (shot 11) is drawn from this generator's rooms, which is why it shows rectangles that do not visibly connect: the plan is honest about the building
- lighting values in maps.ts (ambientIntensity 0.09, moonIntensity 0.46 for tanglewood) are tuned numbers producing the torch-off readability of shot 08 — the night is graded, not dark
- ambience beds differ per location in the audio director (HANDOFF.md) — the strongest identity claim any map makes, and it is inaudible in every screenshot and unshipped as recorded audio in the manifest

### Prison (prison)

**Spec:** "Recently closed due to some unexplainable deaths, this facility now imprisons the paranormal." 2 floors · archetypes: the prison — cell block, cells, yard, guard's office.

- palette (maps.ts): wall 0x9fb6cc, floor 0x7d858a, ceiling 0xc0c8cc, trim 0x3c4245 — four flat colours carry the whole identity of the place; tanglewood's wall is the beige of shots 04/07/08
- measured by inspect-perf (seed 20251214): 23 rooms, 148 draw calls of the 200 budget, 90,084 triangles of 300,000, 30 lights before culling
- the reference location is a hand-authored building a player learns by heart and fears by name; this one is a BSP graph (src/game/level/generator.ts) seeded per night — the same generator, the same skirting boards, the same pendant-per-room lighting (HANDOFF.md: "Every room is lit: a pendant, a sconce, a bulb or a lantern, chosen by the room")
- furniture placement drops are logged per build (unknown kind / density / doorway / overlap) — the dressing room rejects part of its own set before the player arrives; shot 04's empty corners are the survivors
- the floor plan (shot 11) is drawn from this generator's rooms, which is why it shows rectangles that do not visibly connect: the plan is honest about the building
- lighting values in maps.ts (ambientIntensity 0.09, moonIntensity 0.46 for tanglewood) are tuned numbers producing the torch-off readability of shot 08 — the night is graded, not dark
- ambience beds differ per location in the audio director (HANDOFF.md) — the strongest identity claim any map makes, and it is inaudible in every screenshot and unshipped as recorded audio in the manifest

### Bleasdale Farmhouse (bleasdale)

**Spec:** "Three floors including an attic, with a barn, stables and an outdoor garden." 3 floors · archetypes: the farm — barn, stable, hayloft, greenhouse, chicken coop.

- palette (maps.ts): wall 0xefd9b4, floor 0xa87d55, ceiling 0xf6ecd8, trim 0x584d3d — four flat colours carry the whole identity of the place; tanglewood's wall is the beige of shots 04/07/08
- measured by inspect-perf (seed 20251214): 18 rooms, 161 draw calls of the 200 budget, 93,312 triangles of 300,000, 25 lights before culling
- the reference location is a hand-authored building a player learns by heart and fears by name; this one is a BSP graph (src/game/level/generator.ts) seeded per night — the same generator, the same skirting boards, the same pendant-per-room lighting (HANDOFF.md: "Every room is lit: a pendant, a sconce, a bulb or a lantern, chosen by the room")
- furniture placement drops are logged per build (unknown kind / density / doorway / overlap) — the dressing room rejects part of its own set before the player arrives; shot 04's empty corners are the survivors
- the floor plan (shot 11) is drawn from this generator's rooms, which is why it shows rectangles that do not visibly connect: the plan is honest about the building
- lighting values in maps.ts (ambientIntensity 0.09, moonIntensity 0.46 for tanglewood) are tuned numbers producing the torch-off readability of shot 08 — the night is graded, not dark
- ambience beds differ per location in the audio director (HANDOFF.md) — the strongest identity claim any map makes, and it is inaudible in every screenshot and unshipped as recorded audio in the manifest

### Maple Lodge Campsite (maple_lodge)

**Spec:** "A campsite with two campfires, a cabin and a reception building." 3 floors · archetypes: the camp — tents, campfire, cabin, path, reception.

- palette (maps.ts): wall 0xf0c98e, floor 0x8a7050, ceiling 0xf2dfb8, trim 0x53442f — four flat colours carry the whole identity of the place; tanglewood's wall is the beige of shots 04/07/08
- measured by inspect-perf (seed 20251214): 15 rooms, 160 draw calls of the 200 budget, 64,348 triangles of 300,000, 21 lights before culling
- the reference location is a hand-authored building a player learns by heart and fears by name; this one is a BSP graph (src/game/level/generator.ts) seeded per night — the same generator, the same skirting boards, the same pendant-per-room lighting (HANDOFF.md: "Every room is lit: a pendant, a sconce, a bulb or a lantern, chosen by the room")
- furniture placement drops are logged per build (unknown kind / density / doorway / overlap) — the dressing room rejects part of its own set before the player arrives; shot 04's empty corners are the survivors
- the floor plan (shot 11) is drawn from this generator's rooms, which is why it shows rectangles that do not visibly connect: the plan is honest about the building
- lighting values in maps.ts (ambientIntensity 0.09, moonIntensity 0.46 for tanglewood) are tuned numbers producing the torch-off readability of shot 08 — the night is graded, not dark
- ambience beds differ per location in the audio director (HANDOFF.md) — the strongest identity claim any map makes, and it is inaudible in every screenshot and unshipped as recorded audio in the manifest

### Sunny Meadows Mental Institution (sunny_meadows)

**Spec:** "Five wings of wards, cells and an operating theatre, plus an outdoor courtyard." 2 floors · archetypes: the institution — ward, day room, dormitory, morgue, courtyard.

- palette (maps.ts): wall 0xd2e2ea, floor 0x9aa8a6, ceiling 0xf0f4f5, trim 0x6f7a72 — four flat colours carry the whole identity of the place; tanglewood's wall is the beige of shots 04/07/08
- measured by inspect-perf (seed 20251214): 30 rooms, 171 draw calls of the 200 budget, 124,832 triangles of 300,000, 37 lights before culling
- the reference location is a hand-authored building a player learns by heart and fears by name; this one is a BSP graph (src/game/level/generator.ts) seeded per night — the same generator, the same skirting boards, the same pendant-per-room lighting (HANDOFF.md: "Every room is lit: a pendant, a sconce, a bulb or a lantern, chosen by the room")
- furniture placement drops are logged per build (unknown kind / density / doorway / overlap) — the dressing room rejects part of its own set before the player arrives; shot 04's empty corners are the survivors
- the floor plan (shot 11) is drawn from this generator's rooms, which is why it shows rectangles that do not visibly connect: the plan is honest about the building
- lighting values in maps.ts (ambientIntensity 0.09, moonIntensity 0.46 for tanglewood) are tuned numbers producing the torch-off readability of shot 08 — the night is graded, not dark
- ambience beds differ per location in the audio director (HANDOFF.md) — the strongest identity claim any map makes, and it is inaudible in every screenshot and unshipped as recorded audio in the manifest

### Point Hope (point_hope)

**Spec:** "A lonely lighthouse keep with one route between every room." 10 floors · archetypes: the lighthouse — study, dining room, master bedroom, attic.

- palette (maps.ts): wall 0x9aa8b8, floor 0x6e737a, ceiling 0xd6dce2, trim 0x434a52 — four flat colours carry the whole identity of the place; tanglewood's wall is the beige of shots 04/07/08
- measured by inspect-perf (seed 20251214): 11 rooms, 130 draw calls of the 200 budget, 64,216 triangles of 300,000, 18 lights before culling
- the reference location is a hand-authored building a player learns by heart and fears by name; this one is a BSP graph (src/game/level/generator.ts) seeded per night — the same generator, the same skirting boards, the same pendant-per-room lighting (HANDOFF.md: "Every room is lit: a pendant, a sconce, a bulb or a lantern, chosen by the room")
- furniture placement drops are logged per build (unknown kind / density / doorway / overlap) — the dressing room rejects part of its own set before the player arrives; shot 04's empty corners are the survivors
- the floor plan (shot 11) is drawn from this generator's rooms, which is why it shows rectangles that do not visibly connect: the plan is honest about the building
- lighting values in maps.ts (ambientIntensity 0.09, moonIntensity 0.46 for tanglewood) are tuned numbers producing the torch-off readability of shot 08 — the night is graded, not dark
- ambience beds differ per location in the audio director (HANDOFF.md) — the strongest identity claim any map makes, and it is inaudible in every screenshot and unshipped as recorded audio in the manifest

Eight names from the wiki, one generator, four hex colours each. A player who

has seen tanglewood has seen the shape of every other address in the game;

the lobby dropdown (shot 02) sells eight destinations the render cannot tell

apart at a glance.

## The fourteen evidence types

### Evidence 1/14 — EMF Level 5 (via EMF reader)

NOT FOUND on the board (shot 10) through a completed night; historically fabricated by the D.O.T.S. projector for ghosts that cannot leave it (HANDOFF.md) and leaked by the spirit-box fallback for the Yurei (STATE.md). The flagship reading has been both invented and leaked.

**The bar:** in the reference this reading is a thing seen, heard or held — writing on paper, breath in cold air, a silhouette in a beam. In Umbra it is a row whose state changes when a bot files a sentence. Fourteen rows, zero photographs of evidence being evidence.

### Evidence 2/14 — Spirit Box (via spirit box)

Board row, NOT FOUND in shot 10; the tool's loops were dead in the shipped build by regex (STATE.md). A séance that cannot be heard cannot be evidence.

**The bar:** in the reference this reading is a thing seen, heard or held — writing on paper, breath in cold air, a silhouette in a beam. In Umbra it is a row whose state changes when a bot files a sentence. Fourteen rows, zero photographs of evidence being evidence.

### Evidence 3/14 — Ultraviolet (via UV light)

The one reading credited to the human investigator (shot 10) — and still never photographed as a glowing print anywhere in the evidence set.

**The bar:** in the reference this reading is a thing seen, heard or held — writing on paper, breath in cold air, a silhouette in a beam. In Umbra it is a row whose state changes when a bot files a sentence. Fourteen rows, zero photographs of evidence being evidence.

### Evidence 4/14 — D.O.T.S. Projector (via projector)

NOT FOUND (shot 10); formerly a random-evidence generator (HANDOFF.md). Now a silhouette — the shared slug silhouette.

**The bar:** in the reference this reading is a thing seen, heard or held — writing on paper, breath in cold air, a silhouette in a beam. In Umbra it is a row whose state changes when a bot files a sentence. Fourteen rows, zero photographs of evidence being evidence.

### Evidence 5/14 — Ghost Writing (via writing book)

FOUND (shot 10, shot 12 ×2) — filed three times, photographed zero. The scariest surface in the genre does not appear in twelve pictures.

**The bar:** in the reference this reading is a thing seen, heard or held — writing on paper, breath in cold air, a silhouette in a beam. In Umbra it is a row whose state changes when a bot files a sentence. Fourteen rows, zero photographs of evidence being evidence.

### Evidence 6/14 — Freezing Temperatures (via thermometer)

UNRELIABLE, found by two bots and headlined as the board's own advice in the same panel (shot 10). The board argues with itself.

**The bar:** in the reference this reading is a thing seen, heard or held — writing on paper, breath in cold air, a silhouette in a beam. In Umbra it is a row whose state changes when a bot files a sentence. Fourteen rows, zero photographs of evidence being evidence.

### Evidence 7/14 — Fingerprints (via UV light)

UNRELIABLE ×2 on results (shot 12) — listed per finder, so the receipt counts the same evidence twice.

**The bar:** in the reference this reading is a thing seen, heard or held — writing on paper, breath in cold air, a silhouette in a beam. In Umbra it is a row whose state changes when a bot files a sentence. Fourteen rows, zero photographs of evidence being evidence.

### Evidence 8/14 — Ghost Orb (via video camera)

NOT FOUND (shot 10); the camera's screen and the truck monitors appear in no shot; the Mimic's fake orb (ghosts.ts rule 1) makes even a true orb ambiguous by design.

**The bar:** in the reference this reading is a thing seen, heard or held — writing on paper, breath in cold air, a silhouette in a beam. In Umbra it is a row whose state changes when a bot files a sentence. Fourteen rows, zero photographs of evidence being evidence.

### Evidence 9/14 — Flame (via candle)

HUD "NEXT" list (shots 04/07/08) promises flame evidence from a candle whose pool exhausts at eight lights (inspect-perf). The tell is real in data, absent in pictures.

**The bar:** in the reference this reading is a thing seen, heard or held — writing on paper, breath in cold air, a silhouette in a beam. In Umbra it is a row whose state changes when a bot files a sentence. Fourteen rows, zero photographs of evidence being evidence.

### Evidence 10/14 — Salt Disturbed (via salt)

STATE.md: salt evidence was a constant. A gate that reports the same reading regardless of the ghost is not evidence; it is a rumour with a checkbox.

**The bar:** in the reference this reading is a thing seen, heard or held — writing on paper, breath in cold air, a silhouette in a beam. In Umbra it is a row whose state changes when a bot files a sentence. Fourteen rows, zero photographs of evidence being evidence.

### Evidence 11/14 — Voodoo Doll (via the doll prop)

HUD NEXT list; the doll's grab is a tell-event (HANDOFF.md). Shot 06's stray ball shows the prop fidelity the doll inherits.

**The bar:** in the reference this reading is a thing seen, heard or held — writing on paper, breath in cold air, a silhouette in a beam. In Umbra it is a row whose state changes when a bot files a sentence. Fourteen rows, zero photographs of evidence being evidence.

### Evidence 12/14 — Footprints (via UV light)

Ticked amber in shot 07 — from filings. No footprint is photographed in the set.

**The bar:** in the reference this reading is a thing seen, heard or held — writing on paper, breath in cold air, a silhouette in a beam. In Umbra it is a row whose state changes when a bot files a sentence. Fourteen rows, zero photographs of evidence being evidence.

### Evidence 13/14 — Light Flicker (via house lights)

The house flickers by lighting design (maps.ts flickerRate); evidence and ambience share one mechanism, and the player cannot tell a haunting from a render setting.

**The bar:** in the reference this reading is a thing seen, heard or held — writing on paper, breath in cold air, a silhouette in a beam. In Umbra it is a row whose state changes when a bot files a sentence. Fourteen rows, zero photographs of evidence being evidence.

### Evidence 14/14 — Smudge Burn (via smudge)

Bot smudge froze a hunt for ~162 s in CI (STATE.md); the burn is a system event, and its evidence row is NOT FOUND in shot 10.

**The bar:** in the reference this reading is a thing seen, heard or held — writing on paper, breath in cold air, a silhouette in a beam. In Umbra it is a row whose state changes when a bot files a sentence. Fourteen rows, zero photographs of evidence being evidence.

## The 81-sound catalogue (on paper)

HANDOFF.md: "The catalogue names 81 recorded sounds and the full pull publishes

them, but the shipped manifest publishes no audio and the repository itself

holds two of them." The engine is procedural-first. So the soundscape of a

horror game — the sense the genre is actually played through — is synthesis

standing in for a catalogue that mostly is not in the box. Names below are

from the manifest/code (60 extracted); each is judged the same way:

a name in a JSON file is not a sound a player has heard.

### Sound — door

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — doors

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — footsteps_carpet

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — footsteps

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — footstep

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — footsteps_concrete

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — footsteps_water

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — footsteps_mud

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — footsteps_snow

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — footsteps_pavement

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — footsteps_woods

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — footsteps_frozen

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — footsteps_hay

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — ghost_footstep_giant

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — ghost_footstep

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — ghost_footstep_golem

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — door_creak_open_close

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — door_open_creak

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — door_open_scary

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — door_close_creak

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — door_slam

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — door_shut

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — door_knock

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — door_lock

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — door_key

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — thud

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — thrown

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — fall_gravel

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — falling

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — fall_impact

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — fall

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — heartbeat_slow

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — heartbeat

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — heartbeat_fast

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — heartbeat_single

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — heart

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — heartbeat_inside

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — radio_terror

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — radio

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — radio_creepy

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — radio_static

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — radio_horror

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — radio_broken

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — radio_noise

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — click

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — click_classic

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — footsteps_wood

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — fallback

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — footsteps_tile

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — footsteps_carpet_exact

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — footsteps_gravel_exact

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — footsteps_gravel

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — whisper

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — spirit

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — whispers

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — throw

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — amb_house_settle

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — human

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — falls

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

### Sound — amb_

Catalogued, synthesised or pulled in CI; not shipped as a recorded file in the repository manifest (recordedFilesPlayedByTheGame: false). In the reference this cue is a recorded,

placed, mixed event a player learns by ear. Here it is an id in src/game/audio-director or

src/audio, triggered by an event map, spatialised by code (src/audio/spatial.ts). Existence in

the catalogue is proven by inspect-sounds; audibility, beauty and mix are proven by no screenshot

and one asset pipeline that runs only in CI. A horror game you cannot hear in its own evidence

set has not yet been listened to by its makers on the machine its players use.

## The interface, element by element

### The two-letter toolbelt (FL EM SB TC SA UV VC DT GB CR)

Shots 04/06/07/08. Ten abbreviations, overlapped by the interaction prompt, in 10px caps. The pause screen (shot 05) spells the same words in full — the game can type "Ghost Writing Book" when paused and chooses "GB" when it matters. A belt designed for DOM assertions.

**The bar:** the reference UI is mostly invisible in-world (held devices, a physical journal, truck monitors) and theatrical in menus. Umbra inverts it: invisible menus' imagery, a spreadsheet's in-world presence. The interface is the most finished-looking system in the build — which is why it dominates every frame.

### The interaction prompt over the belt

"F put the torch away" / "F turn on the torch" sits centred on the toolbelt, crossed hair and lower screen at once (shots 04–09). The most important text in every in-world frame is about the torch, during a ghost photograph.

**The bar:** the reference UI is mostly invisible in-world (held devices, a physical journal, truck monitors) and theatrical in menus. Umbra inverts it: invisible menus' imagery, a spreadsheet's in-world presence. The interface is the most finished-looking system in the build — which is why it dominates every frame.

### The permanent evidence checklist (top-right)

Fourteen grey rows, always on screen (shots 04/07/08/09). The reference hides evidence in the journal you open under duress; Umbra's audit list never leaves the frame, competing with the haunting for attention and winning.

**The bar:** the reference UI is mostly invisible in-world (held devices, a physical journal, truck monitors) and theatrical in menus. Umbra inverts it: invisible menus' imagery, a spreadsheet's in-world presence. The interface is the most finished-looking system in the build — which is why it dominates every frame.

### The "NEXT —" hint line

"NEXT — FLAME · VOODOO DOLL · FOOTPRINTS" (shots 04/07/08): the game telling the player which forms remain. Deduction outsourced to a footer.

**The bar:** the reference UI is mostly invisible in-world (held devices, a physical journal, truck monitors) and theatrical in menus. Umbra inverts it: invisible menus' imagery, a spreadsheet's in-world presence. The interface is the most finished-looking system in the build — which is why it dominates every frame.

### Sanity/stamina/torch bars

Top-left, three coloured rules with STEADY/FRESH/CHARGED states (all shots). Legible, honest, and mixed like a vehicle dashboard. Nothing in the frame's chrome knows it is in a haunted house except the amber accent.

**The bar:** the reference UI is mostly invisible in-world (held devices, a physical journal, truck monitors) and theatrical in menus. Umbra inverts it: invisible menus' imagery, a spreadsheet's in-world presence. The interface is the most finished-looking system in the build — which is why it dominates every frame.

### The objective banner

"BRING THE BONE TO THE VAN" centred top in amber caps with a subtitle that changes state ("CARRYING THE OBJECTIVE — GET IT TO THE VAN"). The one piece of diegetic-feeling UI, set in the same caps-lock voice as a fire notice.

**The bar:** the reference UI is mostly invisible in-world (held devices, a physical journal, truck monitors) and theatrical in menus. Umbra inverts it: invisible menus' imagery, a spreadsheet's in-world presence. The interface is the most finished-looking system in the build — which is why it dominates every frame.

### Chat lines

Bottom-left, name-coloured, one sentence repeated by three bots (shot 07). The social channel renders AI filler at the same prominence as a human scream would get.

**The bar:** the reference UI is mostly invisible in-world (held devices, a physical journal, truck monitors) and theatrical in menus. Umbra inverts it: invisible menus' imagery, a spreadsheet's in-world presence. The interface is the most finished-looking system in the build — which is why it dominates every frame.

### The resolution toast

"Resolution lowered to keep the game smooth" over the menu (shot 01). The only self-aware UI in the product appears before the title does.

**The bar:** the reference UI is mostly invisible in-world (held devices, a physical journal, truck monitors) and theatrical in menus. Umbra inverts it: invisible menus' imagery, a spreadsheet's in-world presence. The interface is the most finished-looking system in the build — which is why it dominates every frame.

### Dropdowns as the lobby's core controls

Native <select> for location/difficulty/objective (shot 02). Browser chrome inside a horror game: the one component guaranteed to look like 2009.

**The bar:** the reference UI is mostly invisible in-world (held devices, a physical journal, truck monitors) and theatrical in menus. Umbra inverts it: invisible menus' imagery, a spreadsheet's in-world presence. The interface is the most finished-looking system in the build — which is why it dominates every frame.

### The journal spreadsheet

Shot 10: fourteen hairline tiles, FOUND/NOT FOUND/UNRELIABLE, a battery-bar of progress. The reference journal is a book; this is a database view with a close button.

**The bar:** the reference UI is mostly invisible in-world (held devices, a physical journal, truck monitors) and theatrical in menus. Umbra inverts it: invisible menus' imagery, a spreadsheet's in-world presence. The interface is the most finished-looking system in the build — which is why it dominates every frame.

### The floor-plan poster

Shot 11: labelled rectangles, a ladder glyph, omniscient ghost dot, gold sticky-note truck. A plan that leaks the ghost's position and cannot connect its own rooms.

**The bar:** the reference UI is mostly invisible in-world (held devices, a physical journal, truck monitors) and theatrical in menus. Umbra inverts it: invisible menus' imagery, a spreadsheet's in-world presence. The interface is the most finished-looking system in the build — which is why it dominates every frame.

### The results receipt

Shot 12: five payout lines, evidence per finder, $704 wallet. Accounting presented as climax.

**The bar:** the reference UI is mostly invisible in-world (held devices, a physical journal, truck monitors) and theatrical in menus. Umbra inverts it: invisible menus' imagery, a spreadsheet's in-world presence. The interface is the most finished-looking system in the build — which is why it dominates every frame.

### Buttons

Hairline rectangles, tracked caps, amber when primary. Competent, consistent, and identical in voice from menu to pause to results — a design system that has never once raised its voice, in a game about screaming.

**The bar:** the reference UI is mostly invisible in-world (held devices, a physical journal, truck monitors) and theatrical in menus. Umbra inverts it: invisible menus' imagery, a spreadsheet's in-world presence. The interface is the most finished-looking system in the build — which is why it dominates every frame.

### Type

One tracked-caps sans for everything: titles, labels, prompts, receipts. Hierarchy by size and colour only. The genre's whisper and the game's shout are the same font.

**The bar:** the reference UI is mostly invisible in-world (held devices, a physical journal, truck monitors) and theatrical in menus. Umbra inverts it: invisible menus' imagery, a spreadsheet's in-world presence. The interface is the most finished-looking system in the build — which is why it dominates every frame.

## Netcode, co-op and the bots that stand in for friends

The architecture paragraph writes itself proudly: Trystero (WebRTC/Nostr) with

a dependency-free WebSocket relay fallback, host-authoritative ghost, room

handover, push-to-talk over both transports (HANDOFF.md, Architecture).

STATE.md is the corrective memoir:

- TrysteroTransport.action('umbra:msg') never subscribed onMessage: on the DEFAULT transport, P2P messages were never emitted — act/hello/input/chat/evidence all dead — while inspectors exercised the relay/fake-hub paths and stayed green. The headline transport was silent and the tests could not hear it.
- Remote crucifix never reached the host (VAL-006/AC-008 across runs); the burn-down signal was a null position; the remote spot was frozen at raise-time. Defence that only the host holds is a single-player feature wearing a co-op badge.
- Objective placement disagreed between clients (VAL-005): publish/consume race, silent local-regen fallback, per-key channel reordering. Two players were, for a wave, hunting different bones.
- The relay trusted msg.id verbatim (owner spoof in relay mode), kept same-id ghosts alive up to 110 s, never reaped pre-join sockets, and had no send backpressure until lanes added it. The fallback was the honest path and it was unauthenticated.
- ws-transport's comments lied ("pose never dropped" — it was dropped under congestion). Documentation asserted behaviour the code chose not to have.
- Voice: link failures were silent until a toast wave; the Myling's 12-metre secrecy was deafened host-side by a stripped id (VAL-044, run 50506603562) — the ghost's signature voice rule broken by the snapshot echo.
- Host handover exists (the room changes hands), but STATE.md lists the two-client playtests — lobby/ready/join, crucifix relay, placement determinism, payout split, handover — as the checklist item still to run. The co-op proof is a TODO with excellent fixtures.
- Bots fill the empty slots "so solo play works" (HANDOFF.md) — bots whose ctx stubs once made deploySalt/burnSmudge no-ops, whose lastGhostPos was never assigned (investigate mode dead), whose pills were eaten for free until a spend seam landed. The screenshot team (Morgan/Casey/Riley) is three of these, saying one sentence.

A co-op horror game whose multiplayer had to be rescued transport by transport,

and whose proof is one 19-second bot-carried night (shot 12), has not yet had

two humans frightened in the same house by this software. That event — the

product's entire reason to exist — remains, on the evidence in this repository,

unphotographed and unproven.

## Performance: the budget is real, the machine is not

- Budgets (inspect-perf): 200 draw calls, 300,000 triangles, 2 shadow casters, 5 passes, 8 ms JS, checked on 8 maps × 3 seeds — all green, all software-rendered on a hosted runner.
- Brownstone draws 235,468 of the 300,000 triangle budget at seed 20251214 — 78% spent before the candle pool attaches its 8 reserved lights.
- Sunny Meadows carries 37 lights before culling; the culling drops 22. The budget works because the culler works; the places are lit like operating theatres and culled like suspects.
- The only real-GPU measurement in the repository: 40 fps, 25 ms/frame, at 0.45 render scale, on an earlier build (HANDOFF.md). Against an Intel HD 4000 baseline and a 60 fps target, that is not a result; it is a rumour with decimals.
- Every other number "comes from software rendering on a hosted runner, which is not the game" (HANDOFF.md's own sentence — the most honest line in the docs).
- The adaptive governor (inspect-governor) steps scale 1 → 0.85 → 0.4 and is pinned against oscillation; its visible effect in evidence is the menu toast lowering resolution before play (shot 01). The governor's success is measured in how gracefully the game becomes blurry.
- Shadow policy: per-frame shadows kept because "flashlight rides camera" (inspect-perf); the ghost casts none. The budget's 2 casters is a discipline the torch makes expensive and the monster makes free.
- The house baseline (HD 4000) has not been run. The dev laptop (2-core i5, no GPU) cannot run it either — by policy, correctly. So the target machine exists only as a sentence in AGENTS.md, and the game's frame rate on it is unknown by construction.

Performance is the repo's most-instrumented disappointment: eight maps, three

seeds, candle pools, composer chains, governor traces — and one stale 40 fps

at 0.45× from an older build as the sole contact with a player's GPU.

## Process: the verification machine and the game it cannot see

- src/main.ts is 5,966 lines: session, equipment contexts (twice scratch-shaped), bots, voice, ghost avatar, doors, payout wiring, UI glue. One file is the integration surface for the entire game; STATE.md's slice plan puts "main.ts ALL" in slice 5 — a confession that the file cannot be sliced further.
- eslint today: 0 errors, 19 warnings (unused imports/vars across behaviour.ts, generator.ts, main.ts, session.ts, inspect-*.ts — including 'reliableEvidence' and 'speakingIds' unused in main itself). The lint floor is clean; the dead names remain.
- CI history is a metronome of 40–60 minute reds: run 49894438081 (VAL-005/006/008), 50207788314 (VAL-005/006), 50353154407 (VAL-005 regression + VAL-006), 50451836586, 50488476920, 50506603562 (VAL-044 only) — seven-plus full-price runs to learn what one screenshot (04) says for free.
- Validator ceilings are declared in units that shame the word "test": VAL-005 at 24,000 s (6.7 hours), VAL-006 at 18,000 s, a harness cap of 7 hours (STATE.md). The gate's declared ceilings sum to 74,700 s (HANDOFF.md). A suite that must be allowed seven hours is not a safety net; it is a second job.
- retries: 0 with flake-prone geometry probes (pause-menu intercept, witnessed-tell sampling at 16 ms on a 1 fps runner) — the strictness is principled and the flake budget is spent on click interception.
- The dirty-tree episode (73 modified files + 9 untracked, unreviewed, including an un-restored mutation in career.ts this session had to repair) is the process's own verdict on itself: STATE.md's first risk line warns a blind commit "would repeat the previous worker's failure mode". The army of lanes (10 active, 0 ghosts, DB-counted per MASTER-PROMPT.md) produces volume faster than one coordinator can review, and the review bandwidth — the docs admit — is the bottleneck.
- 31 inspectors, 44 validators, 50 criteria, a Gravitas gate that binds evidence to digests: the proof apparatus is genuinely sophisticated. It has also proven, at length, that slug-ghost exhibits pasteurised numbers. The apparatus measures what is measurable; the unmeasurable — dread, beauty, the second player's heartbeat — has no validator, and so it has no owner.
- Text layer: 456+ keys across 17 modules, every string owned — and ~30 hardcoded strings bypassing it in main.ts historically, a torch sentence in the howto contradicting the code (torch drains MORE) in three places. The words are governed; the meaning shipped inverted until lanes caught it.

The process is not lazy; it is mis-aimed. Ten lanes can count session ghosts in

a database to the minute and still ship a ghost that looks like "^ ^". The

critique of process is therefore simple: the project optimises the provable

because the provable is what its gate can see, and the player sees the rest.

## The tree, file by file

Every TypeScript file under src/, largest first, with the indictment its

directory inherits. Line count is a smell metric, not a quality metric —

but a 5,729-line main.ts is both.

### src/main.ts — 5,966 lines

**Size verdict: god-file territory.** A file this large cannot be reviewed in one sitting, which is why this repository's lanes keep re-opening it and finding mutations inside.

The god file: 5,729 lines. Session startup, equipment contexts, bot loop, voice wiring, ghost avatar, doors, shop callbacks, payout application, HUD glue. Every slice plan ends with "main.ts ALL". The file is the integration risk, the review bottleneck and the reason one coordinator's bandwidth caps ten lanes. Its unused names (reliableEvidence, speakingIds) are lint warnings; its size is the architecture.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/level/props.ts — 3,900 lines

**Size verdict: god-file territory.** A file this large cannot be reviewed in one sitting, which is why this repository's lanes keep re-opening it and finding mutations inside.

BSP generator, nav grid, rooms, props, doors. 43 furniture archetypes, 61 layouts in prose (HANDOFF.md); in frames: beige boxes, dropped placements, a floor plan of rectangles, doors that do not collide. The generator is prolific and the house is empty.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/audio/synthesis.ts — 2,702 lines

**Size verdict: god-file territory.** A file this large cannot be reviewed in one sitting, which is why this repository's lanes keep re-opening it and finding mutations inside.

Engine, synthesis, spatialisation, footsteps, ghost voices. Procedural-first because the manifest ships no audio; the director's loops died by regex once. The most important sense in horror, implemented as oscillators and comments about walls muffling sound.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/ghosts/controller.ts — 2,474 lines

**Size verdict: god-file territory.** A file this large cannot be reviewed in one sitting, which is why this repository's lanes keep re-opening it and finding mutations inside.

The monster's brain: evidence, behaviours, tells, LOS, controller. Five roster rules caught contradicting their descriptions (Revenant, Goryo, Yokai, Gallu, Yurei leak) and an XZ-only line-of-sight that suspected always-false indoors. The brain is the most-lane-worked room in the house and the slug is still a slug.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/ui/ui.ts — 2,075 lines

**Size verdict: god-file territory.** A file this large cannot be reviewed in one sitting, which is why this repository's lanes keep re-opening it and finding mutations inside.

Screens and HUD. The most complete-looking layer and the one that dominates every screenshot: toolbelt abbreviations, spreadsheet journal, receipt results. The UI works everywhere because it is where the game actually lives.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/level/generator.ts — 1,299 lines

**Size verdict: heavy.** Reviewable only in slices; the slice plans in STATE.md treat files like this as integration surfaces.

BSP generator, nav grid, rooms, props, doors. 43 furniture archetypes, 61 layouts in prose (HANDOFF.md); in frames: beige boxes, dropped placements, a floor plan of rectangles, doors that do not collide. The generator is prolific and the house is empty.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/level/rooms.ts — 1,268 lines

**Size verdict: heavy.** Reviewable only in slices; the slice plans in STATE.md treat files like this as integration surfaces.

BSP generator, nav grid, rooms, props, doors. 43 furniture archetypes, 61 layouts in prose (HANDOFF.md); in frames: beige boxes, dropped placements, a floor plan of rectangles, doors that do not collide. The generator is prolific and the house is empty.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/render/renderer.ts — 1,266 lines

**Size verdict: heavy.** Reviewable only in slices; the slice plans in STATE.md treat files like this as integration surfaces.

The renderer is the game's face and HANDOFF.md's architecture table reads like a render-site tour (ACES, SSAO, bloom, grade on sanity). The screenshots show what the tour produces: a hard torch disc, blown pendant flare (shot 09), muddy ceilings (shot 04) and a sanity-reactive grade whose effects are invisible in the plate photographs. Post-processing as alibi.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/equipment/system.ts — 1,204 lines

**Size verdict: heavy.** Reviewable only in slices; the slice plans in STATE.md treat files like this as integration surfaces.

The thirteen tools. Spend-ordering pinned this session (inspect-perf), pill gating patched tier-blind, loops regex-killed once. The tools' contexts migrated to reused scratch objects — allocation hygiene for devices whose viewmodels do not exist.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/session.ts — 1,166 lines

**Size verdict: heavy.** Reviewable only in slices; the slice plans in STATE.md treat files like this as integration surfaces.

Supporting module. Its sins are inherited from its layer; see that layer's entry.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/audio/ambience.ts — 1,072 lines

**Size verdict: heavy.** Reviewable only in slices; the slice plans in STATE.md treat files like this as integration surfaces.

Engine, synthesis, spatialisation, footsteps, ghost voices. Procedural-first because the manifest ships no audio; the director's loops died by regex once. The most important sense in horror, implemented as oscillators and comments about walls muffling sound.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/bot/behaviour.ts — 931 lines

**Size verdict: heavy.** Reviewable only in slices; the slice plans in STATE.md treat files like this as integration surfaces.

AI investigators. One sentence, three bots (shot 07); dead investigate mode, free pills, no-op ctx stubs in their history (STATE.md). The bots are the co-op's understudies and the understudy has memorised one line.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/level/doors.ts — 906 lines

**Size verdict: heavy.** Reviewable only in slices; the slice plans in STATE.md treat files like this as integration surfaces.

BSP generator, nav grid, rooms, props, doors. 43 furniture archetypes, 61 layouts in prose (HANDOFF.md); in frames: beige boxes, dropped placements, a floor plan of rectangles, doors that do not collide. The generator is prolific and the house is empty.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/net/voice.ts — 871 lines

**Size verdict: heavy.** Reviewable only in slices; the slice plans in STATE.md treat files like this as integration surfaces.

Transports, protocol, room ledger, voice. The directory of the silent default transport, the spoofable relay id, the lying pose comment, and the fix waves that followed (self-change migration, peer-link toasts). Every line here was once believed by a greener test than the one that caught it.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/net/ws-transport.ts — 809 lines

**Size verdict: heavy.** Reviewable only in slices; the slice plans in STATE.md treat files like this as integration surfaces.

Transports, protocol, room ledger, voice. The directory of the silent default transport, the spoofable relay id, the lying pose comment, and the fix waves that followed (self-change migration, peer-link toasts). Every line here was once believed by a greener test than the one that caught it.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/net/trystero-transport.ts — 792 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

Transports, protocol, room ledger, voice. The directory of the silent default transport, the spoofable relay id, the lying pose comment, and the fix waves that followed (self-change migration, peer-link toasts). Every line here was once believed by a greener test than the one that caught it.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/contracts/finishing.ts — 767 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

Contract generator and its proofs. Proofs were caught tautological ("paid proof: same call twice", "hauntable hardcoded true", STATE.md) and rebuilt. A generator whose proofs needed anti-cheat is a generator that offered unfinishable nights (the dayan photo contract, eb47da8).

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/player/ghost-avatar.ts — 741 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

Investigator controller and avatars; the ghost avatar. inspect-player measures landing and corpse rest. The carried-item hand mesh was proven a duplicate and deleted — the player's own hands are not in this game's evidence set.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/ghosts/behaviours.ts — 736 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

The monster's brain: evidence, behaviours, tells, LOS, controller. Five roster rules caught contradicting their descriptions (Revenant, Goryo, Yokai, Gallu, Yurei leak) and an XZ-only line-of-sight that suspected always-false indoors. The brain is the most-lane-worked room in the house and the slug is still a slug.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/audio/engine.ts — 730 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

Engine, synthesis, spatialisation, footsteps, ghost voices. Procedural-first because the manifest ships no audio; the director's loops died by regex once. The most important sense in horror, implemented as oscillators and comments about walls muffling sound.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/economy/economy.ts — 729 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

Wallet, career, upgrades. The career lifetime counters did not count until this session restored a mutated accumulator (7 checks red). Money systems are the repo's most-tested surface; the night they pay for lasted 19 seconds in evidence.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/ghosts/rules.ts — 675 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

The monster's brain: evidence, behaviours, tells, LOS, controller. Five roster rules caught contradicting their descriptions (Revenant, Goryo, Yokai, Gallu, Yurei leak) and an XZ-only line-of-sight that suspected always-false indoors. The brain is the most-lane-worked room in the house and the slug is still a slug.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/data/maps.ts — 666 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

30 ghosts, 14 evidence, 8 maps, wiki numbers transcribed. The data is the best-sourced layer in the repo (mechanics.md references) and the least rendered: descriptions are promises the meshes never signed.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/level/materials.ts — 637 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

BSP generator, nav grid, rooms, props, doors. 43 furniture archetypes, 61 layouts in prose (HANDOFF.md); in frames: beige boxes, dropped placements, a floor plan of rectangles, doors that do not collide. The generator is prolific and the house is empty.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/voice/controller.ts — 620 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

Push-to-talk controller. Link failures were silent until this session's toast wave; the Myling's range broke host-side in run 50506603562. Voice — co-op's bloodstream — proved by inspectors, heard by no evidence frame.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/level/navgrid.ts — 619 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

BSP generator, nav grid, rooms, props, doors. 43 furniture archetypes, 61 layouts in prose (HANDOFF.md); in frames: beige boxes, dropped placements, a floor plan of rectangles, doors that do not collide. The generator is prolific and the house is empty.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/data/ghosts.ts — 573 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

30 ghosts, 14 evidence, 8 maps, wiki numbers transcribed. The data is the best-sourced layer in the repo (mechanics.md references) and the least rendered: descriptions are promises the meshes never signed.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/objectives/system.ts — 572 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

Seven contract kinds by seven finish rules. The bone's placement raced between clients; the proofs needed real controllers. The objectives are the loop's spice; their evidence is a squiggle in a crate (shot 06).

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/audio-director/events.ts — 560 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

Supporting module. Its sins are inherited from its layer; see that layer's entry.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/ui/map.ts — 530 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

Screens and HUD. The most complete-looking layer and the one that dominates every screenshot: toolbelt abbreviations, spreadsheet journal, receipt results. The UI works everywhere because it is where the game actually lives.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/economy/career.ts — 526 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

Wallet, career, upgrades. The career lifetime counters did not count until this session restored a mutated accumulator (7 checks red). Money systems are the repo's most-tested surface; the night they pay for lasted 19 seconds in evidence.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/audio-director/director.ts — 514 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

Supporting module. Its sins are inherited from its layer; see that layer's entry.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/audio/ghost-voices.ts — 511 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

Engine, synthesis, spatialisation, footsteps, ghost voices. Procedural-first because the manifest ships no audio; the director's loops died by regex once. The most important sense in horror, implemented as oscillators and comments about walls muffling sound.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/contracts/generator.ts — 496 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

Contract generator and its proofs. Proofs were caught tautological ("paid proof: same call twice", "hauntable hardcoded true", STATE.md) and rebuilt. A generator whose proofs needed anti-cheat is a generator that offered unfinishable nights (the dayan photo contract, eb47da8).

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/objectives/meshes.ts — 491 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

Seven contract kinds by seven finish rules. The bone's placement raced between clients; the proofs needed real controllers. The objectives are the loop's spice; their evidence is a squiggle in a crate (shot 06).

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/rules/difficulty.ts — 463 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

Tier table, challenge rules, payout. The tier "did not travel" historically — every contract played medium while the lobby said otherwise (HANDOFF.md). One table now; the table's honesty is younger than the screenshots that condemn it.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/ghosts/util.ts — 439 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

The monster's brain: evidence, behaviours, tells, LOS, controller. Five roster rules caught contradicting their descriptions (Revenant, Goryo, Yokai, Gallu, Yurei leak) and an XZ-only line-of-sight that suspected always-false indoors. The brain is the most-lane-worked room in the house and the slug is still a slug.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/player/controller.ts — 425 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

Investigator controller and avatars; the ghost avatar. inspect-player measures landing and corpse rest. The carried-item hand mesh was proven a duplicate and deleted — the player's own hands are not in this game's evidence set.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/economy/upgrades.ts — 377 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

Wallet, career, upgrades. The career lifetime counters did not count until this session restored a mutated accumulator (7 checks red). Money systems are the repo's most-tested surface; the night they pay for lasted 19 seconds in evidence.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/net/protocol.ts — 373 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

Transports, protocol, room ledger, voice. The directory of the silent default transport, the spoofable relay id, the lying pose comment, and the fix waves that followed (self-change migration, peer-link toasts). Every line here was once believed by a greener test than the one that caught it.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/audio/spatial.ts — 369 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

Engine, synthesis, spatialisation, footsteps, ghost voices. Procedural-first because the manifest ships no audio; the director's loops died by regex once. The most important sense in horror, implemented as oscillators and comments about walls muffling sound.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/equipment/upgrades.ts — 364 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

The thirteen tools. Spend-ordering pinned this session (inspect-perf), pill gating patched tier-blind, loops regex-killed once. The tools' contexts migrated to reused scratch objects — allocation hygiene for devices whose viewmodels do not exist.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/ghosts/evidence.ts — 350 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

The monster's brain: evidence, behaviours, tells, LOS, controller. Five roster rules caught contradicting their descriptions (Revenant, Goryo, Yokai, Gallu, Yurei leak) and an XZ-only line-of-sight that suspected always-false indoors. The brain is the most-lane-worked room in the house and the slug is still a slug.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/physics/world.ts — 350 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

Rapier world, character controller, occlusion tests. The controller inspector covers landing, crouch capsule, corpse rest; STATE.md records vertical motion bypassing the sweep and the sinking-corpse teleport loop. Physics is the layer where "the house" should push back; the doors are visual-only by ruling, so the house pushes back only in the floors.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/audio-director/loops.ts — 332 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

Supporting module. Its sins are inherited from its layer; see that layer's entry.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/ghosts/tells.ts — 323 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

The monster's brain: evidence, behaviours, tells, LOS, controller. Five roster rules caught contradicting their descriptions (Revenant, Goryo, Yokai, Gallu, Yurei leak) and an XZ-only line-of-sight that suspected always-false indoors. The brain is the most-lane-worked room in the house and the slug is still a slug.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/props/candle.ts — 307 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

Ball, doll, candle, thrown things. Shot 06's crate and shot 06's stray ball are the photography. The ghost throws objects that fly, land and stay (HANDOFF.md) — the one piece of slapstick the house performs, at toy fidelity.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/player/avatar.ts — 299 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

Investigator controller and avatars; the ghost avatar. inspect-player measures landing and corpse rest. The carried-item hand mesh was proven a duplicate and deleted — the player's own hands are not in this game's evidence set.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/level/types.ts — 289 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

BSP generator, nav grid, rooms, props, doors. 43 furniture archetypes, 61 layouts in prose (HANDOFF.md); in frames: beige boxes, dropped placements, a floor plan of rectangles, doors that do not collide. The generator is prolific and the house is empty.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/objectives/rules.ts — 289 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

Seven contract kinds by seven finish rules. The bone's placement raced between clients; the proofs needed real controllers. The objectives are the loop's spice; their evidence is a squiggle in a crate (shot 06).

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/rules/reward.ts — 281 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

Tier table, challenge rules, payout. The tier "did not travel" historically — every contract played medium while the lobby said otherwise (HANDOFF.md). One table now; the table's honesty is younger than the screenshots that condemn it.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/props/doll.ts — 278 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

Ball, doll, candle, thrown things. Shot 06's crate and shot 06's stray ball are the photography. The ghost throws objects that fly, land and stay (HANDOFF.md) — the one piece of slapstick the house performs, at toy fidelity.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/deduction.ts — 257 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

Supporting module. Its sins are inherited from its layer; see that layer's entry.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/render/perf/lights.ts — 252 lines

**Size verdict: ordinary.** Large enough to hide a wrong sentence, small enough that nobody has.

The renderer is the game's face and HANDOFF.md's architecture table reads like a render-site tour (ACES, SSAO, bloom, grade on sanity). The screenshots show what the tour produces: a hard torch disc, blown pendant flare (shot 09), muddy ceilings (shot 04) and a sanity-reactive grade whose effects are invisible in the plate photographs. Post-processing as alibi.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/objectives/item.ts — 250 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

Seven contract kinds by seven finish rules. The bone's placement raced between clients; the proofs needed real controllers. The objectives are the loop's spice; their evidence is a squiggle in a crate (shot 06).

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/render/perf/scene.ts — 249 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

The renderer is the game's face and HANDOFF.md's architecture table reads like a render-site tour (ACES, SSAO, bloom, grade on sanity). The screenshots show what the tour produces: a hard torch disc, blown pendant flare (shot 09), muddy ceilings (shot 04) and a sanity-reactive grade whose effects are invisible in the plate photographs. Post-processing as alibi.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/props/thrown.ts — 244 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

Ball, doll, candle, thrown things. Shot 06's crate and shot 06's stray ball are the photography. The ghost throws objects that fly, land and stay (HANDOFF.md) — the one piece of slapstick the house performs, at toy fidelity.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/rules/wiring.ts — 224 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

Tier table, challenge rules, payout. The tier "did not travel" historically — every contract played medium while the lobby said otherwise (HANDOFF.md). One table now; the table's honesty is younger than the screenshots that condemn it.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/data/schema.ts — 222 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

30 ghosts, 14 evidence, 8 maps, wiki numbers transcribed. The data is the best-sourced layer in the repo (mechanics.md references) and the least rendered: descriptions are promises the meshes never signed.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/audio-director/mix.ts — 218 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

Supporting module. Its sins are inherited from its layer; see that layer's entry.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/core/types.ts — 213 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

Types, config, maths, seeded RNG. Small, shared, load-bearing — and duplicated byte-identical into src/audio/rng (STATE.md). Even the foundations have a photocopy.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/match.ts — 205 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

Supporting module. Its sins are inherited from its layer; see that layer's entry.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/ghosts/types.ts — 204 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

The monster's brain: evidence, behaviours, tells, LOS, controller. Five roster rules caught contradicting their descriptions (Revenant, Goryo, Yokai, Gallu, Yurei leak) and an XZ-only line-of-sight that suspected always-false indoors. The brain is the most-lane-worked room in the house and the slug is still a slug.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/economy/wallet-storage.ts — 202 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

Wallet, career, upgrades. The career lifetime counters did not count until this session restored a mutated accumulator (7 checks red). Money systems are the repo's most-tested surface; the night they pay for lasted 19 seconds in evidence.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/input.ts — 199 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

Supporting module. Its sins are inherited from its layer; see that layer's entry.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/render/perf/adapt.ts — 193 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

The renderer is the game's face and HANDOFF.md's architecture table reads like a render-site tour (ACES, SSAO, bloom, grade on sanity). The screenshots show what the tour produces: a hard torch disc, blown pendant flare (shot 09), muddy ceilings (shot 04) and a sanity-reactive grade whose effects are invisible in the plate photographs. Post-processing as alibi.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/ghosts/presence.ts — 192 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

The monster's brain: evidence, behaviours, tells, LOS, controller. Five roster rules caught contradicting their descriptions (Revenant, Goryo, Yokai, Gallu, Yurei leak) and an XZ-only line-of-sight that suspected always-false indoors. The brain is the most-lane-worked room in the house and the slug is still a slug.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/render/perf/budget.ts — 184 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

The renderer is the game's face and HANDOFF.md's architecture table reads like a render-site tour (ACES, SSAO, bloom, grade on sanity). The screenshots show what the tour produces: a hard torch disc, blown pendant flare (shot 09), muddy ceilings (shot 04) and a sanity-reactive grade whose effects are invisible in the plate photographs. Post-processing as alibi.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/data/equipment.ts — 170 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

30 ghosts, 14 evidence, 8 maps, wiki numbers transcribed. The data is the best-sourced layer in the repo (mechanics.md references) and the least rendered: descriptions are promises the meshes never signed.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/contracts/readings.ts — 169 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

Contract generator and its proofs. Proofs were caught tautological ("paid proof: same call twice", "hauntable hardcoded true", STATE.md) and rebuilt. A generator whose proofs needed anti-cheat is a generator that offered unfinishable nights (the dayan photo contract, eb47da8).

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/props/common.ts — 168 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

Ball, doll, candle, thrown things. Shot 06's crate and shot 06's stray ball are the photography. The ghost throws objects that fly, land and stay (HANDOFF.md) — the one piece of slapstick the house performs, at toy fidelity.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/render/perf/measure.ts — 163 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

The renderer is the game's face and HANDOFF.md's architecture table reads like a render-site tour (ACES, SSAO, bloom, grade on sanity). The screenshots show what the tour produces: a hard torch disc, blown pendant flare (shot 09), muddy ceilings (shot 04) and a sanity-reactive grade whose effects are invisible in the plate photographs. Post-processing as alibi.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/text/tools.ts — 160 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

456+ keys, 17 modules, one source for every word. And historically ~30 hardcoded strings in main.ts plus a torch sentence inverted in three places. Governance of wording, not of meaning.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/equipment/types.ts — 158 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

The thirteen tools. Spend-ordering pinned this session (inspect-perf), pill gating patched tier-blind, loops regex-killed once. The tools' contexts migrated to reused scratch objects — allocation hygiene for devices whose viewmodels do not exist.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/text/howto.ts — 150 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

456+ keys, 17 modules, one source for every word. And historically ~30 hardcoded strings in main.ts plus a torch sentence inverted in three places. Governance of wording, not of meaning.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/contracts/types.ts — 135 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

Contract generator and its proofs. Proofs were caught tautological ("paid proof: same call twice", "hauntable hardcoded true", STATE.md) and rebuilt. A generator whose proofs needed anti-cheat is a generator that offered unfinishable nights (the dayan photo contract, eb47da8).

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/rules/challenge.ts — 135 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

Tier table, challenge rules, payout. The tier "did not travel" historically — every contract played medium while the lobby said otherwise (HANDOFF.md). One table now; the table's honesty is younger than the screenshots that condemn it.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/render/postfx.ts — 135 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

The renderer is the game's face and HANDOFF.md's architecture table reads like a render-site tour (ACES, SSAO, bloom, grade on sanity). The screenshots show what the tour produces: a hard torch disc, blown pendant flare (shot 09), muddy ceilings (shot 04) and a sanity-reactive grade whose effects are invisible in the plate photographs. Post-processing as alibi.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/audio/index.ts — 132 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

Engine, synthesis, spatialisation, footsteps, ghost voices. Procedural-first because the manifest ships no audio; the director's loops died by regex once. The most important sense in horror, implemented as oscillators and comments about walls muffling sound.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/text/hud.ts — 131 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

456+ keys, 17 modules, one source for every word. And historically ~30 hardcoded strings in main.ts plus a torch sentence inverted in three places. Governance of wording, not of meaning.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/data/evidence.ts — 128 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

30 ghosts, 14 evidence, 8 maps, wiki numbers transcribed. The data is the best-sourced layer in the repo (mechanics.md references) and the least rendered: descriptions are promises the meshes never signed.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/bot/bot.ts — 125 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

AI investigators. One sentence, three bots (shot 07); dead investigate mode, free pills, no-op ctx stubs in their history (STATE.md). The bots are the co-op's understudies and the understudy has memorised one line.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/sanity.ts — 124 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

Supporting module. Its sins are inherited from its layer; see that layer's entry.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/text/results.ts — 122 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

456+ keys, 17 modules, one source for every word. And historically ~30 hardcoded strings in main.ts plus a torch sentence inverted in three places. Governance of wording, not of meaning.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/props/ball.ts — 111 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

Ball, doll, candle, thrown things. Shot 06's crate and shot 06's stray ball are the photography. The ghost throws objects that fly, land and stay (HANDOFF.md) — the one piece of slapstick the house performs, at toy fidelity.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/text/index.ts — 108 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

456+ keys, 17 modules, one source for every word. And historically ~30 hardcoded strings in main.ts plus a torch sentence inverted in three places. Governance of wording, not of meaning.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/core/config.ts — 106 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

Types, config, maths, seeded RNG. Small, shared, load-bearing — and duplicated byte-identical into src/audio/rng (STATE.md). Even the foundations have a photocopy.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/ghosts/building.ts — 106 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

The monster's brain: evidence, behaviours, tells, LOS, controller. Five roster rules caught contradicting their descriptions (Revenant, Goryo, Yokai, Gallu, Yurei leak) and an XZ-only line-of-sight that suspected always-false indoors. The brain is the most-lane-worked room in the house and the slug is still a slug.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/text/menu.ts — 106 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

456+ keys, 17 modules, one source for every word. And historically ~30 hardcoded strings in main.ts plus a torch sentence inverted in three places. Governance of wording, not of meaning.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/audio/footsteps.ts — 104 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

Engine, synthesis, spatialisation, footsteps, ghost voices. Procedural-first because the manifest ships no audio; the director's loops died by regex once. The most important sense in horror, implemented as oscillators and comments about walls muffling sound.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/net/room.ts — 104 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

Transports, protocol, room ledger, voice. The directory of the silent default transport, the spoofable relay id, the lying pose comment, and the fix waves that followed (self-change migration, peer-link toasts). Every line here was once believed by a greener test than the one that caught it.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/data/lore.ts — 91 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

30 ghosts, 14 evidence, 8 maps, wiki numbers transcribed. The data is the best-sourced layer in the repo (mechanics.md references) and the least rendered: descriptions are promises the meshes never signed.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/text/career.ts — 82 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

456+ keys, 17 modules, one source for every word. And historically ~30 hardcoded strings in main.ts plus a torch sentence inverted in three places. Governance of wording, not of meaning.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/rules/tier.ts — 79 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

Tier table, challenge rules, payout. The tier "did not travel" historically — every contract played medium while the lobby said otherwise (HANDOFF.md). One table now; the table's honesty is younger than the screenshots that condemn it.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/text/toasts.ts — 77 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

456+ keys, 17 modules, one source for every word. And historically ~30 hardcoded strings in main.ts plus a torch sentence inverted in three places. Governance of wording, not of meaning.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/audio-director/voices.ts — 71 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

Supporting module. Its sins are inherited from its layer; see that layer's entry.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/audio/rng.ts — 68 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

Engine, synthesis, spatialisation, footsteps, ghost voices. Procedural-first because the manifest ships no audio; the director's loops died by regex once. The most important sense in horror, implemented as oscillators and comments about walls muffling sound.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/render/perf/overlay.ts — 67 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

The renderer is the game's face and HANDOFF.md's architecture table reads like a render-site tour (ACES, SSAO, bloom, grade on sanity). The screenshots show what the tour produces: a hard torch disc, blown pendant flare (shot 09), muddy ceilings (shot 04) and a sanity-reactive grade whose effects are invisible in the plate photographs. Post-processing as alibi.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/text/lobby.ts — 64 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

456+ keys, 17 modules, one source for every word. And historically ~30 hardcoded strings in main.ts plus a torch sentence inverted in three places. Governance of wording, not of meaning.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/ghosts/index.ts — 60 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

The monster's brain: evidence, behaviours, tells, LOS, controller. Five roster rules caught contradicting their descriptions (Revenant, Goryo, Yokai, Gallu, Yurei leak) and an XZ-only line-of-sight that suspected always-false indoors. The brain is the most-lane-worked room in the house and the slug is still a slug.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/economy/index.ts — 55 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

Wallet, career, upgrades. The career lifetime counters did not count until this session restored a mutated accumulator (7 checks red). Money systems are the repo's most-tested surface; the night they pay for lasted 19 seconds in evidence.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/props/manifest.ts — 53 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

Ball, doll, candle, thrown things. Shot 06's crate and shot 06's stray ball are the photography. The ghost throws objects that fly, land and stay (HANDOFF.md) — the one piece of slapstick the house performs, at toy fidelity.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/core/rng.ts — 52 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

Types, config, maths, seeded RNG. Small, shared, load-bearing — and duplicated byte-identical into src/audio/rng (STATE.md). Even the foundations have a photocopy.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/contracts/index.ts — 50 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

Contract generator and its proofs. Proofs were caught tautological ("paid proof: same call twice", "hauntable hardcoded true", STATE.md) and rebuilt. A generator whose proofs needed anti-cheat is a generator that offered unfinishable nights (the dayan photo contract, eb47da8).

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/rules/index.ts — 48 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

Tier table, challenge rules, payout. The tier "did not travel" historically — every contract played medium while the lobby said otherwise (HANDOFF.md). One table now; the table's honesty is younger than the screenshots that condemn it.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/text/shop.ts — 48 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

456+ keys, 17 modules, one source for every word. And historically ~30 hardcoded strings in main.ts plus a torch sentence inverted in three places. Governance of wording, not of meaning.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/text/journal.ts — 45 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

456+ keys, 17 modules, one source for every word. And historically ~30 hardcoded strings in main.ts plus a torch sentence inverted in three places. Governance of wording, not of meaning.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/text/pause.ts — 45 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

456+ keys, 17 modules, one source for every word. And historically ~30 hardcoded strings in main.ts plus a torch sentence inverted in three places. Governance of wording, not of meaning.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/text/evidence.ts — 40 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

456+ keys, 17 modules, one source for every word. And historically ~30 hardcoded strings in main.ts plus a torch sentence inverted in three places. Governance of wording, not of meaning.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/text/objectives.ts — 40 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

456+ keys, 17 modules, one source for every word. And historically ~30 hardcoded strings in main.ts plus a torch sentence inverted in three places. Governance of wording, not of meaning.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/objectives/index.ts — 36 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

Seven contract kinds by seven finish rules. The bone's placement raced between clients; the proofs needed real controllers. The objectives are the loop's spice; their evidence is a squiggle in a crate (shot 06).

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/render/perf/index.ts — 32 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

The renderer is the game's face and HANDOFF.md's architecture table reads like a render-site tour (ACES, SSAO, bloom, grade on sanity). The screenshots show what the tour produces: a hard torch disc, blown pendant flare (shot 09), muddy ceilings (shot 04) and a sanity-reactive grade whose effects are invisible in the plate photographs. Post-processing as alibi.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/core/math.ts — 27 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

Types, config, maths, seeded RNG. Small, shared, load-bearing — and duplicated byte-identical into src/audio/rng (STATE.md). Even the foundations have a photocopy.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/level/index.ts — 26 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

BSP generator, nav grid, rooms, props, doors. 43 furniture archetypes, 61 layouts in prose (HANDOFF.md); in frames: beige boxes, dropped placements, a floor plan of rectangles, doors that do not collide. The generator is prolific and the house is empty.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/text/map.ts — 26 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

456+ keys, 17 modules, one source for every word. And historically ~30 hardcoded strings in main.ts plus a torch sentence inverted in three places. Governance of wording, not of meaning.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/text/common.ts — 25 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

456+ keys, 17 modules, one source for every word. And historically ~30 hardcoded strings in main.ts plus a torch sentence inverted in three places. Governance of wording, not of meaning.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/text/loading.ts — 23 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

456+ keys, 17 modules, one source for every word. And historically ~30 hardcoded strings in main.ts plus a torch sentence inverted in three places. Governance of wording, not of meaning.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/equipment/index.ts — 22 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

The thirteen tools. Spend-ordering pinned this session (inspect-perf), pill gating patched tier-blind, loops regex-killed once. The tools' contexts migrated to reused scratch objects — allocation hygiene for devices whose viewmodels do not exist.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/audio-director/index.ts — 21 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

Supporting module. Its sins are inherited from its layer; see that layer's entry.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/props/index.ts — 18 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

Ball, doll, candle, thrown things. Shot 06's crate and shot 06's stray ball are the photography. The ghost throws objects that fly, land and stay (HANDOFF.md) — the one piece of slapstick the house performs, at toy fidelity.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/text/reward.ts — 18 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

456+ keys, 17 modules, one source for every word. And historically ~30 hardcoded strings in main.ts plus a torch sentence inverted in three places. Governance of wording, not of meaning.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/data/index.ts — 16 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

30 ghosts, 14 evidence, 8 maps, wiki numbers transcribed. The data is the best-sourced layer in the repo (mechanics.md references) and the least rendered: descriptions are promises the meshes never signed.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/bot/index.ts — 8 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

AI investigators. One sentence, three bots (shot 07); dead investigate mode, free pills, no-op ctx stubs in their history (STATE.md). The bots are the co-op's understudies and the understudy has memorised one line.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

### src/game/voice/index.ts — 7 lines

**Size verdict: small.** The defects here, if any, are inherited from the layer's design, not from sprawl.

Push-to-talk controller. Link failures were silent until this session's toast wave; the Myling's range broke host-side in run 50506603562. Voice — co-op's bloodstream — proved by inspectors, heard by no evidence frame.

In the AAA reference this file's job is done by a specialist team with a named owner and a reviewable diff. Here it is one of 124 files owned by whoever the lane schedule assigned, verified by inspectors that measure its behaviour and cannot measure its taste.

## What "done" would have to mean (the ship-blockers)

- The ghost, photographed, distinguishable per roster entry at a glance — silhouettes, not a tint. Until shot 09's slug is replaced, the game has no monster and therefore no product.
- Darkness that is dark: torch-off must be black (shot 08 fixed), the torch a beam with falloff and dust, rooms dressed beyond bookshelf boxes and crates.
- Recorded audio shipped in the manifest and mixed: voices, spirit box, EMF, footsteps per surface — the catalogue made audible on a player's laptop.
- Two humans, one house, CI-leg proof with the real player path: lobby, ready, voice, crucifix relay, placement agreement, death, payout — the STATE.md item-5 checklist, green.
- A real-GPU frame measurement on the HD 4000 baseline (or an honest re-baseline the owner signs), replacing the stale 40 fps @ 0.45× rumour.
- The verdict's social beat: a vote/name moment and a debrief players can feel, replacing a 19-second bot-carried receipt.
- main.ts dismembered into owned modules with per-file reviewers — or an admission, recorded, that the god file is the architecture and its review cost is the schedule.

None of these is a vibe. Each is a photograph, a recording, a CI run or a

measurement that either exists or does not. Today, on the evidence above,

none of them exists. That is the distance between this build and the goal

restated in AGENTS.md: the #1 browser horror game, AAA quality, earning

$1,000/month, on $0, for Intel HD 4000 laptops. The goal is not

unreasonable. The current distance to it is simply total, and this document

will keep saying so, volume by volume, until the pictures change.

## Appendix — evidence index

- CI screenshots: run 50506603562 `screenshots` artifact (01–12), read 2026-12-21.
- CI screenshots (current): run 50683559856 `screenshots` artifact (01–12), read 2026-12-23, judged in Volume 2 below.
- Gate history: STATE.md evidence tables (runs 49894438081, 50207788314, 50278336228,
- 50287288483, 50353154407, 50506603562, 50683559856); 50683559856 verdict extracted
- from its e2e-artifacts artifact and job logs (VAL-005/006/042/044 FAIL, shots FAIL).
- Docs: docs/HANDOFF.md (known gaps, architecture), AGENTS.md (bar, compute policy),
- MASTER-PROMPT.md (operating model), STATE.md (waves 1–94, defect census).
- Data: src/game/data/ghosts.ts (30 ghosts), maps.ts (8 maps, 53 room archetypes),
- evidence.ts (14 types), equipment.ts prices via shot 03.
- Measured: inspect-perf budgets and per-map rows; inspect-career lifetime checks;
- eslint 0 errors / 19 warnings on this tree; tsc 0; prettier clean.
- Contract: .gravitas/contracts/core-systems.json — 50 acceptance criteria, 44 validators.
- Scale: 124 src files, 54,300 lines.

— End of Volume 1.

---

# VOLUME 2 — THE RUN THAT FAILED ITSELF (CI 50683559856)

Volume 1 judged the evidence that existed when it was started. While it was
being written, the pushed tip (27473ff, the round-95 commit) went through its
own CI: run 50683559856, 1 hour 1 minute 27 seconds, verdict FAILURE. The
screenshots it produced are different from the ones Volume 1 critiqued, and
the failure list is the most useful document this project has generated all
month. This volume treats the run as the defendant and the 12 fresh pictures
as the exhibit. Nothing here is softened because the run "mostly worked".

## What the run actually said

- Jobs: assets ✓, lint ✓, build ✓, verify ✗ (1h0m), shots ✗ (3m42s), deploy skipped.
- verify: 4 validators failed — VAL-006, VAL-042, VAL-044, VAL-005. Every other validator on disk passed.
- VAL-005 (contract + features + coop-menu: 20 tests) — 3 failed.
- VAL-006 (core-systems: 5 tests) — 1 failed.
- VAL-042 (multiplayer: 5 tests) — 1 failed.
- VAL-044 (ghost-rules + deep: 12 tests) — 1 failed.
- The gate verdict: "VERDICT: FAIL -- 4 validator(s) failed"; 22 ACs listed FAIL (fresh: false).
- shots: 12 of 12 pictures captured, 1 photographed nothing — 09-ghost: "the ghost,
- manifested and in sight was not there (the ghost has not manifested (mode frozen));
- the game was in phase in_game". Exit 1. "1 of the shots photographed nothing: the
- pictures above are the evidence."
- Timings on the failing legs: VAL-006 255 s, VAL-042 688 s, VAL-044 780 s, VAL-005 1478 s. The verify job itself: ~60 min.

That is the shape of the whole problem in one table: the cheap checks (types,
lint, build, 27 inspectors) are green; the things a player would see or hold —
the challenge tier, the payout, a tool in the hand, the loadout, the ghost
appearing in a photograph — are what fails. The machine is very good at proving
the plumbing. The plumbing is not the product.

## The seven red tests, one by one

### contract.spec.ts:439 — "on the challenge tier the medicine does nothing and the dead stay dead"

**What the log says:** Expected: true. Received: false.

This is the Challenge tier promise — no medication, permadeath — which HANDOFF.md describes in bold ("Challenge is real. The medicine does nothing on it, the investigators who die stay dead"). It was AC-033 in the contract and it is red again at 27473ff, after STATE.md recorded it fixed in the dirty round (equipment layer gated noMedication). Either the gate is not the one the fix thought, or the fix is not on this path. A headline feature that its own acceptance test calls a liar, twice in history, is not a feature; it is a rumour with a spec paragraph.

### contract.spec.ts:593 — "a won contract pays exactly what the report says, and the night is not paid twice"

**What the log says:** Expected: 353. Received: 0.

The wallet took nothing while the report said the night was paid. This is the exact failure mode the untracked wallet-storage.ts in the working tree describes in its own header comment: "a player with no saved wallet came back as a legacy wallet, so the first night every new player ever won paid nothing while the report said the night had been paid: the money was awarded by the host, the report showed it, and the wallet refused it." That comment is dated after this CI run. The run caught the bug; the working tree carries the attempted fix, uncommitted. So the proof of payment for a first win is, at the pushed tip, zero.

### features.spec.ts:128 — "a tool in the hand makes a sound"

**What the log says:** Expected the sound array to contain "cameraShutter". Received: ["footstep:wood", "vanDoor", "thermometerClick" ×3, "truckRadio", "contractStart", "thermometerClick" ×3, …].

Pressing the camera produced no camera shutter sound. The sound catalogue names camera_shutter (and the perf inspector previously pinned the photo chain); the game heard footsteps and the thermometer and not the shutter. The audio director maps events to sounds and the camera event is not on the path — the same class of defect as the loop-name regex that killed the spiritbox and dots loops by stripping an s. Sound is wired by name, and the names keep falling off.

### core-systems.spec.ts:89 — "every tool in the loadout can be selected"

**What the log says:** Expected: not "crucifix". Received: not wait — the predicate timed out at 90 s still on "crucifix".

The tool-selection test could not move off the crucifix. Every tool in the loadout must be selectable; the loadout starts with the crucifix granted by the truck; the selection never left it within the timeout. This is the simplest input a player performs — pick a tool — and the shipped build could not do it reliably in the test harness. Whatever the root cause (focus, wheel, key mapping, slot binding), the result is the same: the hand is stuck on the cross.

### multiplayer.spec.ts:221 — "the contract pays out once, and each machine takes only its own share"

**What the log says:** Expected: 353. Received: 0.

The same zero-payout defect on the two-client path, VAL-042. The co-op payout — the split that HANDOFF.md itemises per investigator — took nothing on the guest machine while the host report claimed payment. A co-op game whose second player cannot be paid is a co-op game whose second player is a decoration. Combined with the contract.spec failure above, both solo and multiplayer first-win payments are red at 27473ff.

### deep.spec.ts:606 — "a bought upgrade changes the tool in a live contract"

**What the log says:** Expected an object to match; received null.

The upgrade effect read null in a live contract: the tool was not there to upgrade, or the live state had no entry for it. The upgrade catalogue is written twice and checked against itself by catalogueMismatches() (HANDOFF.md); the inspector says the two tables agree, the live game returns null for the upgraded tool. A shop that can sell an upgrade not observed in the contract it applies to is selling a tick-box.

Seven red tests, five distinct symptoms: Challenge tier medicine, first-win
payout zero on solo and on guest, no camera shutter, crucifix stuck as the
only selectable tool, upgraded tool null in a live contract. Not one of them is
about aesthetics. Every one is a thing a player would hit in the first ten
minutes — which is why the claim that the game is "playable" cannot survive
its own runner.

## The shots job failed by photographing nothing

The shots job captured all twelve pictures, then exited 1 with: "09-ghost: the
ghost, manifested and in sight was not there (the ghost has not manifested
(mode frozen)); the game was in phase in_game". The capture tool is doing its
job — it refuses to pass a ghost portrait that has no ghost in it — and the
game, under capture conditions, put no ghost in the frame. The ghost is
"frozen" (its new frozenBy state — 'light' or 'smudge' — from the working tree
diff) so the capture script staged a manifestation and got a held-still ghost
that was not visible, or the manifest never resolved. The picture is below,
read as exhibit A-1. The tool's own words: "a picture of an empty room is worth
nothing unless the log says the beam was holding the ghost still." The log
said the room was empty.

## The twelve fresh pictures (run 50683559856) — what changed and what did not

These are the current state of the game's face, to be read against Volume 1's
set from run 50506603562. Where the newer build improved, this document says so
plainly; where it did not, it says that too.

### Shot 01 — menu

Parallel to Volume 1: UMBRA wordmark, six buttons, resolution toast, dark room behind. Nothing changed except the invite code era. The apology toast is still the first thing on the screen. The one improvement in the wider build (the composer renders the menu graded now) is invisible at this capture size. Verdict unchanged: admin panel, not key art.

### Shot 02 — lobby

Parallel: JUA55P became 3EP5JX. Same dropdowns, same rules prose, same single investigator row, same split personality between COPY CODE/COPY LINK, BEGIN THE INVESTIGATION, and the hints bottom-right. Verdict unchanged.

### Shot 03 — shop

Parallel: same TRUCK SHOP grid, $250, still cut off at the candle row so the bottom cards lose their buttons. Two small changes in the copy: the thermometer now reads "8.5 C / 47 F or lower" instead of "0 C / 32 F" — a number change in a description, not the thermometer; and the EM F description dropped "the ghost only answers if the room is dark". No icon, no picture, no tool photograph anywhere. A shop that sells equipment by paragraph remains a spreadsheet.

### Shot 04 — HUD, first room

The room changed: textured wall with a bump pattern, a real ceiling panel with a beam, three dark windows with green outside, skirting, a red-brown floor. It is no longer the beige void of Volume 1 — credit where due: texture sets and room lighting landed. And the torch is still a perfect pale disc stuck on the wall, edge visible, no falloff, no dust, no beam. The toolbelt, the "F put the torch away" prompt over the belt, the 14-checkbox evidence audit, the NEXT line — all unchanged. The picture improved from "empty beige box" to "textured empty corridor". The game still looks like a test map with a HUD designer who hates silence.

### Shot 05 — pause

Unchanged: the house holding its breath over a keybinding table; the belt spelled out in full here, abbreviated to GB/FL/CR on the HUD; the nerve prose; the footer. Note from the working tree: a fix wave is in flight to return pointer lock on resume (onResume) — meaning the pause menu was, until now, also taking the mouse away on close. A second pause-menu defect documented in a comment.

### Shot 06 — objective

The camera now looks down at a dark rug with a cluster of small white specks on it — the bone shards on a rug in a textured room. The crate from Volume 1 is gone; the object is now a constellation of white dots the player must recognise as a bone. A toast "Something is close" sits top-centre in a bordered box, overlapping the subtitle of the objective banner behind it. The improvement is a rug and a texture; the quest object is still abstract shapes, and the toast collision is new.

### Shot 07 — across the building

The bot avatars are now visible: CASEY — a blue capsule figure with a tan ball head, an orange waist stripe, a black cube in front of the chest (the held tool? a handbook?) and a beige hand — stands centre-left in a textured room with a TV on the floor, dark windows and a lamp glow. The chat still says "Casey It is here. Run!" in one line. The bot's model is a blue pill with a ball head: it reads as a Roblox placeholder, which is arguably an upgrade from "invisible" and is still nowhere near an investigator. The lighting is better; the figure is a toy. Note the pose — arm up, cube attached — reads like a glitched rig rather than a person holding a camera.

### Shot 08 — torch off

The room is still readable with the torch off: lights off (the header says torch 90%, prompt "turn on the torch") and the blue Casey capsule still fully visible against a still-lit wall, TV and windows. The darkness defect of Volume 1 is unfixed. If anything the new textures make it more obvious: you can read the wall texture with the torch off. "The nerve is the clock" remains a rule about a darkness that is not on screen.

### Shot 09 — the ghost (THE FAILED SHOT)

There is no ghost in it. The frame shows a textured room, a sofa with a grey cloth, a potted plant, a pendant globe burning at top-centre, two empty picture frames on the right wall, a dark doorway, the torch disc on the sofa, and the bot chat at bottom-left: "Casey It is here. Run!" ×1, "Riley It is here. Run!" ×1, "Morgan It is here. Run!" ×2. Four hunt-cries in a room containing no ghost. The shot job flagged it: the ghost has not manifested (mode frozen). This is the current state of the most important picture in the game — the monster is absent, and the bots are screaming at an empty sofa. It is almost a better horror image than the slug was, and it is a bug.

### Shot 10 — journal

This one changed meaningfully: the evidence board now has a toast above it, "You have identified the ghost: Demon", an amber progress bar at ~85%, seven found readings including Ultraviolet/Ghost Writing/Freezing, and at bottom-left next to CLOSE a new primary button: IDENTIFY DEMON. The deduction loop now has a confirm-the-ghost action on screen — that is a real feature landing. Judge it honestly: the board is still a spreadsheet, the bots are still listed as finders ("Found by Casey, Riley and Morgan"), and the single most important line ("Look for: Smudge Burn") is the only evidence not found — the board is telling the player to look for a reading that is not in the room they already finished. But the identify button is the first piece of game design (a decision, a commitment, a reveal) to appear in this evidence set. Credit for it.

### Shot 11 — floor plan

Same poster: WHERE YOU ARE, Ground floor — 6 rooms, labelled rectangles (HALLWAY, GARAGE, KITCHEN, LIVING ROOM, BASEMENT, FOYER), the ladder glyph, the gold TRUCK sticky note, the purple BONE arrow in the living room, two team dots, no ghost dot in this shot (the ghost marker leaks only when seen?). The rooms are rearranged (HALLWAY now top-left) but still float on graph paper with corridors that stop at nothing. Volume 1's finding stands: a subway diagram of a city that does not exist.

### Shot 12 — results

Bigger change: GHOST Onryo, TIME 0m 26s, SURVIVORS 4 of 4, WALLET $250. The payout table still shows Base $240 / Difficulty $0 / Objective $108 / Ghost rating (4/5) $70 / Survival bonus $36 / A survivor's total $454 / YOU WERE PAID $454 — but the WALLET line says $250, not $704 as in Volume 1. The wallet did not receive the payout in this capture either, or it is displaying the starting balance: the results screen says "You were paid $454" while the wallet tile says $250. That is the same zero-payout bug the e2e caught (Expected 353, Received 0) photographed in the product. A new green line "YOU GOT OUT ALIVE." sits under the paid box. The evidence column still lists the same readings once per finder. A receipt that contradicts itself on the same screen: paid $454, wallet $250.

## What the failure run says about the project's state

- The pushed tip does not pass its own gate: 4 validators red, 22 ACs unfresh, deploy skipped. The game is not shipping in this state, and the CI says so in 61 minutes.
- The 27 node inspectors and the cheap jobs are green — the code types, lints, formats and builds. The red is entirely in the browser legs, i.e. in what a player touches.
- The two most important loops of the product are red in the same run: paying the player ($0 received on both solo and guest) and seeing the ghost (the ghost shot photographed an empty room, and the e2e tool selection stuck on the crucifix).
- The new screenshots show real progress in exactly one dimension: surface (textures, windows, furniture, a TV, a plant, a visible bot avatar, an identify button). The dimension that matters for a horror game — light, darkness, fear, the ghost — is unchanged or worse (no ghost at all in the current shot 09).
- The working tree holds an uncommitted wave (25 files, +1,832 lines, stamped 12-22 02:51) that is clearly aimed at this failure list: a new wallet-storage module whose header describes the zero-payout first-win bug verbatim; ghost frozenBy state for the capture script; pointer-lock return on pause resume; transport/protocol changes. Whoever wrote it is fixing the right things. It is not committed, not pushed, not run.
- Guard against optimism: fixes-in-flight are not fixes. This document judges the pushed tip. The tree can be right; the game is wrong until the tree lands and CI proves it.

## The uncommitted wave — what it claims, and what must be proven

Read from the working tree diff (not committed, not my work):

- src/game/economy/wallet-storage.ts (new, untracked): separates "never stored" from "stored before paidContracts existed", so a first win is paid at once while a legacy wallet stays guarded. Directly answers contract.spec:593 and multiplayer.spec:221.
- src/game/ghosts/types.ts + controller.ts: readonly frozenBy: 'light' | 'smudge' | null, set so watchers (the capture script) can explain a still ghost — the capture engine's own comment: "a picture of an empty room is worth nothing unless the log says the beam was holding the ghost still."
- src/ui/ui.ts: onResume returns the pointer lock after the pause screen closes.
- src/net/protocol.ts, ws-transport.ts, trystero-transport.ts, src/main.ts: transport-level changes (70+ lines in protocol alone).
- tools/capture-shots.mjs: +558 lines — the shot subject machinery is being rewritten, presumably to stop the empty-room ghost portrait.
- tools/inspect-equipment.ts (+144), inspect-ghosts.ts (+156), inspect-net.ts (+253), inspect-payout.ts (+258), inspect-bots.ts (+30): new inspector assertions for the failing behaviour.
- e2e/*.spec.ts (+11, +13, +37, +55 lines): new browser checks for the same.

None of that is evidence yet. It must be committed, pushed, and pass the gate;
and the wallet-storage header itself admits the previous position was "the first
night every new player ever won paid nothing while the report said the night had
been paid" — a sentence that should have been the top line of the last report,
not an untracked file. The critique's standing rule holds: a fix in the working
tree is a rumour; a fix on the branch is a CI log.

## The 50 acceptance criteria — audited against the run

Every criterion the Gravitas contract asks for, as stated in
.gravitas/contracts/core-systems.json, with the verdict the run gave it. "Not
fresh" means the gate could not prove the criterion with an evidence-bound
validator in this run. The gate's list of unfresh ACs after run 50683559856 was:
AC-001..008, AC-013, AC-017, AC-022..025, AC-027, AC-028, AC-033, AC-036,
AC-038..040, AC-043. Every statement below is the contract's own words.

### AC-001 — FAIL / NOT FRESH (run 50683559856)

**The criterion:** On the relay transport the host receives its own authoritative match state and snapshot frames, so the lobby roster, the AI investigators and the world's events are visible to the host.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-006, VAL-042

**Verdict at the pushed tip:** not fresh — the validator it depends on failed in this run, so the gate refuses to count this criterion no matter what else is green. Whatever the criterion promises the player, on this build it is unproven by the project's own gate.

### AC-002 — FAIL / NOT FRESH (run 50683559856)

**The criterion:** Every tool in the investigator's loadout can be selected, including the ghost book and anything bought in the truck shop.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-005, VAL-006

**Verdict at the pushed tip:** not fresh — the validator it depends on failed in this run, so the gate refuses to count this criterion no matter what else is green. Whatever the criterion promises the player, on this build it is unproven by the project's own gate.

### AC-003 — FAIL / NOT FRESH (run 50683559856)

**The criterion:** Tools bought and upgrades bought in the truck shop survive a page reload.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-005, VAL-006

**Verdict at the pushed tip:** not fresh — the validator it depends on failed in this run, so the gate refuses to count this criterion no matter what else is green. Whatever the criterion promises the player, on this build it is unproven by the project's own gate.

### AC-004 — FAIL / NOT FRESH (run 50683559856)

**The criterion:** A burned smudge drives a hunting ghost away, and an upgraded smudge or salt pile measurably changes how the ghost is affected.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-044

**Verdict at the pushed tip:** not fresh — the validator it depends on failed in this run, so the gate refuses to count this criterion no matter what else is green. Whatever the criterion promises the player, on this build it is unproven by the project's own gate.

### AC-005 — FAIL / NOT FRESH (run 50683559856)

**The criterion:** The evidence board fits on the screen and can be closed again with the same key that opened it.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-005

**Verdict at the pushed tip:** not fresh — the validator it depends on failed in this run, so the gate refuses to count this criterion no matter what else is green. Whatever the criterion promises the player, on this build it is unproven by the project's own gate.

### AC-006 — FAIL / NOT FRESH (run 50683559856)

**The criterion:** A raised crucifix keeps a hunting ghost off, and the Demon's crucifix reaches further than the placement indicator.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-044

**Verdict at the pushed tip:** not fresh — the validator it depends on failed in this run, so the gate refuses to count this criterion no matter what else is green. Whatever the criterion promises the player, on this build it is unproven by the project's own gate.

### AC-007 — FAIL / NOT FRESH (run 50683559856)

**The criterion:** The ghosts follow the rules their own descriptions promise: some keep a calm and an aggressive state, some are angered by the team's tools, and Goryo can only be seen through a camera.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-010, VAL-037, VAL-044

**Verdict at the pushed tip:** not fresh — the validator it depends on failed in this run, so the gate refuses to count this criterion no matter what else is green. Whatever the criterion promises the player, on this build it is unproven by the project's own gate.

### AC-008 — FAIL / NOT FRESH (run 50683559856)

**The criterion:** A crucifix raised by one investigator reaches the host, where the ghost lives, and holds it off.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-044

**Verdict at the pushed tip:** not fresh — the validator it depends on failed in this run, so the gate refuses to count this criterion no matter what else is green. Whatever the criterion promises the player, on this build it is unproven by the project's own gate.

### AC-009 — passing at 27473ff per the gate

**The criterion:** The investigator starts a contract on the ground floor, in the room nearest the van, with solid floor under their feet.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-007, VAL-039, VAL-043

**Verdict at the pushed tip:** the gate counted it. Note what that costs: it is proven by a validator, which by the project's own admission measures behaviour in software rendering on a hosted runner — not the picture, not the sound, not the feel. A green AC here is a statement about the test, not about the product.

### AC-010 — passing at 27473ff per the gate

**The criterion:** The first frame of the game looks down a sightline with room in it, so the game never opens on a plaster surface.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-007, VAL-039, VAL-043

**Verdict at the pushed tip:** the gate counted it. Note what that costs: it is proven by a validator, which by the project's own admission measures behaviour in software rendering on a hosted runner — not the picture, not the sound, not the feel. A green AC here is a statement about the test, not about the product.

### AC-011 — passing at 27473ff per the gate

**The criterion:** The torch's visible beam points away from the lens, so the beam is drawn in front of the investigator.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-007, VAL-043

**Verdict at the pushed tip:** the gate counted it. Note what that costs: it is proven by a validator, which by the project's own admission measures behaviour in software rendering on a hosted runner — not the picture, not the sound, not the feel. A green AC here is a statement about the test, not about the product.

### AC-012 — passing at 27473ff per the gate

**The criterion:** The physics world reports the walls between two points, so a sound in the next room is muffled and a view stops at a wall.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-007, VAL-040, VAL-043

**Verdict at the pushed tip:** the gate counted it. Note what that costs: it is proven by a validator, which by the project's own admission measures behaviour in software rendering on a hosted runner — not the picture, not the sound, not the feel. A green AC here is a statement about the test, not about the product.

### AC-013 — FAIL / NOT FRESH (run 50683559856)

**The criterion:** A ghost whose description promises a short voice is only heard within that distance: the Myling's own sounds carry twelve metres.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-009, VAL-044

**Verdict at the pushed tip:** not fresh — the validator it depends on failed in this run, so the gate refuses to count this criterion no matter what else is green. Whatever the criterion promises the player, on this build it is unproven by the project's own gate.

### AC-014 — passing at 27473ff per the gate

**The criterion:** The game reports what a frame costs on the machine it is running on: the frame rate, the draw calls and the triangle count are readable in the game.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-008

**Verdict at the pushed tip:** the gate counted it. Note what that costs: it is proven by a validator, which by the project's own admission measures behaviour in software rendering on a hosted runner — not the picture, not the sound, not the feel. A green AC here is a statement about the test, not about the product.

### AC-015 — passing at 27473ff per the gate

**The criterion:** A contract that follows another is built on fresh geometry: the previous contract's walls do not linger in the physics world.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-007, VAL-043

**Verdict at the pushed tip:** the gate counted it. Note what that costs: it is proven by a validator, which by the project's own admission measures behaviour in software rendering on a hosted runner — not the picture, not the sound, not the feel. A green AC here is a statement about the test, not about the product.

### AC-016 — passing at 27473ff per the gate

**The criterion:** An investigator who falls out of the world is put back on their feet rather than on the floor.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-007, VAL-043

**Verdict at the pushed tip:** the gate counted it. Note what that costs: it is proven by a validator, which by the project's own admission measures behaviour in software rendering on a hosted runner — not the picture, not the sound, not the feel. A green AC here is a statement about the test, not about the product.

### AC-017 — FAIL / NOT FRESH (run 50683559856)

**The criterion:** The remaining rules the roster promises are real: the Poltergeist always throws, the Spirit resists smudging, the Wraith walks over salt, and the Revenant and Deogen change speed as they close in.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-010, VAL-044

**Verdict at the pushed tip:** not fresh — the validator it depends on failed in this run, so the gate refuses to count this criterion no matter what else is green. Whatever the criterion promises the player, on this build it is unproven by the project's own gate.

### AC-018 — passing at 27473ff per the gate

**The criterion:** The floor plan draws the building from its own rooms: it opens with one key, it shows the rooms of the floor the investigator stands on, and it marks the investigator, the truck and the objective.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-011

**Verdict at the pushed tip:** the gate counted it. Note what that costs: it is proven by a validator, which by the project's own admission measures behaviour in software rendering on a hosted runner — not the picture, not the sound, not the feel. A green AC here is a statement about the test, not about the product.

### AC-019 — passing at 27473ff per the gate

**The criterion:** The colour grade answers the investigatorâ€™s fear: the grain moves, the corners close in, the colours bleed apart and the image warps as the sanity goes.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-012, VAL-038

**Verdict at the pushed tip:** the gate counted it. Note what that costs: it is proven by a validator, which by the project's own admission measures behaviour in software rendering on a hosted runner — not the picture, not the sound, not the feel. A green AC here is a statement about the test, not about the product.

### AC-020 — passing at 27473ff per the gate

**The criterion:** The prompt under the crosshair says what the key actually does: the torch is switched with F rather than used with E.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-012

**Verdict at the pushed tip:** the gate counted it. Note what that costs: it is proven by a validator, which by the project's own admission measures behaviour in software rendering on a hosted runner — not the picture, not the sound, not the feel. A green AC here is a statement about the test, not about the product.

### AC-021 — passing at 27473ff per the gate

**The criterion:** The evidence board narrows the roster as the readings come in, and a partial set of readings never rules out every ghost.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-010

**Verdict at the pushed tip:** the gate counted it. Note what that costs: it is proven by a validator, which by the project's own admission measures behaviour in software rendering on a hosted runner — not the picture, not the sound, not the feel. A green AC here is a statement about the test, not about the product.

### AC-022 — FAIL / NOT FRESH (run 50683559856)

**The criterion:** The team names the ghost on the evidence board and submits it, and the contract is won when they say so rather than when the board notices.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-005

**Verdict at the pushed tip:** not fresh — the validator it depends on failed in this run, so the gate refuses to count this criterion no matter what else is green. Whatever the criterion promises the player, on this build it is unproven by the project's own gate.

### AC-023 — FAIL / NOT FRESH (run 50683559856)

**The criterion:** The investigator's own tools make a sound, and the ghost's signature tells â€” the ball, the candle, the doll and the crucifix â€” are heard.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-005

**Verdict at the pushed tip:** not fresh — the validator it depends on failed in this run, so the gate refuses to count this criterion no matter what else is green. Whatever the criterion promises the player, on this build it is unproven by the project's own gate.

### AC-024 — FAIL / NOT FRESH (run 50683559856)

**The criterion:** A line can be typed and sent to the room, and the room's lines are shown.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-005

**Verdict at the pushed tip:** not fresh — the validator it depends on failed in this run, so the gate refuses to count this criterion no matter what else is green. Whatever the criterion promises the player, on this build it is unproven by the project's own gate.

### AC-025 — FAIL / NOT FRESH (run 50683559856)

**The criterion:** The contract's money is split between the investigators: the host works the award out from the ghost's own rating and from who survived, publishes the split, and every machine takes only the share that belongs to it, once.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-013, VAL-042

**Verdict at the pushed tip:** not fresh — the validator it depends on failed in this run, so the gate refuses to count this criterion no matter what else is green. Whatever the criterion promises the player, on this build it is unproven by the project's own gate.

### AC-026 — passing at 27473ff per the gate

**The criterion:** The difficulty tier reaches the game: the consumables burn faster on a harder tier, a reading can mislead the team without making the contract unwinnable, and the challenge tier hands out the whole kit.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-014, VAL-033

**Verdict at the pushed tip:** the gate counted it. Note what that costs: it is proven by a validator, which by the project's own admission measures behaviour in software rendering on a hosted runner — not the picture, not the sound, not the feel. A green AC here is a statement about the test, not about the product.

### AC-027 — FAIL / NOT FRESH (run 50683559856)

**The criterion:** Every ghost plays by its own description: no ability belongs to no ghost, the Onryo hunts at any sanity after the third flame, the Yokai is roused by talk, and Thaye ages.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-015, VAL-044

**Verdict at the pushed tip:** not fresh — the validator it depends on failed in this run, so the gate refuses to count this criterion no matter what else is green. Whatever the criterion promises the player, on this build it is unproven by the project's own gate.

### AC-028 — FAIL / NOT FRESH (run 50683559856)

**The criterion:** The room changes hands: when the machine that owns the room leaves, another investigator takes over and the contract carries on, with the ghost, the journal and the objective intact.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-016, VAL-042

**Verdict at the pushed tip:** not fresh — the validator it depends on failed in this run, so the gate refuses to count this criterion no matter what else is green. Whatever the criterion promises the player, on this build it is unproven by the project's own gate.

### AC-029 — passing at 27473ff per the gate

**The criterion:** The medicine bought in the truck shop does something: taking a pill restores the investigator's nerve.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-014, VAL-017, VAL-033

**Verdict at the pushed tip:** the gate counted it. Note what that costs: it is proven by a validator, which by the project's own admission measures behaviour in software rendering on a hosted runner — not the picture, not the sound, not the feel. A green AC here is a statement about the test, not about the product.

### AC-030 — passing at 27473ff per the gate

**The criterion:** The AI investigators read the room: they work the reading tools, they burn the smudge when the ghost is close, and they take a pill when their nerve is low.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-017

**Verdict at the pushed tip:** the gate counted it. Note what that costs: it is proven by a validator, which by the project's own admission measures behaviour in software rendering on a hosted runner — not the picture, not the sound, not the feel. A green AC here is a statement about the test, not about the product.

### AC-031 — passing at 27473ff per the gate

**The criterion:** Every ghost in the roster is playable: each promise its own description makes is implemented, including the Onryo counting the flames it blows out, the Yokai hunting a room that is being talked in, the Thaye ageing, the Goryo being camera-only while it walks, and the Phantom being filmable.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-010, VAL-015, VAL-023, VAL-024

**Verdict at the pushed tip:** the gate counted it. Note what that costs: it is proven by a validator, which by the project's own admission measures behaviour in software rendering on a hosted runner — not the picture, not the sound, not the feel. A green AC here is a statement about the test, not about the product.

### AC-032 — passing at 27473ff per the gate

**The criterion:** The tier is one table: the lobby, the ghost and the equipment all read the same tier profile, so they cannot drift apart.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-014

**Verdict at the pushed tip:** the gate counted it. Note what that costs: it is proven by a validator, which by the project's own admission measures behaviour in software rendering on a hosted runner — not the picture, not the sound, not the feel. A green AC here is a statement about the test, not about the product.

### AC-033 — FAIL / NOT FRESH (run 50683559856)

**The criterion:** The Challenge tier is real: the medicine does nothing on it and the investigators who die stay dead.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-005, VAL-014, VAL-033

**Verdict at the pushed tip:** not fresh — the validator it depends on failed in this run, so the gate refuses to count this criterion no matter what else is green. Whatever the criterion promises the player, on this build it is unproven by the project's own gate.

### AC-034 — passing at 27473ff per the gate

**The criterion:** The career record: the wallet remembers the nights, how many were survived and what they paid, and it survives a reload.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-018

**Verdict at the pushed tip:** the gate counted it. Note what that costs: it is proven by a validator, which by the project's own admission measures behaviour in software rendering on a hosted runner — not the picture, not the sound, not the feel. A green AC here is a statement about the test, not about the product.

### AC-035 — passing at 27473ff per the gate

**The criterion:** Every contract offered is finishable: the objectives on offer are the ones the game can actually complete, and the objective table cannot lie about it.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-019

**Verdict at the pushed tip:** the gate counted it. Note what that costs: it is proven by a validator, which by the project's own admission measures behaviour in software rendering on a hosted runner — not the picture, not the sound, not the feel. A green AC here is a statement about the test, not about the product.

### AC-036 — FAIL / NOT FRESH (run 50683559856)

**The criterion:** The money is one model: the host publishes the split, every machine takes only its own share, the same night is never paid twice, and a night that was lost pays nothing at all.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-013, VAL-016, VAL-018, VAL-042

**Verdict at the pushed tip:** not fresh — the validator it depends on failed in this run, so the gate refuses to count this criterion no matter what else is green. Whatever the criterion promises the player, on this build it is unproven by the project's own gate.

### AC-037 — passing at 27473ff per the gate

**The criterion:** The crucifix burns down near the ghost, as its own description promises, and every ghost measures the reach of a raised crucifix from the place where it was raised.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-014, VAL-015, VAL-033

**Verdict at the pushed tip:** the gate counted it. Note what that costs: it is proven by a validator, which by the project's own admission measures behaviour in software rendering on a hosted runner — not the picture, not the sound, not the feel. A green AC here is a statement about the test, not about the product.

### AC-038 — FAIL / NOT FRESH (run 50683559856)

**The criterion:** A tell the investigator witnessed is credited to the tool that could have shown it, not to the D.O.T.S. projector.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-014, VAL-044

**Verdict at the pushed tip:** not fresh — the validator it depends on failed in this run, so the gate refuses to count this criterion no matter what else is green. Whatever the criterion promises the player, on this build it is unproven by the project's own gate.

### AC-039 — FAIL / NOT FRESH (run 50683559856)

**The criterion:** The kit the Challenge tier hands out survives a reload.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-006

**Verdict at the pushed tip:** not fresh — the validator it depends on failed in this run, so the gate refuses to count this criterion no matter what else is green. Whatever the criterion promises the player, on this build it is unproven by the project's own gate.

### AC-040 — FAIL / NOT FRESH (run 50683559856)

**The criterion:** The board and the ruling agree: a reading is shown as unreliable only when every reading for that evidence is unreliable.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-014, VAL-044

**Verdict at the pushed tip:** not fresh — the validator it depends on failed in this run, so the gate refuses to count this criterion no matter what else is green. Whatever the criterion promises the player, on this build it is unproven by the project's own gate.

### AC-041 — passing at 27473ff per the gate

**The criterion:** The room, the wire and the lag are real: one owner at a time, a late joiner told the contract, a duplicated message paid once, a dropped connection rejoined, and a full pipe dropping the world stream rather than queueing it.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-016

**Verdict at the pushed tip:** the gate counted it. Note what that costs: it is proven by a validator, which by the project's own admission measures behaviour in software rendering on a hosted runner — not the picture, not the sound, not the feel. A green AC here is a statement about the test, not about the product.

### AC-042 — passing at 27473ff per the gate

**The criterion:** The sound follows the game: every sound is matched to the thing that caused it, and the audio director keeps the continuous layers in step with the world.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-020, VAL-022, VAL-034

**Verdict at the pushed tip:** the gate counted it. Note what that costs: it is proven by a validator, which by the project's own admission measures behaviour in software rendering on a hosted runner — not the picture, not the sound, not the feel. A green AC here is a statement about the test, not about the product.

### AC-043 — FAIL / NOT FRESH (run 50683559856)

**The criterion:** The building holds what the game needs: every map has the small objects the ghosts throw, and every room the investigators walk into has a light and something to throw.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-021, VAL-025, VAL-039, VAL-044

**Verdict at the pushed tip:** not fresh — the validator it depends on failed in this run, so the gate refuses to count this criterion no matter what else is green. Whatever the criterion promises the player, on this build it is unproven by the project's own gate.

### AC-044 — passing at 27473ff per the gate

**The criterion:** The words come from one place: every string the interface shows comes from the text layer, and the lore behind each ghost is true to what that ghost's code does.

**Validators bound:** VAL-001, VAL-002, VAL-003, VAL-004, VAL-015, VAL-023, VAL-031, VAL-032

**Verdict at the pushed tip:** the gate counted it. Note what that costs: it is proven by a validator, which by the project's own admission measures behaviour in software rendering on a hosted runner — not the picture, not the sound, not the feel. A green AC here is a statement about the test, not about the product.

### AC-045 — passing at 27473ff per the gate

**The criterion:** Every system the host loads at runtime is really there: the modules export what the host calls, and the host calls only what the systems have.

**Validators bound:** VAL-026

**Verdict at the pushed tip:** the gate counted it. Note what that costs: it is proven by a validator, which by the project's own admission measures behaviour in software rendering on a hosted runner — not the picture, not the sound, not the feel. A green AC here is a statement about the test, not about the product.

### AC-046 — passing at 27473ff per the gate

**The criterion:** The interface and the page are one conversation: every element the interface reads is in the page, and every button in the page is bound to something.

**Validators bound:** VAL-027

**Verdict at the pushed tip:** the gate counted it. Note what that costs: it is proven by a validator, which by the project's own admission measures behaviour in software rendering on a hosted runner — not the picture, not the sound, not the feel. A green AC here is a statement about the test, not about the product.

### AC-047 — passing at 27473ff per the gate

**The criterion:** Every contract the game offers is proved before it is played: the building, the ghost, the tier, the objective and the money, with proofs that it can be finished, that it can be solved, that the ghost has a home there and that it is paid right.

**Validators bound:** VAL-028, VAL-036

**Verdict at the pushed tip:** the gate counted it. Note what that costs: it is proven by a validator, which by the project's own admission measures behaviour in software rendering on a hosted runner — not the picture, not the sound, not the feel. A green AC here is a statement about the test, not about the product.

### AC-048 — passing at 27473ff per the gate

**The criterion:** The frame budget is real: the draw calls, the triangles and the lights the game draws are inside it, and the game adapts when they are not.

**Validators bound:** VAL-029, VAL-030

**Verdict at the pushed tip:** the gate counted it. Note what that costs: it is proven by a validator, which by the project's own admission measures behaviour in software rendering on a hosted runner — not the picture, not the sound, not the feel. A green AC here is a statement about the test, not about the product.

### AC-049 — passing at 27473ff per the gate

**The criterion:** The relay signs the places it hands out: a place in the room arrives with the relay's own token, a machine that comes back with its token keeps its place and the order it held, a forged token or another room's token earns no place, the socket it replaced is closed, and a socket that never joined holds no place.

**Validators bound:** VAL-035

**Verdict at the pushed tip:** the gate counted it. Note what that costs: it is proven by a validator, which by the project's own admission measures behaviour in software rendering on a hosted runner — not the picture, not the sound, not the feel. A green AC here is a statement about the test, not about the product.

### AC-050 — passing at 27473ff per the gate

**The criterion:** Push-to-talk voice returns a cancelled microphone and stops re-offering: disabling while the microphone prompt is open stops the late track without installing or publishing it, concurrent enable() calls coalesce to one microphone request, the relay mesh stops re-offering after ten retries, and a departing peer clears its talking state and is announced before its entry is removed.

**Validators bound:** VAL-041

**Verdict at the pushed tip:** the gate counted it. Note what that costs: it is proven by a validator, which by the project's own admission measures behaviour in software rendering on a hosted runner — not the picture, not the sound, not the feel. A green AC here is a statement about the test, not about the product.

The contract is thorough and the 22 reds are not a paperwork problem: they are
the product's own promises, enumerated by its own team, failing its own checks.

## The 44 validators — what each one actually proves

From the contract. "Proves" is what the command can establish; "cannot
establish" is the limit a player would notice first. This is the proof
machine, audited.

### VAL-001 — node_modules/typescript/bin/tsc --noEmit

**Command:** `node node_modules/typescript/bin/tsc --noEmit`

**Bound criteria:** AC-001, AC-002, AC-003, AC-004, AC-005, AC-006, AC-007, AC-008, AC-009, AC-010, AC-011, AC-012, AC-013, AC-014, AC-015, AC-016, AC-017, AC-018, AC-019, AC-020, AC-021, AC-022, AC-023, AC-024, AC-025, AC-026, AC-027, AC-028, AC-029, AC-030, AC-031, AC-032, AC-033, AC-034, AC-035, AC-036, AC-037, AC-038, AC-039, AC-040, AC-041, AC-042, AC-043, AC-044

Cannot establish behaviour at all: types, style and formatting only. Green lint has never once made a ghost appear.

### VAL-002 — node_modules/eslint/bin/eslint.js .

**Command:** `node node_modules/eslint/bin/eslint.js .`

**Bound criteria:** AC-001, AC-002, AC-003, AC-004, AC-005, AC-006, AC-007, AC-008, AC-009, AC-010, AC-011, AC-012, AC-013, AC-014, AC-015, AC-016, AC-017, AC-018, AC-019, AC-020, AC-021, AC-022, AC-023, AC-024, AC-025, AC-026, AC-027, AC-028, AC-029, AC-030, AC-031, AC-032, AC-033, AC-034, AC-035, AC-036, AC-037, AC-038, AC-039, AC-040, AC-041, AC-042, AC-043, AC-044

Cannot establish behaviour at all: types, style and formatting only. Green lint has never once made a ghost appear.

### VAL-003 — node_modules/prettier/bin/prettier.cjs --check .

**Command:** `node node_modules/prettier/bin/prettier.cjs --check .`

**Bound criteria:** AC-001, AC-002, AC-003, AC-004, AC-005, AC-006, AC-007, AC-008, AC-009, AC-010, AC-011, AC-012, AC-013, AC-014, AC-015, AC-016, AC-017, AC-018, AC-019, AC-020, AC-021, AC-022, AC-023, AC-024, AC-025, AC-026, AC-027, AC-028, AC-029, AC-030, AC-031, AC-032, AC-033, AC-034, AC-035, AC-036, AC-037, AC-038, AC-039, AC-040, AC-041, AC-042, AC-043, AC-044

Cannot establish behaviour at all: types, style and formatting only. Green lint has never once made a ghost appear.

### VAL-004 — node_modules/vite/bin/vite.js build

**Command:** `node node_modules/vite/bin/vite.js build`

**Bound criteria:** AC-001, AC-002, AC-003, AC-004, AC-005, AC-006, AC-007, AC-008, AC-009, AC-010, AC-011, AC-012, AC-013, AC-014, AC-015, AC-016, AC-017, AC-018, AC-019, AC-020, AC-021, AC-022, AC-023, AC-024, AC-025, AC-026, AC-027, AC-028, AC-029, AC-030, AC-031, AC-032, AC-033, AC-034, AC-035, AC-036, AC-037, AC-038, AC-039, AC-040, AC-041, AC-042, AC-043, AC-044

Meta-validator: proves other evidence was fresh, not that the thing is good.

### VAL-005 — tools/gravitas-e2e.mjs e2e/contract.spec.ts e2e/features.spec.ts e2e/coop-menu.spec.ts

**Command:** `node tools/gravitas-e2e.mjs e2e/contract.spec.ts e2e/features.spec.ts e2e/coop-menu.spec.ts`

**Bound criteria:** AC-002, AC-003, AC-005, AC-022, AC-023, AC-024, AC-033

Cannot establish: that a human would call the result a horror game; that the picture looks like the reference; that sound is audible and mixed; that real-GPU frame pacing holds on an HD 4000. It runs Playwright on a software renderer where a frame takes about a second — the hardest possible conditions for judging feel, the easiest for hiding jank.

### VAL-006 — tools/gravitas-e2e.mjs e2e/core-systems.spec.ts

**Command:** `node tools/gravitas-e2e.mjs e2e/core-systems.spec.ts`

**Bound criteria:** AC-001, AC-002, AC-003, AC-039

Cannot establish: that a human would call the result a horror game; that the picture looks like the reference; that sound is audible and mixed; that real-GPU frame pacing holds on an HD 4000. It runs Playwright on a software renderer where a frame takes about a second — the hardest possible conditions for judging feel, the easiest for hiding jank.

### VAL-007 — tools/gravitas-e2e.mjs e2e/opening.spec.ts

**Command:** `node tools/gravitas-e2e.mjs e2e/opening.spec.ts`

**Bound criteria:** AC-009, AC-010, AC-011, AC-012, AC-015, AC-016

Cannot establish: that a human would call the result a horror game; that the picture looks like the reference; that sound is audible and mixed; that real-GPU frame pacing holds on an HD 4000. It runs Playwright on a software renderer where a frame takes about a second — the hardest possible conditions for judging feel, the easiest for hiding jank.

### VAL-008 — tools/gravitas-e2e.mjs e2e/perf.spec.ts

**Command:** `node tools/gravitas-e2e.mjs e2e/perf.spec.ts`

**Bound criteria:** AC-014

Cannot establish: that a human would call the result a horror game; that the picture looks like the reference; that sound is audible and mixed; that real-GPU frame pacing holds on an HD 4000. It runs Playwright on a software renderer where a frame takes about a second — the hardest possible conditions for judging feel, the easiest for hiding jank.

### VAL-009 — tools/run-inspect.mjs tools/inspect-audio.ts

**Command:** `node tools/run-inspect.mjs tools/inspect-audio.ts`

**Bound criteria:** AC-013

Cannot establish anything outside the browser-less node environment: no pixels, no sound, no input latency, no real rendering. It reads the source and runs pure modules — which is why the inspectors stayed green while shot 09 photographed no ghost.

### VAL-010 — tools/run-inspect.mjs tools/inspect-rules.ts

**Command:** `node tools/run-inspect.mjs tools/inspect-rules.ts`

**Bound criteria:** AC-007, AC-017, AC-021, AC-031

Cannot establish anything outside the browser-less node environment: no pixels, no sound, no input latency, no real rendering. It reads the source and runs pure modules — which is why the inspectors stayed green while shot 09 photographed no ghost.

### VAL-011 — tools/gravitas-e2e.mjs e2e/map.spec.ts

**Command:** `node tools/gravitas-e2e.mjs e2e/map.spec.ts`

**Bound criteria:** AC-018

Cannot establish: that a human would call the result a horror game; that the picture looks like the reference; that sound is audible and mixed; that real-GPU frame pacing holds on an HD 4000. It runs Playwright on a software renderer where a frame takes about a second — the hardest possible conditions for judging feel, the easiest for hiding jank.

### VAL-012 — tools/gravitas-e2e.mjs e2e/look.spec.ts

**Command:** `node tools/gravitas-e2e.mjs e2e/look.spec.ts`

**Bound criteria:** AC-019, AC-020

Cannot establish: that a human would call the result a horror game; that the picture looks like the reference; that sound is audible and mixed; that real-GPU frame pacing holds on an HD 4000. It runs Playwright on a software renderer where a frame takes about a second — the hardest possible conditions for judging feel, the easiest for hiding jank.

### VAL-013 — tools/run-inspect.mjs tools/inspect-payout.ts

**Command:** `node tools/run-inspect.mjs tools/inspect-payout.ts`

**Bound criteria:** AC-025, AC-036

Cannot establish anything outside the browser-less node environment: no pixels, no sound, no input latency, no real rendering. It reads the source and runs pure modules — which is why the inspectors stayed green while shot 09 photographed no ghost.

### VAL-014 — tools/run-inspect.mjs tools/inspect-tier.ts

**Command:** `node tools/run-inspect.mjs tools/inspect-tier.ts`

**Bound criteria:** AC-026, AC-029, AC-032, AC-033, AC-037, AC-038, AC-040

Cannot establish anything outside the browser-less node environment: no pixels, no sound, no input latency, no real rendering. It reads the source and runs pure modules — which is why the inspectors stayed green while shot 09 photographed no ghost.

### VAL-015 — tools/run-inspect.mjs tools/inspect-ghosts.ts

**Command:** `node tools/run-inspect.mjs tools/inspect-ghosts.ts`

**Bound criteria:** AC-027, AC-031, AC-037, AC-044

Cannot establish anything outside the browser-less node environment: no pixels, no sound, no input latency, no real rendering. It reads the source and runs pure modules — which is why the inspectors stayed green while shot 09 photographed no ghost.

### VAL-016 — tools/run-inspect.mjs tools/inspect-net.ts

**Command:** `node tools/run-inspect.mjs tools/inspect-net.ts`

**Bound criteria:** AC-028, AC-036, AC-041

Cannot establish anything outside the browser-less node environment: no pixels, no sound, no input latency, no real rendering. It reads the source and runs pure modules — which is why the inspectors stayed green while shot 09 photographed no ghost.

### VAL-017 — tools/run-inspect.mjs tools/inspect-bots.ts

**Command:** `node tools/run-inspect.mjs tools/inspect-bots.ts`

**Bound criteria:** AC-029, AC-030

Cannot establish anything outside the browser-less node environment: no pixels, no sound, no input latency, no real rendering. It reads the source and runs pure modules — which is why the inspectors stayed green while shot 09 photographed no ghost.

### VAL-018 — tools/run-inspect.mjs tools/inspect-career.ts

**Command:** `node tools/run-inspect.mjs tools/inspect-career.ts`

**Bound criteria:** AC-034, AC-036

Cannot establish anything outside the browser-less node environment: no pixels, no sound, no input latency, no real rendering. It reads the source and runs pure modules — which is why the inspectors stayed green while shot 09 photographed no ghost.

### VAL-019 — tools/run-inspect.mjs tools/inspect-objectives.ts

**Command:** `node tools/run-inspect.mjs tools/inspect-objectives.ts`

**Bound criteria:** AC-035

Cannot establish anything outside the browser-less node environment: no pixels, no sound, no input latency, no real rendering. It reads the source and runs pure modules — which is why the inspectors stayed green while shot 09 photographed no ghost.

### VAL-020 — tools/run-inspect.mjs tools/inspect-audio-director.ts

**Command:** `node tools/run-inspect.mjs tools/inspect-audio-director.ts`

**Bound criteria:** AC-042

Cannot establish anything outside the browser-less node environment: no pixels, no sound, no input latency, no real rendering. It reads the source and runs pure modules — which is why the inspectors stayed green while shot 09 photographed no ghost.

### VAL-021 — tools/run-inspect.mjs tools/inspect-lights.ts

**Command:** `node tools/run-inspect.mjs tools/inspect-lights.ts`

**Bound criteria:** AC-043

Cannot establish anything outside the browser-less node environment: no pixels, no sound, no input latency, no real rendering. It reads the source and runs pure modules — which is why the inspectors stayed green while shot 09 photographed no ghost.

### VAL-022 — tools/run-inspect.mjs tools/inspect-sounds.ts

**Command:** `node tools/run-inspect.mjs tools/inspect-sounds.ts`

**Bound criteria:** AC-042

Cannot establish anything outside the browser-less node environment: no pixels, no sound, no input latency, no real rendering. It reads the source and runs pure modules — which is why the inspectors stayed green while shot 09 photographed no ghost.

### VAL-023 — tools/check-data.mjs

**Command:** `node tools/check-data.mjs`

**Bound criteria:** AC-031, AC-044

Meta-validator: proves other evidence was fresh, not that the thing is good.

### VAL-024 — tools/run-inspect.mjs tools/inspect-identify.ts

**Command:** `node tools/run-inspect.mjs tools/inspect-identify.ts`

**Bound criteria:** AC-031

Cannot establish anything outside the browser-less node environment: no pixels, no sound, no input latency, no real rendering. It reads the source and runs pure modules — which is why the inspectors stayed green while shot 09 photographed no ghost.

### VAL-025 — tools/run-inspect.mjs tools/inspect-levels.ts

**Command:** `node tools/run-inspect.mjs tools/inspect-levels.ts`

**Bound criteria:** AC-043

Cannot establish anything outside the browser-less node environment: no pixels, no sound, no input latency, no real rendering. It reads the source and runs pure modules — which is why the inspectors stayed green while shot 09 photographed no ghost.

### VAL-026 — tools/run-inspect.mjs tools/inspect-boot.ts

**Command:** `node tools/run-inspect.mjs tools/inspect-boot.ts`

**Bound criteria:** AC-045

Cannot establish anything outside the browser-less node environment: no pixels, no sound, no input latency, no real rendering. It reads the source and runs pure modules — which is why the inspectors stayed green while shot 09 photographed no ghost.

### VAL-027 — tools/run-inspect.mjs tools/inspect-ui.ts

**Command:** `node tools/run-inspect.mjs tools/inspect-ui.ts`

**Bound criteria:** AC-046

Cannot establish anything outside the browser-less node environment: no pixels, no sound, no input latency, no real rendering. It reads the source and runs pure modules — which is why the inspectors stayed green while shot 09 photographed no ghost.

### VAL-028 — tools/run-inspect.mjs tools/inspect-contracts.ts

**Command:** `node tools/run-inspect.mjs tools/inspect-contracts.ts`

**Bound criteria:** AC-047

Cannot establish anything outside the browser-less node environment: no pixels, no sound, no input latency, no real rendering. It reads the source and runs pure modules — which is why the inspectors stayed green while shot 09 photographed no ghost.

### VAL-029 — tools/run-inspect.mjs tools/inspect-perf.ts

**Command:** `node tools/run-inspect.mjs tools/inspect-perf.ts`

**Bound criteria:** AC-048

Cannot establish anything outside the browser-less node environment: no pixels, no sound, no input latency, no real rendering. It reads the source and runs pure modules — which is why the inspectors stayed green while shot 09 photographed no ghost.

### VAL-030 — tools/run-inspect.mjs tools/inspect-governor.ts

**Command:** `node tools/run-inspect.mjs tools/inspect-governor.ts`

**Bound criteria:** AC-048

Cannot establish anything outside the browser-less node environment: no pixels, no sound, no input latency, no real rendering. It reads the source and runs pure modules — which is why the inspectors stayed green while shot 09 photographed no ghost.

### VAL-031 — tools/run-inspect.mjs tools/inspect-lore.ts

**Command:** `node tools/run-inspect.mjs tools/inspect-lore.ts`

**Bound criteria:** AC-044

Cannot establish anything outside the browser-less node environment: no pixels, no sound, no input latency, no real rendering. It reads the source and runs pure modules — which is why the inspectors stayed green while shot 09 photographed no ghost.

### VAL-032 — tools/run-inspect.mjs tools/inspect-text.ts

**Command:** `node tools/run-inspect.mjs tools/inspect-text.ts`

**Bound criteria:** AC-044

Cannot establish anything outside the browser-less node environment: no pixels, no sound, no input latency, no real rendering. It reads the source and runs pure modules — which is why the inspectors stayed green while shot 09 photographed no ghost.

### VAL-033 — tools/run-inspect.mjs tools/inspect-equipment.ts

**Command:** `node tools/run-inspect.mjs tools/inspect-equipment.ts`

**Bound criteria:** AC-026, AC-029, AC-033, AC-037

Cannot establish anything outside the browser-less node environment: no pixels, no sound, no input latency, no real rendering. It reads the source and runs pure modules — which is why the inspectors stayed green while shot 09 photographed no ghost.

### VAL-034 — tools/run-inspect.mjs tools/inspect-beds.ts

**Command:** `node tools/run-inspect.mjs tools/inspect-beds.ts`

**Bound criteria:** AC-042

Cannot establish anything outside the browser-less node environment: no pixels, no sound, no input latency, no real rendering. It reads the source and runs pure modules — which is why the inspectors stayed green while shot 09 photographed no ghost.

### VAL-035 — tools/run-inspect.mjs tools/inspect-relay.ts

**Command:** `node tools/run-inspect.mjs tools/inspect-relay.ts`

**Bound criteria:** AC-049

Cannot establish anything outside the browser-less node environment: no pixels, no sound, no input latency, no real rendering. It reads the source and runs pure modules — which is why the inspectors stayed green while shot 09 photographed no ghost.

### VAL-036 — tools/run-inspect.mjs tools/inspect-placement.ts

**Command:** `node tools/run-inspect.mjs tools/inspect-placement.ts`

**Bound criteria:** AC-047

Cannot establish anything outside the browser-less node environment: no pixels, no sound, no input latency, no real rendering. It reads the source and runs pure modules — which is why the inspectors stayed green while shot 09 photographed no ghost.

### VAL-037 — tools/run-inspect.mjs tools/inspect-hunt.ts

**Command:** `node tools/run-inspect.mjs tools/inspect-hunt.ts`

**Bound criteria:** AC-007

Cannot establish anything outside the browser-less node environment: no pixels, no sound, no input latency, no real rendering. It reads the source and runs pure modules — which is why the inspectors stayed green while shot 09 photographed no ghost.

### VAL-038 — tools/run-inspect.mjs tools/inspect-sanity.ts

**Command:** `node tools/run-inspect.mjs tools/inspect-sanity.ts`

**Bound criteria:** AC-019

Cannot establish anything outside the browser-less node environment: no pixels, no sound, no input latency, no real rendering. It reads the source and runs pure modules — which is why the inspectors stayed green while shot 09 photographed no ghost.

### VAL-039 — tools/run-inspect.mjs tools/inspect-level.ts

**Command:** `node tools/run-inspect.mjs tools/inspect-level.ts`

**Bound criteria:** AC-009, AC-010, AC-043

Cannot establish anything outside the browser-less node environment: no pixels, no sound, no input latency, no real rendering. It reads the source and runs pure modules — which is why the inspectors stayed green while shot 09 photographed no ghost.

### VAL-040 — tools/run-inspect.mjs tools/inspect-ghost-los.ts

**Command:** `node tools/run-inspect.mjs tools/inspect-ghost-los.ts`

**Bound criteria:** AC-012

Cannot establish anything outside the browser-less node environment: no pixels, no sound, no input latency, no real rendering. It reads the source and runs pure modules — which is why the inspectors stayed green while shot 09 photographed no ghost.

### VAL-041 — tools/run-inspect.mjs tools/inspect-voice.ts

**Command:** `node tools/run-inspect.mjs tools/inspect-voice.ts`

**Bound criteria:** AC-050

Cannot establish anything outside the browser-less node environment: no pixels, no sound, no input latency, no real rendering. It reads the source and runs pure modules — which is why the inspectors stayed green while shot 09 photographed no ghost.

### VAL-042 — tools/gravitas-e2e.mjs e2e/multiplayer.spec.ts

**Command:** `node tools/gravitas-e2e.mjs e2e/multiplayer.spec.ts`

**Bound criteria:** AC-001, AC-025, AC-028, AC-036

Cannot establish: that a human would call the result a horror game; that the picture looks like the reference; that sound is audible and mixed; that real-GPU frame pacing holds on an HD 4000. It runs Playwright on a software renderer where a frame takes about a second — the hardest possible conditions for judging feel, the easiest for hiding jank.

### VAL-043 — tools/run-inspect.mjs tools/inspect-player.ts

**Command:** `node tools/run-inspect.mjs tools/inspect-player.ts`

**Bound criteria:** AC-009, AC-010, AC-011, AC-012, AC-015, AC-016

Cannot establish anything outside the browser-less node environment: no pixels, no sound, no input latency, no real rendering. It reads the source and runs pure modules — which is why the inspectors stayed green while shot 09 photographed no ghost.

### VAL-044 — tools/gravitas-e2e.mjs e2e/ghost-rules.spec.ts e2e/deep.spec.ts

**Command:** `node tools/gravitas-e2e.mjs e2e/ghost-rules.spec.ts e2e/deep.spec.ts`

**Bound criteria:** AC-004, AC-006, AC-007, AC-008, AC-013, AC-017, AC-027, AC-038, AC-040, AC-043

Cannot establish: that a human would call the result a horror game; that the picture looks like the reference; that sound is audible and mixed; that real-GPU frame pacing holds on an HD 4000. It runs Playwright on a software renderer where a frame takes about a second — the hardest possible conditions for judging feel, the easiest for hiding jank.

## The 52 browser tests — every one, read against the player

Extracted from e2e/*.spec.ts (real test titles). The tests are the product
team's own definition of "working". Read one by one, the question is: does this
title describe a player having an experience, or an engineer checking a pipe?

### contract.spec.ts — 12 tests

- boots clean, makes a room and starts a contract

- the investigator walks, stays on the floor and cannot fall out of the world

- evidence can be gathered, narrows the roster and wins the contract

- the contract can be won by naming the ghost on the board

- a photo contract can be won by photographing the ghost

- the ghost can kill the investigator, and they come back

- on the challenge tier the medicine does nothing and the dead stay dead

- a won contract pays exactly what the report says, and the night is not paid twice

- the witnessed tells put real objects in the world

- the pause menu opens on Escape and can leave the contract

- the shop takes money and the bought tool reaches the loadout

- join one room, see each other and enter the contract together

**What this file is really testing:** that named behaviours exist under automation. The run above shows the player-visible ones (payout, medicine, tool selection, camera sound, upgraded tool) are precisely where it fails.

### coop-menu.spec.ts — 4 tests

- create, join by code, guest cannot start, host starts for both

- a code padded with whitespace still joins

- a lowercase code joins the same room

- a wrong code is refused with a join error, still on the menu

**What this file is really testing:** that two browser contexts can share state. Necessary and insufficient: it never asks whether two humans would want to share this house.

### core-systems.spec.ts — 5 tests

- the host sees the AI investigators that share its room

- every tool in the loadout can be selected

- what the shop sold survives a reload

- the challenge tier hands the team the whole kit

- the kit the challenge tier hands out survives a reload

**What this file is really testing:** that named behaviours exist under automation. The run above shows the player-visible ones (payout, medicine, tool selection, camera sound, upgraded tool) are precisely where it fails.

### deep.spec.ts — 5 tests

- a witnessed tell reaches the journal and puts a prop in the scene

- a burned smudge breaks the hunt and stops the ghost closing in

- a bought upgrade changes the tool in a live contract

- two investigators share a voice channel

- a photograph puts the ghost orb on the board, and the camera puts nothing else there

**What this file is really testing:** that named behaviours exist under automation. The run above shows the player-visible ones (payout, medicine, tool selection, camera sound, upgraded tool) are precisely where it fails.

### features.spec.ts — 4 tests

- the item is placed in the world, and in the same place on every client

- a tool in the hand makes a sound

- a line can be typed and sent to the room

- the microphone is acquired and push-to-talk engages

**What this file is really testing:** that named behaviours exist under automation. The run above shows the player-visible ones (payout, medicine, tool selection, camera sound, upgraded tool) are precisely where it fails.

### ghost-rules.spec.ts — 7 tests

- a raised crucifix holds a hunting ghost off

- the Demon

- Goryo can only be seen through a camera

- a crucifix raised by one investigator reaches the host

- the Myling is only heard within twelve metres

- the object the ghost throws flies across the room

- a reading the tier made lie reaches the board marked unreliable, and the board does not narrow on it

**What this file is really testing:** that named behaviours exist under automation. The run above shows the player-visible ones (payout, medicine, tool selection, camera sound, upgraded tool) are precisely where it fails.

### look.spec.ts — 2 tests

- the colour grade moves and answers the fear

- the prompt tells the truth about the torch

**What this file is really testing:** that the first frame is not a wall, and the map draws. The bar the test sets is "not broken", not "beautiful".

### map.spec.ts — 2 tests

- the plan opens, draws the building and closes again

- the plan does not open outside a contract

**What this file is really testing:** that the first frame is not a wall, and the map draws. The bar the test sets is "not broken", not "beautiful".

### multiplayer.spec.ts — 5 tests

- two clients join one room and both see each other

- the host can start a match and the client follows into the level

- a leaving peer is dropped from the room

- the contract pays out once, and each machine takes only its own share

- the contract carries on when the host leaves it

**What this file is really testing:** that two browser contexts can share state. Necessary and insufficient: it never asks whether two humans would want to share this house.

### opening.spec.ts — 5 tests

- the investigator starts in a room with the view open

- the torch beam points away from the lens

- the walls stop a line of sight and a sound

- a second contract is built on fresh geometry

- an investigator who falls out of the world is put back on their feet

**What this file is really testing:** that the first frame is not a wall, and the map draws. The bar the test sets is "not broken", not "beautiful".

### perf.spec.ts — 1 test

- it reports what the frame costs on this machine

**What this file is really testing:** that the overlay prints its string in the software-rendered runner. It cannot measure the player's GPU; the repo's only real-GPU datum is 40 fps at 0.45 scale from an older build.

## The 31 inspectors — the floor of proof, and its ceiling

Every inspector on disk. Each one is a node script that imports the real
module (or reads its source) and asserts. They are the reason the repo can
claim so much: and the reason the claims keep being about the wrong things.

### inspect-audio-director.ts — continuous layers and event mapping

**Verdict:** the loops regex bug lived here; green inspectors missed dead loops. An inspector that passes tells the team the code it reads is self-consistent. It cannot tell them the game is any good; that gap is the whole critique.

### inspect-audio.ts — how far a sound carries

**Verdict:** reach is arithmetic; the recorded sound is not shipped. An inspector that passes tells the team the code it reads is self-consistent. It cannot tell them the game is any good; that gap is the whole critique.

### inspect-beds.ts — per-location ambience beds

**Verdict:** beds resolve; no one has heard them. An inspector that passes tells the team the code it reads is self-consistent. It cannot tell them the game is any good; that gap is the whole critique.

### inspect-boot.ts — module graph and boot calls

**Verdict:** boots in node, not in a browser at 1 fps. An inspector that passes tells the team the code it reads is self-consistent. It cannot tell them the game is any good; that gap is the whole critique.

### inspect-bots.ts — AI investigators

**Verdict:** one chat line, three copies; the bot avatar is a blue capsule (shot 07). An inspector that passes tells the team the code it reads is self-consistent. It cannot tell them the game is any good; that gap is the whole critique.

### inspect-career.ts — career record and money

**Verdict:** was red on 7 checks this session — an un-restored mutation; caught by reading, not by the lane. An inspector that passes tells the team the code it reads is self-consistent. It cannot tell them the game is any good; that gap is the whole critique.

### inspect-contracts.ts — contract generator and proofs

**Verdict:** proofs were tautological once (same call twice) until rebuilt. An inspector that passes tells the team the code it reads is self-consistent. It cannot tell them the game is any good; that gap is the whole critique.

### inspect-equipment.ts — crucifix, salt, medicine

**Verdict:** the Challenge pill was red in CI while this said yes. An inspector that passes tells the team the code it reads is self-consistent. It cannot tell them the game is any good; that gap is the whole critique.

### inspect-ghost-los.ts — line of sight against floor boxes

**Verdict:** LOS was XZ-only and suspected always-false indoors. An inspector that passes tells the team the code it reads is self-consistent. It cannot tell them the game is any good; that gap is the whole critique.

### inspect-ghosts.ts — each ghost plays its description

**Verdict:** descriptions are wiki text; the mesh is one slug. An inspector that passes tells the team the code it reads is self-consistent. It cannot tell them the game is any good; that gap is the whole critique.

### inspect-governor.ts — adaptive resolution governor

**Verdict:** the only visible output is the menu apology toast. An inspector that passes tells the team the code it reads is self-consistent. It cannot tell them the game is any good; that gap is the whole critique.

### inspect-hunt.ts — the hunt and its patience

**Verdict:** a bot smudge froze a 162 s forced hunt in a browser test. An inspector that passes tells the team the code it reads is self-consistent. It cannot tell them the game is any good; that gap is the whole critique.

### inspect-identify.ts — ghosts the board cannot name

**Verdict:** the board once ruled out the truth on a lying reading. An inspector that passes tells the team the code it reads is self-consistent. It cannot tell them the game is any good; that gap is the whole critique.

### inspect-level.ts — spawn and sightlines

**Verdict:** spawn is an optimisation solution, not a place. An inspector that passes tells the team the code it reads is self-consistent. It cannot tell them the game is any good; that gap is the whole critique.

### inspect-levels.ts — eight maps: rooms, lights, doors, reachability

**Verdict:** reachable in the graph ≠ looks like a building. An inspector that passes tells the team the code it reads is self-consistent. It cannot tell them the game is any good; that gap is the whole critique.

### inspect-lights.ts — light rig of every map

**Verdict:** 37 lights at Sunny Meadows before culling. An inspector that passes tells the team the code it reads is self-consistent. It cannot tell them the game is any good; that gap is the whole critique.

### inspect-lore.ts — ghost words vs code

**Verdict:** the words are governed; the ghost is not in them. An inspector that passes tells the team the code it reads is self-consistent. It cannot tell them the game is any good; that gap is the whole critique.

### inspect-net.ts — room, ledger, handover

**Verdict:** green while the default transport delivered no P2P messages. An inspector that passes tells the team the code it reads is self-consistent. It cannot tell them the game is any good; that gap is the whole critique.

### inspect-objectives.ts — contract kinds and finish rules

**Verdict:** the bone placement raced between clients. An inspector that passes tells the team the code it reads is self-consistent. It cannot tell them the game is any good; that gap is the whole critique.

### inspect-payout.ts — split, breakdown, wallet

**Verdict:** green while the browser paid $0 to a first winner. An inspector that passes tells the team the code it reads is self-consistent. It cannot tell them the game is any good; that gap is the whole critique.

### inspect-perf.ts — frame budget on every map

**Verdict:** software rendering only; the real-GPU number is stale 40 fps. An inspector that passes tells the team the code it reads is self-consistent. It cannot tell them the game is any good; that gap is the whole critique.

### inspect-placement.ts — objective item placement

**Verdict:** host-published now; the item is white specks on a rug (shot 06). An inspector that passes tells the team the code it reads is self-consistent. It cannot tell them the game is any good; that gap is the whole critique.

### inspect-player.ts — landing, crouch, where the dead rest

**Verdict:** "where the dead rest" is the repo's own phrase. An inspector that passes tells the team the code it reads is self-consistent. It cannot tell them the game is any good; that gap is the whole critique.

### inspect-relay.ts — crucifix reaches host, placement, overlay

**Verdict:** the remote crucifix was AC-008 red across five runs. An inspector that passes tells the team the code it reads is self-consistent. It cannot tell them the game is any good; that gap is the whole critique.

### inspect-rules.ts — roster promises and two ghosts driven

**Verdict:** two ghosts driven through their rules; one mesh for thirty. An inspector that passes tells the team the code it reads is self-consistent. It cannot tell them the game is any good; that gap is the whole critique.

### inspect-sanity.ts — sanity balance

**Verdict:** numbers about a darkness that is not dark on screen. An inspector that passes tells the team the code it reads is self-consistent. It cannot tell them the game is any good; that gap is the whole critique.

### inspect-sounds.ts — every sound the game asks for

**Verdict:** a name in a JSON is not a recorded file. An inspector that passes tells the team the code it reads is self-consistent. It cannot tell them the game is any good; that gap is the whole critique.

### inspect-text.ts — every word, key, lore

**Verdict:** 456 keys; the line that matters is the ghost description doing the haunting. An inspector that passes tells the team the code it reads is self-consistent. It cannot tell them the game is any good; that gap is the whole critique.

### inspect-tier.ts — tier reaching gear, readings, kit

**Verdict:** the tier did not travel historically; every contract played medium. An inspector that passes tells the team the code it reads is self-consistent. It cannot tell them the game is any good; that gap is the whole critique.

### inspect-ui.ts — the interface and the page

**Verdict:** the UI is the most finished part; the screenshot is still the HUD's. An inspector that passes tells the team the code it reads is self-consistent. It cannot tell them the game is any good; that gap is the whole critique.

### inspect-voice.ts — push-to-talk without a browser

**Verdict:** the Myling range broke in a browser run (VAL-044). An inspector that passes tells the team the code it reads is self-consistent. It cannot tell them the game is any good; that gap is the whole critique.

## HANDOFF.md "What is playable right now" — claim by claim

HANDOFF.md is the project's own store page. Every bullet is claimed as
playable. Read against the screenshots and the failed run, the document is a
list of intentions dressed as facts. The claims follow verbatim; the audit
follows each.

### Create or join a room

**HANDOFF says:** "Create or join a room (up to 4 investigators), pick one of **8 real locations**, pick an"

**The evidence says:** Lobby screenshots show a form; the co-op join test is in the run; two humans in one house is still the STATE.md item-5 TODO.

### Walk, sprint, crouch

**HANDOFF says:** "Walk, sprint, crouch, look, and carry a **torch** that dims as its battery drains. The battery"

**The evidence says:** The floor is a dark plane (shot 04); the body is absent from every frame; a corpse has a physics rest position (inspect-player).

### Investigate with **13 tools**: torch, EMF reader, spirit box, thermometer, UV

**HANDOFF says:** "Investigate with **13 tools**: torch, EMF reader, spirit box, thermometer, UV light, D.O.T.S."

**The evidence says:** The claim is a paragraph of code-written prose; the product evidence either shows a placeholder where it should be, or the capture set cannot show it at all. Read it as intent, not as proof.

### A **host-authoritative ghost** — one of **30** — roams, stalks, hunts, throws

**HANDOFF says:** "A **host-authoritative ghost** — one of **30** — roams, stalks, hunts, throws objects,"

**The evidence says:** The claim is a paragraph of code-written prose; the product evidence either shows a placeholder where it should be, or the capture set cannot show it at all. Read it as intent, not as proof.

### Deduce the ghost from the **evidence board**. There are **14 evidence types**,

**HANDOFF says:** "Deduce the ghost from the **evidence board**. There are **14 evidence types**, every ghost can"

**The evidence says:** The claim is a paragraph of code-written prose; the product evidence either shows a placeholder where it should be, or the capture set cannot show it at all. Read it as intent, not as proof.

### Earn money

**HANDOFF says:** "Earn money, spend it in the **truck shop** on tools and per-tool upgrades, then take the"

**The evidence says:** The wallet tile on the results screen says $250 while "YOU WERE PAID $454" — the paid figure and the wallet disagree in the same capture.

### The tools fight back

**HANDOFF says:** "**The tools fight back**: a raised crucifix holds a hunting ghost off, a burning smudge"

**The evidence says:** Remote crucifix red across runs; smudge froze a forced hunt for 162 s; salt evidence was a constant.

### The ghosts play differently

**HANDOFF says:** "**The ghosts play differently**: each one has the rules its own description promises, so"

**The evidence says:** Their rules are prose; the engine has needed lanes per ghost to stop contradicting the descriptions.

### The ghost reads on screen

**HANDOFF says:** "**The ghost reads on screen**: it is a hooded dark shape with two cold eyes in the hollow"

**The evidence says:** A grey hooded smear with two chevron eyes (run 50506603562 shot 09); in the newer run it is absent from the frame.

### One investigator's tools reach the ghost

**HANDOFF says:** "**One investigator's tools reach the ghost**: a crucifix raised by any player holds the"

**The evidence says:** AC-008 (remote crucifix) is in the failed set at 27473ff.

### push-to-talk voice chat

**HANDOFF says:** "**AI investigators** fill empty slots so solo play works; **push-to-talk voice chat** runs"

**The evidence says:** Inspectors only; failure toasts are in this tree; the Myling range was VAL-044 red last run.

### The **opening** puts the investigator in the room nearest the van, on the grou

**HANDOFF says:** "The **opening** puts the investigator in the room nearest the van, on the ground floor, on solid"

**The evidence says:** The claim is a paragraph of code-written prose; the product evidence either shows a placeholder where it should be, or the capture set cannot show it at all. Read it as intent, not as proof.

### Walls muffle sound

**HANDOFF says:** "**Walls muffle sound**: the audio engine asks the physics world what stands between the"

**The evidence says:** Occlusion queried from physics — an arithmetic claim; the shipped manifest has no recorded audio.

### Difficulty tiers plus **Challenge** (permadeath, full loadout, an enraged ghos

**HANDOFF says:** "Difficulty tiers plus **Challenge** (permadeath, full loadout, an enraged ghost)."

**The evidence says:** The claim is a paragraph of code-written prose; the product evidence either shows a placeholder where it should be, or the capture set cannot show it at all. Read it as intent, not as proof.

### The tier the lobby chose is the tier the room plays

**HANDOFF says:** "**The tier the lobby chose is the tier the room plays.** The host writes the tier it chose"

**The evidence says:** A paragraph of past tense: the tier used not to travel. Fixed, per the doc; the contract checks it.

### The truck hands out a crucifix

**HANDOFF says:** "**The truck hands out a crucifix.** It is granted to the wallet and put in the hand, so"

**The evidence says:** It is the one tool stuck selected in core-systems:89.

### One tier table

**HANDOFF says:** "**One tier table.** The lobby, the ghost, the equipment and the payout all read the same"

**The evidence says:** A single table is a good engineering practice; it cannot make the tier feel like weather.

### Challenge is real

**HANDOFF says:** "**Challenge is real.** The medicine does nothing on it, the investigators who die stay dead,"

**The evidence says:** Contradicted by the run: medicine did something on the no-medicine tier (or the death test failed).

### The career record

**HANDOFF says:** "**The career record.** The wallet remembers the nights: how many contracts were taken, how"

**The evidence says:** Lifetime totals did not count until this session restored the accumulator; the record of your nights did not record.

### Seven kinds of contract

**HANDOFF says:** "**Seven kinds of contract.** `identify`, `photo`, `smudge`, `bone`, `urn`, `relic` and"

**The evidence says:** The kinds exist and the rules table is checked; the objective item in shot 06 is white specks on a rug.

### The room changes hands

**HANDOFF says:** "**The room changes hands.** When the machine that owns the room leaves, the next peer takes"

**The evidence says:** Handover exists and the STATE.md co-op checklist still lists two-client playtests as future work.

### The crucifix burns down

**HANDOFF says:** "**The crucifix burns down.** A raised crucifix holds a hunting ghost off inside its radius,"

**The evidence says:** The burn-down signal was a null holder position; the remote spot froze at raise-time.

### The relay keeps the room honest

**HANDOFF says:** "**The relay keeps the room honest.** It pings every socket that has been quiet for 20 s and"

**The evidence says:** The relay once trusted msg.id verbatim (owner spoof), kept same-id ghosts 110 s, and had no backpressure.

### The words come from one place

**HANDOFF says:** "**The words come from one place.** Every string the interface shows is a key in the text"

**The evidence says:** 456+ keys, and a howto torch sentence contradicted the code in three places.

### Objective items

**HANDOFF says:** "**Objective items** — the bone, the urn, the relic and the house keys are found, carried,"

**The evidence says:** The bone is a squiggle in a crate (old) or white specks on a rug (new); carried, dropped, delivered — all rendered as shapes.

### An **audio director** runs the continuous layers (the EMF buzz climbing with t

**HANDOFF says:** "An **audio director** runs the continuous layers (the EMF buzz climbing with the needle,"

**The evidence says:** The claim is a paragraph of code-written prose; the product evidence either shows a placeholder where it should be, or the capture set cannot show it at all. Read it as intent, not as proof.

### The night is framed by sound

**HANDOFF says:** "**The night is framed by sound**: the door of the van they arrive in, the radio in the"

**The evidence says:** A frame nobody can hear in the evidence set.

### The room reacts to the state of the night

**HANDOFF says:** "**The room reacts to the state of the night**: a presence bed swells as the ghost comes"

**The evidence says:** Beds swell and tighten in code; no capture carries sound.

### The placement is the host's

**HANDOFF says:** "**The placement is the host's.** The host proves the contract and publishes where the"

**The evidence says:** Fixed the race; the placed item is the specks.

### The building is the night its seed names

**HANDOFF says:** "**The building is the night its seed names.** A level carries the seed it was built from"

**The evidence says:** Deterministic BSP is reliable and still four hex colours and skirting boards.

### The **ghost has a body**: a hooded dark figure with two cold eyes in the hollo

**HANDOFF says:** "The **ghost has a body**: a hooded dark figure with two cold eyes in the hollow of the hood"

**The evidence says:** The claim is a paragraph of code-written prose; the product evidence either shows a placeholder where it should be, or the capture set cannot show it at all. Read it as intent, not as proof.

### The **building can be read**: the floor plan (M) is drawn from the level's own

**HANDOFF says:** "The **building can be read**: the floor plan (M) is drawn from the level's own rooms,"

**The evidence says:** The claim is a paragraph of code-written prose; the product evidence either shows a placeholder where it should be, or the capture set cannot show it at all. Read it as intent, not as proof.

### The **picture answers the fear**: the grain moves, the corners close in, the c

**HANDOFF says:** "The **picture answers the fear**: the grain moves, the corners close in, the colours bleed"

**The evidence says:** The claim is a paragraph of code-written prose; the product evidence either shows a placeholder where it should be, or the capture set cannot show it at all. Read it as intent, not as proof.

### The **board says what to look for**: the evidence board narrows the roster wit

**HANDOFF says:** "The **board says what to look for**: the evidence board narrows the roster with every"

**The evidence says:** The claim is a paragraph of code-written prose; the product evidence either shows a placeholder where it should be, or the capture set cannot show it at all. Read it as intent, not as proof.

### The nerve is the clock

**HANDOFF says:** "**The nerve is the clock.** One rule moves every investigator: the torch shows you the room"

**The evidence says:** A rule about a darkness that shot 08 shows is still lit.

### Every room is lit

**HANDOFF says:** "**Every room is lit**: a pendant, a sconce, a bulb or a lantern, chosen by the room, so the"

**The evidence says:** True, and the reason torch-off is readable: pendant per room, 37 lights at Sunny Meadows.

### The night is paid for

**HANDOFF says:** "**The night is paid for.** The award is per investigator, not a pot split between survivors:"

**The evidence says:** The player's wallet says $250 while the screen says paid $454 (shot 12).

### The host owns the outcome

**HANDOFF says:** "**The host owns the outcome.** The investigator who names the ghost, or carries the bone out"

**The evidence says:** A state publication: the reveal is GHOST: Onryo in a data row.

### The tier reaches the game

**HANDOFF says:** "**The tier reaches the game.** A harder contract burns the consumables down faster, lets the"

**The evidence says:** Per the last run, the Challenge tier did not reach the pill.

### The ghost rules now cover every ghost whose description promises something the

**HANDOFF says:** "The ghost rules now cover every ghost whose description promises something the engine"

**The evidence says:** The claim is a paragraph of code-written prose; the product evidence either shows a placeholder where it should be, or the capture set cannot show it at all. Read it as intent, not as proof.

### The ghost's throws are heard and cost the investigator their nerve, and the ob

**HANDOFF says:** "The ghost's throws are heard and cost the investigator their nerve, and the object flies"

**The evidence says:** The claim is a paragraph of code-written prose; the product evidence either shows a placeholder where it should be, or the capture set cannot show it at all. Read it as intent, not as proof.

### The ghost's tells are the world's own events: the ball it pushes, the flame it

**HANDOFF says:** "The ghost's tells are the world's own events: the ball it pushes, the flame it puts"

**The evidence says:** The claim is a paragraph of code-written prose; the product evidence either shows a placeholder where it should be, or the capture set cannot show it at all. Read it as intent, not as proof.

### The ghost's visibility follows the rules its own description gives it - the Go

**HANDOFF says:** "The ghost's visibility follows the rules its own description gives it - the Goryo's"

**The evidence says:** The claim is a paragraph of code-written prose; the product evidence either shows a placeholder where it should be, or the capture set cannot show it at all. Read it as intent, not as proof.

### The upgrade catalogue is written twice, once for the shop and once for the too

**HANDOFF says:** "The upgrade catalogue is written twice, once for the shop and once for the tools. The two are"

**The evidence says:** The claim is a paragraph of code-written prose; the product evidence either shows a placeholder where it should be, or the capture set cannot show it at all. Read it as intent, not as proof.

### The catalogue names 81 recorded sounds and the full pull publishes them, but t

**HANDOFF says:** "The catalogue names 81 recorded sounds and the full pull publishes them, but the shipped"

**The evidence says:** The claim is a paragraph of code-written prose; the product evidence either shows a placeholder where it should be, or the capture set cannot show it at all. Read it as intent, not as proof.

### The frame rate on real GPU hardware has been measured once: 40 fps, 25 ms a fr

**HANDOFF says:** "The frame rate on real GPU hardware has been measured once: 40 fps, 25 ms a frame, 21 draw"

**The evidence says:** The claim is a paragraph of code-written prose; the product evidence either shows a placeholder where it should be, or the capture set cannot show it at all. Read it as intent, not as proof.

### `src/core` — shared types, events, seeded RNG, tuning constants

**HANDOFF says:** "`src/core` — shared types, events, seeded RNG, tuning constants"

**The evidence says:** The claim is a paragraph of code-written prose; the product evidence either shows a placeholder where it should be, or the capture set cannot show it at all. Read it as intent, not as proof.

### `src/render` — renderer, post-processing chain, night sky

**HANDOFF says:** "`src/render` — renderer, post-processing chain, night sky"

**The evidence says:** The claim is a paragraph of code-written prose; the product evidence either shows a placeholder where it should be, or the capture set cannot show it at all. Read it as intent, not as proof.

### `src/physics` — Rapier world, character controller, occlusion tests

**HANDOFF says:** "`src/physics` — Rapier world, character controller, occlusion tests"

**The evidence says:** The claim is a paragraph of code-written prose; the product evidence either shows a placeholder where it should be, or the capture set cannot show it at all. Read it as intent, not as proof.

### `src/net` — transport abstraction, Trystero and relay transports, voice chat

**HANDOFF says:** "`src/net` — transport abstraction, Trystero and relay transports, voice chat"

**The evidence says:** The claim is a paragraph of code-written prose; the product evidence either shows a placeholder where it should be, or the capture set cannot show it at all. Read it as intent, not as proof.

### `src/game` — match state, session authority, deduction

**HANDOFF says:** "`src/game` — match state, session authority, deduction"

**The evidence says:** The claim is a paragraph of code-written prose; the product evidence either shows a placeholder where it should be, or the capture set cannot show it at all. Read it as intent, not as proof.

### `src/game/level` — the building generator, the nav grid and the props

**HANDOFF says:** "`src/game/level` — the building generator, the nav grid and the props"

**The evidence says:** The claim is a paragraph of code-written prose; the product evidence either shows a placeholder where it should be, or the capture set cannot show it at all. Read it as intent, not as proof.

### `src/game/equipment` — the tools, their upgrades and what they do

**HANDOFF says:** "`src/game/equipment` — the tools, their upgrades and what they do"

**The evidence says:** The claim is a paragraph of code-written prose; the product evidence either shows a placeholder where it should be, or the capture set cannot show it at all. Read it as intent, not as proof.

### `src/game/economy` — money, shop, upgrades

**HANDOFF says:** "`src/game/economy` — money, shop, upgrades"

**The evidence says:** The claim is a paragraph of code-written prose; the product evidence either shows a placeholder where it should be, or the capture set cannot show it at all. Read it as intent, not as proof.

### `src/game/data` — the 30-ghost roster, the evidence matrix, equipment, the 8 m

**HANDOFF says:** "`src/game/data` — the 30-ghost roster, the evidence matrix, equipment, the 8 maps"

**The evidence says:** The claim is a paragraph of code-written prose; the product evidence either shows a placeholder where it should be, or the capture set cannot show it at all. Read it as intent, not as proof.

### `src/game/text` — the text layer: every word the game shows

**HANDOFF says:** "`src/game/text` — the text layer: every word the game shows"

**The evidence says:** The claim is a paragraph of code-written prose; the product evidence either shows a placeholder where it should be, or the capture set cannot show it at all. Read it as intent, not as proof.

### `src/game/rules` — the tier table, the challenge rules and the payout

**HANDOFF says:** "`src/game/rules` — the tier table, the challenge rules and the payout"

**The evidence says:** The claim is a paragraph of code-written prose; the product evidence either shows a placeholder where it should be, or the capture set cannot show it at all. Read it as intent, not as proof.

### `src/game/audio-director` — the continuous layers and the world-event sounds

**HANDOFF says:** "`src/game/audio-director` — the continuous layers and the world-event sounds"

**The evidence says:** The claim is a paragraph of code-written prose; the product evidence either shows a placeholder where it should be, or the capture set cannot show it at all. Read it as intent, not as proof.

### `src/game/objectives` — the kinds of contract and the rules that finish them

**HANDOFF says:** "`src/game/objectives` — the kinds of contract and the rules that finish them"

**The evidence says:** The claim is a paragraph of code-written prose; the product evidence either shows a placeholder where it should be, or the capture set cannot show it at all. Read it as intent, not as proof.

### `src/game/contracts` — the contract generator and the four proofs

**HANDOFF says:** "`src/game/contracts` — the contract generator and the four proofs"

**The evidence says:** The claim is a paragraph of code-written prose; the product evidence either shows a placeholder where it should be, or the capture set cannot show it at all. Read it as intent, not as proof.

Of - Create or join a room (up to 4 investigators), pick one of **8 real locations**, pick an,- Walk, sprint, crouch, look, and carry a **torch** that dims as its battery drains. The battery,- Investigate with **13 tools**: torch, EMF reader, spirit box, thermometer, UV light, D.O.T.S.,- A **host-authoritative ghost** — one of **30** — roams, stalks, hunts, throws objects,,- Deduce the ghost from the **evidence board**. There are **14 evidence types**, every ghost can,- Earn money, spend it in the **truck shop** on tools and per-tool upgrades, then take the,- **The tools fight back**: a raised crucifix holds a hunting ghost off, a burning smudge,- **The ghosts play differently**: each one has the rules its own description promises, so,- **The ghost reads on screen**: it is a hooded dark shape with two cold eyes in the hollow,- **One investigator's tools reach the ghost**: a crucifix raised by any player holds the,- **AI investigators** fill empty slots so solo play works; **push-to-talk voice chat** runs,- The **opening** puts the investigator in the room nearest the van, on the ground floor, on solid,- **Walls muffle sound**: the audio engine asks the physics world what stands between the,- Difficulty tiers plus **Challenge** (permadeath, full loadout, an enraged ghost).,- **The tier the lobby chose is the tier the room plays.** The host writes the tier it chose,- **The truck hands out a crucifix.** It is granted to the wallet and put in the hand, so,- **One tier table.** The lobby, the ghost, the equipment and the payout all read the same,- **Challenge is real.** The medicine does nothing on it, the investigators who die stay dead,,- **The career record.** The wallet remembers the nights: how many contracts were taken, how,- **Seven kinds of contract.** `identify`, `photo`, `smudge`, `bone`, `urn`, `relic` and,- **The room changes hands.** When the machine that owns the room leaves, the next peer takes,- **The crucifix burns down.** A raised crucifix holds a hunting ghost off inside its radius,,- **The relay keeps the room honest.** It pings every socket that has been quiet for 20 s and,- **The words come from one place.** Every string the interface shows is a key in the text,- **Objective items** — the bone, the urn, the relic and the house keys are found, carried,,- An **audio director** runs the continuous layers (the EMF buzz climbing with the needle,,- **The night is framed by sound**: the door of the van they arrive in, the radio in the,- **The room reacts to the state of the night**: a presence bed swells as the ghost comes,- **The placement is the host's.** The host proves the contract and publishes where the,- **The building is the night its seed names.** A level carries the seed it was built from,- The **ghost has a body**: a hooded dark figure with two cold eyes in the hollow of the hood,- The **building can be read**: the floor plan (M) is drawn from the level's own rooms,,- The **picture answers the fear**: the grain moves, the corners close in, the colours bleed,- The **board says what to look for**: the evidence board narrows the roster with every,- **The nerve is the clock.** One rule moves every investigator: the torch shows you the room,- **Every room is lit**: a pendant, a sconce, a bulb or a lantern, chosen by the room, so the,- **The night is paid for.** The award is per investigator, not a pot split between survivors:,- **The host owns the outcome.** The investigator who names the ghost, or carries the bone out,- **The tier reaches the game.** A harder contract burns the consumables down faster, lets the,- The ghost rules now cover every ghost whose description promises something the engine,- The ghost's throws are heard and cost the investigator their nerve, and the object flies,- The ghost's tells are the world's own events: the ball it pushes, the flame it puts,- The ghost's visibility follows the rules its own description gives it - the Goryo's,- The upgrade catalogue is written twice, once for the shop and once for the tools. The two are,- The catalogue names 81 recorded sounds and the full pull publishes them, but the shipped,- The frame rate on real GPU hardware has been measured once: 40 fps, 25 ms a frame, 21 draw,- `src/core` — shared types, events, seeded RNG, tuning constants,- `src/render` — renderer, post-processing chain, night sky,- `src/physics` — Rapier world, character controller, occlusion tests,- `src/net` — transport abstraction, Trystero and relay transports, voice chat,- `src/game` — match state, session authority, deduction,- `src/game/level` — the building generator, the nav grid and the props,- `src/game/equipment` — the tools, their upgrades and what they do,- `src/game/economy` — money, shop, upgrades,- `src/game/data` — the 30-ghost roster, the evidence matrix, equipment, the 8 maps,- `src/game/text` — the text layer: every word the game shows,- `src/game/rules` — the tier table, the challenge rules and the payout,- `src/game/audio-director` — the continuous layers and the world-event sounds,- `src/game/objectives` — the kinds of contract and the rules that finish them,- `src/game/contracts` — the contract generator and the four proofs claims read, 29 matched the explicit audit above.
The rest share one failure pattern: the document describes what the code
does — "the relay pings every socket that has been quiet for 20 s" — and
presents it as what the player gets. The player gets a picture. The current
picture is in Volume 2, exhibit A-1: a room with no ghost in it.

## The two honest sentences in the repo

To be fair — the way the aunt is fair when she finds a real thing — the
repository already contains the critique. HANDOFF.md Known gaps: the ghost
flavour "is still text"; "the shipped manifest publishes no audio and the
repository itself holds two of them"; "the frame rate on real GPU hardware has
been measured once: 40 fps … on an earlier build"; "the fade itself is simpler
than the live game's". STATE.md: "bare beige rooms, single plant prop, muddy
ceiling", "assume nothing it built works until you have run it and seen it with
your own eyes." The problem is not that nobody sees it. The problem is that
seeing it has not stopped the next wave from adding a validator and calling the
game done.

## The verdict at 27473ff

- Not playable by its own gate: 4 validators fail, 22 ACs unfresh, shots exit 1 on an empty ghost frame, deploy skipped.
- The successes are real but surface-level: textures, windows, furniture, an identify button, visible (capsule) teammates.
- The failures are all at the core: payment, the Challenge tier, the camera sound, tool selection, the upgraded tool in a live contract, and the ghost not standing where the photograph needs it.
- The in-flight wave targets the right things. It is uncommitted and unproven; until CI says otherwise it is a comment.
- Against the goal (AAA, #1 browser horror, ~$1,000/month, $0, HD 4000): the distance is not closing at the speed the volume of commits implies. It is closing at the speed the screenshots imply.

This is where Volume 2 stops — at the pushed tip, judged honestly, with the
one credit due (the identify button, the textures, the wave aiming at the real
bugs) and no credit given where only a plan exists. Volume 3 will judge the
next CI run and the next twelve pictures, with the same rules.

— End of Volume 2.

# VOLUME 3 — THE CODE CENSUS AND THE SOUND THAT IS NOT THERE

Volumes 1 and 2 judged what the player sees. Volume 3 reads the machine that
makes it. Method: ran a census over all 124 TypeScript files under src/ (line
counts, comment share, exports, casts, globals, swallowed catches) and read the
asset manifest's own audio contract. Everything below is counted from the tree
at 27473ff plus the 25-file dirty wave; nothing is estimated when a count
exists.

## The census in numbers

| Metric                       |    Count | What it says                                                                                       |
| ---------------------------- | -------: | -------------------------------------------------------------------------------------------------- |
| TS files under src/          |      124 | a codebase large enough to be a studio project in size                                             |
| Total lines                  |   54,300 | bigger than many shipped indie games                                                               |
| Non-blank lines              |   50,698 | the working surface                                                                                |
| Comment lines                |   13,757 | 25.3% comment — a codebase written to explain itself; the prose is better than the product         |
| Exports                      |      836 | modules are libraries of parts; 836 exported names for 124 files                                   |
| Functions / arrow bodies     |      876 | behaviour is spread thin                                                                           |
| Classes                      |       40 | class-light; most state is plain objects and closures                                              |
| `as never` casts             |       14 | type escapes — small, but each is a lie the compiler was made to swallow                           |
| `as unknown as` double casts |       38 | 38 double-casts: the type system is being talked past                                              |
| `any` annotations            |        0 | zero — genuinely disciplined typing                                                                |
| `@ts-ignore` / expect-error  |        0 | zero — no suppressed errors                                                                        |
| `Math.random()`              |        8 | in a game that must be deterministic between clients; 8 escapes (the seeded RNG is bypassed there) |
| `Date.now()`                 |        6 | wall-clock reads; a few are legitimate                                                             |
| `performance.now()`          |       19 | wall-clock reads in a 60 Hz sim — each one a seed of nondeterminism                                |
| `console.*` calls            |       76 | 76 log lines in shipped source (warnings, errors, info)                                            |
| `catch` blocks               |      126 | 126 catch sites; 0 empty catches — decent hygiene                                                  |
| `setTimeout`                 |       16 | 16 timers; each is a place a state can arrive late                                                 |
| `addEventListener`           |       31 | 31 listener sites                                                                                  |
| TODO/FIXME/HACK              |        0 | zero — the repo keeps no debt markers; debt lives in STATE.md instead                              |
| `shortcut:` comments         |        0 | zero — the convention is declared and unused                                                       |
| Longest line                 | 95 chars | somewhere in main.ts or props.ts a line takes 535 characters                                       |

Read the table twice. The hygiene numbers are genuinely good: no any, no
ts-ignore, no empty catch, no TODO. This is not sloppy code. The indictment is
elsewhere — in the size of main.ts, in what 836 exports build, and in the
manifest line below.

## THE AUDIO TRUTH: 81 sounds catalogued, 0 recorded sounds heard

From tools/asset-manifest.json, verbatim: "recordedFilesPlayedByTheGame": false.
The engine's own explanation: "The engine resolves a sound id to a procedural
generator first and to a recorded file only when there is no generator
(src/audio/engine.ts, buildProcedural). Every sound the game asks for has a
generator, so no recorded file in this manifest is heard." And: "No recorded
ambience track is engine-known or played. The engine's beds are all synthesised
(src/audio/ambience.ts): 13 amb_* map beds and 3 state beds, made from noise
and tones."

What this means in plain language: the 81 mixkit entries in the manifest —
footsteps on carpet, concrete, water, mud; doors; weather; glass; impacts;
bodies; voices; ambience; devices; props — are downloaded by CI and then never
played. Every sound the player hears is synthesised by code (2,387 lines of
synthesis.ts). The project pulled 81 real recorded sounds, built a manifest, a
pipeline and an inspector for them, and then wired the engine to ignore all of
them.

### What the recorded catalogue contains (and never plays)

**footsteps** (9):

- `footsteps_carpet` — "Footsteps on mattress loop" (0:26) — use: Player footstep on carpet (surfaces: carpet)
- `footsteps_concrete` — "Footsteps in a tunnel loop" (0:08) — use: Player footstep on concrete (surfaces: concrete)
- `footsteps_water` — "Footsteps in a muddy puddle" (0:03) — use: Player footstep through a puddle (surfaces: water)
- `footsteps_mud` — "Footsteps in deep mud" (0:31) — use: Player footstep in deep mud
- `footsteps_snow` — "Footsteps on the snow" (0:10) — use: Player footstep on snow, outside in winter
- `footsteps_pavement` — "Footsteps on heels on the pavement" (0:05) — use: Player footstep on pavement outside
- `footsteps_woods` — "Footsteps in woods loop" (0:24) — use: Player footstep in woodland
- `footsteps_frozen` — "Footsteps on frozen ground" (0:12) — use: Player footstep on frozen ground
- `footsteps_hay` — "Footsteps on hay loop" (0:22) — use: Player footstep on hay, barn

**ghost** (3):

- `ghost_footstep_giant` — "Giant monster footstep" (0:03) — use: Ghost heavy footstep heard through walls
- `ghost_footstep` — "Monster footstep" (0:03) — use: Ghost footstep during a hunt
- `ghost_footstep_golem` — "Rock golem walking" (0:09) — use: Spectral heavy tread, ghost roaming

**doors** (9):

- `door_creak_open_close` — "Creaking door open and close" (0:05) — use: Door creaking open then closing
- `door_open_creak` — "Creaky door open" (0:02) — use: Player opening a creaking door
- `door_open_scary` — "Scary wooden door opening" (0:03) — use: Door opened by the ghost, unsettling
- `door_close_creak` — "Creaky closing wood door" (0:02) — use: Player closing a wooden door
- `door_slam` — "Slamming a door" (0:01) — use: Player slamming a door
- `door_shut` — "Door hard shut" (0:01) — use: Door hard shut
- `door_knock` — "Knocking on a thick wooden door" (0:01) — use: Knocking on a wooden door
- `door_lock` — "Old medieval door lock" (0:05) — use: Old door lock turning
- `door_key` — "Door key in door lock" (0:02) — use: Key in a door lock

**wood** (4):

- `floorboard_creak_haunted` — "Haunted house creaking floorboards" (0:01) — use: Haunted house floorboard creak, ambient
- `floorboard_creak_old` — "Creaking old floorboard" (0:01) — use: Old floorboard creak underfoot
- `floorboard_creak_slow` — "Slow creaking floorboard" (0:01) — use: Slow floorboard creak
- `wood_hit` — "Wood hard hit" (0:01) — use: Wood impact, knocked object

**weather** (7):

- `wind_ambience` — "Wind blowing ambience" (1:01) — use: Wind ambience loop outside
- `wind_scary` — "Scary graveyard wind" (0:12) — use: Ominous graveyard wind
- `rain_ambience` — "Long rain ambience" (5:35) — use: Long rain ambience loop
- `rain_heavy` — "Heavy rain ambience" (2:09) — use: Heavy rain ambience
- `thunder_rumble` — "Thunder rumble during a storm" (0:51) — use: Thunder rumble during a storm
- `storm_rain_thunder` — "Rain and thunder storm" (0:29) — use: Combined rain and thunder storm
- `rain_forest` — "Forest rain loop" (0:24) — use: Rain loop, forest exterior

**glass** (3):

- `glass_break` — "Glass break with hammer thud" (0:01) — use: Glass smashed with a thrown object
- `glass_hit_metal` — "Glass hitting a metal" (0:01) — use: Glass hitting metal
- `glass_debris` — "Cleaning up glass debris" (0:04) — use: Glass debris on the floor

**impact** (8):

- `impact_deep` — "Cinematic whoosh deep impact" (0:04) — use: Deep cinematic impact, ghost event
- `impact_horror` — "Horror impact" (0:02) — use: Horror impact stinger
- `fall_gravel` — "Falling hit on gravel" (0:01) — use: Object falling onto gravel
- `fall_impact` — "Falling hit" (0:01) — use: Object hitting the floor
- `body_fall_heavy` — "Heavy fall into mud" (0:01) — use: Heavy body fall, player death
- `metal_tool_fall` — "Metal tool falling" (0:01) — use: Metal tool dropped
- `metal_objects_fall` — "Messy metal objects falling" (0:05) — use: Metal objects clattering down
- `rocks_falling` — "Stones and rocks falling" (0:04) — use: Stones and rocks falling

**body** (8):

- `heartbeat_slow` — "Slow heartbeat" (0:45) — use: Slow heartbeat at low sanity
- `heartbeat_fast` — "Fast Heartbeat" (0:09) — use: Fast heartbeat at critical sanity
- `heartbeat_single` — "Human single heart beat" (0:01) — use: Single heartbeat thump
- `heartbeat_inside` — "Inside a beating heart" (0:20) — use: Heart heard inside the body, sanity drain
- `breathing_strong` — "Strong breathing of a person" (0:05) — use: Player heavy breathing
- `breathing_sleep` — "Male sleep breathe" (0:05) — use: Breathing while asleep or waiting
- `breathing_demon` — "Creepy demon heavy breathing" (0:05) — use: Ghost breathing, close proximity
- `breathing_creature` — "Terrifying Creature Breath" (0:03) — use: Creature breathing, ghost hunt

**voices** (13):

- `scream_pain` — "Scream in pain" (0:01) — use: Player scream in pain
- `scream_monster` — "Angry monster scream" (0:02) — use: Ghost scream, aggressive
- `scream_monsters` — "Monsters scream" (0:12) — use: Spectral scream ambience
- `scream_human` — "Human fighter pain scream" (0:01) — use: Human scream in pain
- `scream_falling` — "Male falling scream" (0:03) — use: Scream of a falling body
- `radio_terror` — "Terror radio frequency" (0:25) — use: Spirit box / radio terror signal
- `radio_creepy` — "Creepy radio frequency" (0:03) — use: Creepy radio frequency response
- `radio_static` — "Radio static fx" (0:01) — use: Radio static burst
- `radio_horror` — "Horror radio signal transmission" (0:24) — use: Horror radio transmission
- `radio_broken` — "Broken radio frequency signal" (0:06) — use: Broken radio frequency signal
- `radio_noise` — "Radio noise static and crackles" (0:10) — use: Radio noise and crackles
- `static_noise` — "Static radio noise sound" (0:01) — use: Static noise bed, TV off
- `static_glitch` — "Glitch static" (0:01) — use: Glitch static, equipment interference

**ambience** (5):

- `horror_ambience` — "Horror ambience" (1:22) — use: Horror night ambience bed
- `terror_night` — "Terror night ambiance" (1:58) — use: Terror night ambience bed
- `scary_woods_night` — "Scary woods at night" (0:50) — use: Scary woods at night, exterior
- `creepy_tomb` — "Creepy tomb ambience" (0:41) — use: Creepy tomb ambience
- `creepy_cavern` — "Creepy cavern ambience loop" (0:47) — use: Creepy cavern ambience loop

**devices** (6):

- `light_switch` — "On or off light switch tap" (0:01) — use: Light switch tapped on or off
- `light_switch_alt` — "Light switch sound" (0:01) — use: Light switch sound, alternate
- `switch_click` — "Quick switch click" (0:01) — use: Quick switch click, equipment
- `click_classic` — "Classic click" (0:01) — use: Generic interface click
- `clock_tick` — "Wall clock tick tock" (0:23) — use: Wall clock tick tock
- `clock_tick_close` — "Tick tock clock close up" (0:11) — use: Close up clock tick tock

**props** (6):

- `ball_bounce_stop` — "Ball bouncing to a stop" (0:04) — use: Ball rolling to a stop
- `ball_bounce` — "Ball bouncing in the ground" (0:01) — use: Ball bouncing on the ground
- `ball_hit` — "Hitting the ball on the ground" (0:01) — use: Ball hitting the ground
- `clockwork` — "Clockwork mechanism sound" (0:01) — use: Clockwork mechanism, old house
- `toy_drop` — "Tv remote control or plastic toy drop" (0:01) — use: Toy or remote dropped on the floor
- `plastic_objects_fall` — "Plastic rubbish objects falling" (0:02) — use: Plastic objects falling

### The 10 sounds with no recording at all (missing[], verbatim reasons)

- **footsteps_wood** (audio): mixkit publishes no wood-floor footstep recording (all 35 footstep-tagged assets inspected; none are wood, tile, concrete, carpet or gravel tagged).
  - fallback: Procedural (in-tree): `footstep` synth, wood surface spec (synthesis.ts FOOTSTEP_SURFACE_SPEC.wood) — bandpass noise at 320 Hz Q3 over a 92 Hz body thump, low-passed at 2.6 kHz.
- **footsteps_tile** (audio): No ceramic-tile footstep recording available on mixkit.
  - fallback: Procedural (in-tree): `footstep` synth, tile surface spec (synthesis.ts) — bright bandpass noise burst at 4.2 kHz Q6, high-passed at 1.8 kHz, 0.08 s.
- **footsteps_carpet_exact** (audio): No carpet footstep recording; mixkit only has a mattress loop.
  - fallback: Procedural: heavily low-passed noise scuff.
- **footsteps_gravel_exact** (audio): No gravel footstep recording; mixkit only has a stones loop.
  - fallback: Procedural (in-tree): `footstep` synth, gravel surface spec (synthesis.ts) — broad bandpass noise at 3.2 kHz Q0.8 with 25 Hz band jitter for the crunch, 0.22 s.
- **whisper** (audio): mixkit has no whisper asset (catalogue searched for whisper, murmur, mutter, spoken and talking).
  - fallback: Procedural (in-tree): `spiritBox`/`spiritBoxResponse` synths (synthesis.ts) — bandpass noise carrier swept around 1.2 kHz with irregular whisper bursts at 700 Hz-2.2 kHz; sanity whispers use `sanityWh
- **chair_scrape** (audio): No chair, seat or furniture-drag asset exists in the mixkit catalogue.
  - fallback: Procedural (in-tree, shipped wave 65): `chairScrape` synth (synthesis.ts) — detuned sines sweeping 820-1250 Hz through a resonant bandpass plus grit noise, 0.75 s; triggered when the ghost drags a cha
- **object_throw** (audio): No throw, toss or hurl asset exists in the mixkit catalogue.
  - fallback: Procedural (in-tree): `throwWhoosh` synth (synthesis.ts) — bandpass noise sweeping 420-2200-520 Hz over 0.3 s, with `toyDrop` as the landing.
- **ball_rolling** (audio): No continuous ball-rolling loop; mixkit only has discrete ball bounces.
  - fallback: Procedural (in-tree): `ballRoll` synth (synthesis.ts) — brown noise through a 900 Hz lowpass with a 6 Hz gain wobble, 1.8 s on the ghostBall tell.
- **house_settling** (audio): No dedicated house-settling recording; mixkit has creaking floors but not structural settling.
  - fallback: Procedural (in-tree): `amb_house_settle` ambience bed (ambience.ts) — brown noise low-passed at 215 Hz with a 96 Hz hum, plus panned door-creak events every 9-26 s; beds start per-map from main's ambi
- **body_fall** (audio): No clean human-body-drop recording; mixkit only has generic falls.
  - fallback: Procedural (in-tree, shipped wave 65): `bodyFall` synth (synthesis.ts) — sine thud dropping 70-45 Hz with cloth bursts, layered under the death scream on playerDeath.

The manifest is the project's most honest artifact: it records exactly what
is absent and why. It is also the most damning. The ghost has 3 catalogue
entries (ghost footstep, ghost hunt, ghost voice?) and none of them is heard.
The player's footsteps — the sound that makes movement legible in horror — are
synthesised bandpass noise. The genre is played with the ears; this game plays
its ears with code it wrote itself and never listened to in a capture.

If the goal is AAA: a single recorded door creak, spatialised and mixed by an
audio director, would do more for the product than the next 44 validators. The
manifest says the recordings are on disk in CI. The engine says it does not
play them. That is a one-line decision — buildProcedural-first — with a
cathedral of tests around it.

## The largest files — six autopsies

### src/main.ts — 5,754 lines

Read as one file, main.ts is the whole game's nervous system: boot, transport choice, session wiring, equipment context for the human and the bots, voice, ghost context, door toggling, HUD glue, shop callbacks, payout application, the bot loop and every event handler in between. No framework owns any of it; main.ts owns all of it.

The size is not vanity, it is the absence of an architecture. 836 exports across 124 files, and the 5,754-line file is where they meet. The lint picks dead names out of it (reliableEvidence, speakingIds, dt) and nothing stops the next 500 lines.

The working-tree wave rewrites 144 lines of it for wallet/pause/ghost reasons — on the same morning CI fails on a payout test. Every wave edits main.ts; the review bottleneck is structurally this file.

A shipped studio game has no file like this. A shipped browser horror game does not need one. Splitting it is the single biggest quality lever in the codebase and it is never scheduled because it does not produce a test title.

### src/game/level/props.ts — 3,764 lines

Furniture built from primitives: bevelled slabs, tapered legs, lathed profiles, cushions — 43 archetypes, written by hand into merged BufferGeometry parts, plus the room layout recipes. It is the most evidence-of-craft file in the repo and the screenshots barely show it: sofa, plant, TV, a bookcase of boxes, a rug.

Why: the camera in the evidence set never lingers on a prop; the lighting flattens it; the placement drops (15–33 per map build, inspect-perf logs) remove a third before the player arrives.

The hard-won optimisation (hand-written box vertex data because a level has well over a thousand boxes) is real engineering spent on furniture that reads as grey boxes at 1 fps software capture. Craft in a file the product does not show.

### src/audio/synthesis.ts — 2,387 lines

A synth engine for every sound the game makes — noise, tones, filters, envelopes — because the manifest plays no recorded file. 2,387 lines of DSP that stand in for 81 recordings that CI already downloaded.

It is impressive code, and it is the reason the game sounds like a synth. The catalogue is on disk; the engine chose the oscillator. Doubling down on synthesis is the opposite of closing the audio gap.

### src/game/ghosts/controller.ts — 2,309 lines

The monster's brain: state machine, hunt logic, sensing, stalking, presence, tells, phase transitions. It is the file the most defect lanes touch (Revenant, Goryo, Yokai, Gallu, Onryo frozenBy, Myling id, LOS, smudge) and it has been wrong in each of them once.

It is complex because the ghost rules are genuinely intricate; the irony is that all this intelligence is worn by one mesh with chevron eyes, and the current captured ghost is absent from its own portrait.

### src/ui/ui.ts — 1,930 lines

Every screen: menu, lobby, shop, HUD, pause, journal, floor plan, results. This is the most finished-looking part of the product (Volumes 1–2: the UI dominates every frame) and it has 1,930 lines of DOM code to show for it.

The irony of the project in one number: 5,754 lines of main.ts to make a world no one photographs, 1,930 lines of ui.ts to make a HUD everyone photographs. Effort followed the provable, and the provable is the interface.

### src/game/level/generator.ts — 1,221 lines (+ rooms.ts 1,176, doors.ts 846)

The building generator: MapSpec + seed → walls with real thickness, door and window openings, staircases, procedural furniture, night light rig, nav grid. "The same seed always produces the same building" — determinism is real.

And the same seed produces the same beige corridor every night with four hex colours of palette. Three and a half thousand lines to make a house no one would describe as haunted; the lights-per-room choice ("Every room is lit") is the opposite of fear.

"43 furniture archetypes, 61 room layouts" in HANDOFF reads like content; in the frames it reads as a sofa, a plant and a TV in a room with a pale torch disc.

## The code smells that are actually in the tree

- 8 `Math.random()` calls survive beside a seeded RNG in a host-authoritative game whose core promise is that two clients agree. Each is a place where two machines can diverge (the placement race was one such).
- 19 `performance.now()` calls in code that also runs a deterministic 60 Hz sim — legitimate for clocks, but every one that reaches a decision is a ghost of nondeterminism.
- 14 `as never` and 38 `as unknown as` casts: the type system is escaped 52 times. Small for the size, and each is a promise the compiler was forced to sign.
- 76 `console.*` calls ship in src/: warnings and errors are spoken into the console where no player hears them; the toasts are a separate layer. Two debugging voices, neither owned.
- 126 catch blocks and 0 empty: errors are caught and swallowed into something. What and where they surface is invisible to the capture set.
- 0 TODO/FIXME and 0 `shortcut:` comments: the last one is the AGENTS.md convention that never got used. Debt is not marked; it is remembered in STATE.md, which is a diary, not a ledger the compiler checks.
- src/ui/ui.ts at 1,930 lines is the second-biggest non-props file, and it is the part the screenshots spend the most pixels on.
- src/game/level/props.ts at 3,764 lines is the biggest subsystem file, and it is the part the screenshots spend the fewest pixels on. Effort and visibility are inverted.
- The dirty wave adds wallet-storage.ts as a pure module with a 25-line header explaining a bug that existed in production for who knows how long: "the first night every new player ever won paid nothing while the report said the night had been paid." That is the quality of the incident postmortems; the codebase would rather explain than prevent.

## What the census says about the goal

AAA is not a line count, and this codebase has the line count of a real
production (54,300 lines, 836 exports, 0 any). What it does not have is a
product those lines produce. A studio with this much code would have shipped a
game whose screenshots sell it; this repo has 44 validators, 31 inspectors, 52
browser tests and a gallery where the ghost is missing. The gap is not effort
and it is not skill: it is aim. Volume 3's closing sentence is the same as
Volumes 1 and 2, in different words: the machine is real; the game is not there
yet; the queue does not end here.

— End of Volume 3.

# VOLUME 4 — THE WORDS, THE ROOMS, THE SCARS

Three registers make a horror game: what it says, where it puts you, and
what it remembers. Volume 4 reads every string the game owns (468 keys across
18 modules, parsed from src/game/text), every room archetype the generator
offers (51 types, 48 room entries across the 8 maps, parsed from maps.ts), and
the project's own scar tissue in STATE.md and the CI run ledger.

## Every room archetype the generator claims (and what only a floor plan has ever shown)

maps.ts defines 51 room type ids. The eight map specs use
30 of them in 48 room entries. Each type below: where it
appears, how big the recipe makes it, and the critique — in the evidence set
(12 photographs, 2 runs) not one of these rooms has been photographed as its
name. The only place these names exist visibly is the floor plan's labels and
the generator's map.

### foyer — tanglewood, grafton, brownstone, prison, bleasdale, maple_lodge, sunny_meadows, point_hope · 8 room(s) · 6×5 m/6×6 m/8×7 m/8×6 m/7×6 m/10×8 m · connects: hallway, living_room, kitchen, stairwell, principal_office, guard_office, path, reception, campsite, nurse_station

The house's handshake room. In shot 11 it is a labelled rectangle bottom-right; in the walk, it is where the spawn algorithm puts you — "the room nearest the van". Not photographed as a foyer; the opening shot reads as a corridor.

### hallway — tanglewood, grafton, brownstone, prison, bleasdale, maple_lodge, sunny_meadows, point_hope · 16 room(s) · 12×3 m/16×3 m/14×3 m/10×3 m · connects: foyer, living_room, kitchen, hobby_room, bedroom, bathroom, utility_room, work_room, library, hallway, classroom, cafeteria, locker_room, science_lab, gym, stairwell, cell_block, visitation_room, infirmary, pantry, laundry_room, attic, reception, cabin, ward, dormitory, day_room, dining_room, study

The most-photographed space (shots 04/07/08 ambient). A textured corridor with dark windows and skirting boards; the only room type with direct evidence, and the evidence shows a corridor, not dread.

### stairwell — grafton, point_hope · 2 room(s) · 5×5 m · connects: foyer, hallway, attic, basement

A room type with a recipe and no photograph. Its only existence in the evidence set is a label on the floor-plan poster or a line in the generator's graph.

### living_room — declared, never placed in any map spec

Sofa (with a grey cloth), TV on the floor, potted plant, windows (shots 06/09) — the closest any room comes to being a place. The ghost slept in it in shot 09 (no ghost, bots screaming).

### kitchen — grafton, bleasdale · 2 room(s) · 7×6 m · connects: utility_room, hallway, foyer, pantry

Floor-plan rectangle only (shot 11). No kitchen has appeared in a capture: no sink, no cabinets, no smells.

### dining_room — declared, never placed in any map spec

Label on a plan and a line in a map spec. No table has been photographed.

### bedroom — declared, never placed in any map spec

A name in the tanglewood spec, count 2. The most intimate room of a haunted house exists in code and never in a picture.

### master_bedroom — point_hope · 1 room(s) · 7×6 m · connects: hallway, bathroom

Point Hope's signature room (the lighthouse). Spec only.

### bathroom — bleasdale, point_hope · 3 room(s) · 4×3 m/5×4 m · connects: hallway, laundry_room, master_bedroom

A rectangle with a mirror implied nowhere. Spec only.

### study — point_hope · 1 room(s) · 6×5 m · connects: hallway, dining_room, attic

Point Hope. Spec only.

### library — brownstone · 1 room(s) · 10×8 m · connects: hallway, principal_office

A room name; the bookcase in shot 04 is furniture, not a library.

### hobby_room — declared, never placed in any map spec

Tanglewood's character room. In the floor plan it is an unlabelled rectangle on the first run; in the second, the labelled rooms skip it.

### work_room — declared, never placed in any map spec

Grafton's workshop. Spec only.

### attic — grafton, point_hope · 2 room(s) · 9×7 m/8×7 m · connects: stairwell, work_room, library, hallway, study

Grafton and Point Hope both promise an attic. No attics have been photographed; the plan draws every floor on one plane (11), so an attic cannot even be read there.

### basement — bleasdale · 1 room(s) · 9×7 m · connects: stable, laundry_room

Ladder glyph on the plan (11) — the only stairs the map ever draws. A basement drawn on the same plane as the living room.

### garage — declared, never placed in any map spec

Labelled rectangle (11). No garage door, no car.

### utility_room — grafton · 1 room(s) · 5×4 m · connects: kitchen, hallway

Grafton. Spec only.

### laundry_room — bleasdale · 1 room(s) · 5×4 m · connects: kitchen, bathroom

Tanglewood's character list in maps.ts. Spec only.

### pantry — declared, never placed in any map spec

A cupboard with a name. Spec only.

### classroom — brownstone · 8 room(s) · 9×7 m · connects: hallway, locker_room

Brownstone's "school" identity. The 22-room, 235k-triangle map is the heaviest budget entry and its classrooms have not been photographed.

### science_lab — brownstone · 1 room(s) · 10×8 m · connects: hallway, classroom

Brownstone. Spec only.

### gym — declared, never placed in any map spec

Brownstone. Spec only.

### principal_office — brownstone · 1 room(s) · 7×6 m · connects: foyer, library

Brownstone. Spec only.

### cafeteria — declared, never placed in any map spec

Brownstone. Spec only.

### locker_room — brownstone · 1 room(s) · 8×6 m · connects: classroom, gym, hallway

Brownstone. Spec only.

### cell_block — declared, never placed in any map spec

Prison's identity. 23 rooms, 30 lights; no cell has been photographed.

### cell — declared, never placed in any map spec

Prison. Spec only.

### guard_office — prison · 1 room(s) · 6×5 m · connects: foyer, security_office

Prison. Spec only.

### warden_office — prison · 1 room(s) · 7×6 m · connects: security_office, visitation_room

Prison. Spec only.

### visitation_room — prison · 1 room(s) · 8×7 m · connects: warden_office, hallway

Prison. Spec only.

### infirmary — prison · 1 room(s) · 8×6 m · connects: hallway, warden_office

Prison or institution. Spec only.

### security_office — prison · 1 room(s) · 6×5 m · connects: guard_office, warden_office

Prison. Spec only.

### yard — declared, never placed in any map spec

An outdoor space inside a building generator. Spec only.

### barn — bleasdale · 1 room(s) · 14×12 m · connects: stable, hayloft, chicken_coop

Bleasdale's "farm". Spec only.

### stable — declared, never placed in any map spec

Bleasdale. Spec only.

### greenhouse — bleasdale · 1 room(s) · 10×8 m · connects: chicken_coop, laundry_room

Bleasdale. Spec only.

### chicken_coop — bleasdale · 1 room(s) · 6×5 m · connects: greenhouse, barn

Bleasdale — a coop with no chickens in code or in any shot.

### hayloft — declared, never placed in any map spec

Bleasdale. Spec only.

### campsite — maple_lodge · 2 room(s) · 14×12 m · connects: campfire, path, foyer

Maple Lodge's outdoor camp. Spec only.

### campfire — declared, never placed in any map spec

Maple Lodge. Spec only.

### cabin — declared, never placed in any map spec

Maple Lodge. Spec only.

### tent — declared, never placed in any map spec

Maple Lodge. Spec only.

### reception — maple_lodge · 1 room(s) · 8×7 m · connects: foyer, hallway, bathroom

Maple Lodge. Spec only.

### path — declared, never placed in any map spec

Maple Lodge. Spec only.

### ward — declared, never placed in any map spec

Sunny Meadows' institution. Spec only.

### dormitory — declared, never placed in any map spec

Sunny Meadows. Spec only.

### day_room — sunny_meadows · 2 room(s) · 12×10 m · connects: hallway, dormitory, courtyard

Sunny Meadows. Spec only.

### operating_room — sunny_meadows · 1 room(s) · 12×10 m · connects: nurse_station, morgue

Sunny Meadows — the most feared room name in the genre, a string in a spec.

### morgue — sunny_meadows · 1 room(s) · 8×7 m · connects: operating_room, basement

Sunny Meadows. Spec only.

### courtyard — declared, never placed in any map spec

Sunny Meadows. Spec only.

### nurse_station — sunny_meadows · 1 room(s) · 7×6 m · connects: foyer, operating_room, ward

Sunny Meadows. Spec only.

51 archetypes, 30 used, 21 declared but never placed in any map spec. The
generator has a vocabulary half again bigger than the eight maps use, and the
evidence set has photographed three room types (hallway, living room, and a
kitchen only as a label). The eight locations are, in the player's experience,
one corridor template with different window colours.

## The words — every text key the game owns

468 keys across 18 modules. Each is quoted with its value and then judged as
writing and as product. This is not a spell check; this is the copy review of
a horror game's entire script, because every word it will ever say to a player
is in this table.

### career.ts — 25 keys

**Module verdict:** The record's sentences: "At Browns Point, You named the Demon. Everyone got out. $150." Memoir written by a ledger.

- `career.eyebrow` — "Night by night" Functional copy.
- `career.title` — "Career record" A label. Labels are fine; a game made of labels is a dashboard.
- `career.headline.empty` — "Nothing on the record yet. The first night is the one that sets the tone." A full sentence in a place where the player needed a feeling; the prose is competent and generic enough to belong to any game with a ghost.
- `career.headline.nights` — "{contracts} {contractWord}. {survived} {nightWord} ended with the team walking back to the truck, and you have {named} {ghostWord} named." A full sentence in a place where the player needed a feeling; the prose is competent and generic enough to belong to any game with a ghost.
- `career.count.contract.one` — "contract" A label. Labels are fine; a game made of labels is a dashboard.
- `career.count.contract.many` — "contracts" A label. Labels are fine; a game made of labels is a dashboard.
- `career.count.night.one` — "night" A label. Labels are fine; a game made of labels is a dashboard.
- `career.count.night.many` — "nights" A label. Labels are fine; a game made of labels is a dashboard.
- `career.count.ghost.one` — "ghost" A label. Labels are fine; a game made of labels is a dashboard.
- `career.count.ghost.many` — "ghosts" A label. Labels are fine; a game made of labels is a dashboard.
- `career.journal.line` — "{where}{named}. {ending} {money} It took {duration}." Functional copy.
- `career.journal.place` — "At {place}, " A label. Labels are fine; a game made of labels is a dashboard.
- `career.journal.named` — "You named the {ghost}" Functional copy.
- `career.journal.neverNamed` — "The {ghost} was never named" Functional copy.
- `career.journal.ending.someOut` — "You got out with {survivors} of {team}." Functional copy.
- `career.journal.ending.allOut` — "Everyone got out." Functional copy.
- `career.journal.ending.abandoned` — "You walked out and left it there." Functional copy.
- `career.journal.ending.lost` — "The team did not make it out." Functional copy.
- `career.journal.money.paid` — "${amount}." A label. Labels are fine; a game made of labels is a dashboard.
- `career.journal.money.nothing` — "It paid nothing." Functional copy.
- `career.duration.minutesSeconds` — "{minutes}m {seconds}s" Functional copy.
- `career.duration.secondsOnly` — "{seconds}s" A label. Labels are fine; a game made of labels is a dashboard.
- `career.html.empty` — "No contracts yet." Functional copy.
- `career.ghosts.empty` — "You have not named a single ghost yet." Functional copy.
- `career.ghosts.line` — "Named: {names}. You have met {count} {ghostWord} in total." Functional copy.

### common.ts — 5 keys

**Module verdict:** Shared words: yes, no, cancel, close. The quiet plumbing of every screen.

- `common.player.defaultName` — "Investigator" A label. Labels are fine; a game made of labels is a dashboard.
- `common.list.comma` — ", " A label. Labels are fine; a game made of labels is a dashboard.
- `common.list.and` — " and " A label. Labels are fine; a game made of labels is a dashboard.
- `common.dash` — "\u2014" A label. Labels are fine; a game made of labels is a dashboard.
- `common.busy.connecting` — "Connecting\u2026" Functional copy.

### evidence.ts — 14 keys

**Module verdict:** Names and descriptions of the 14 evidence types. Wiki-faithful, bloodless.

- `evidence.short.emf5` — "EMF 5" Reads as a number first and a sentence second: the design table leaking into the copy.
- `evidence.short.spiritbox` — "Spirit Box" A label. Labels are fine; a game made of labels is a dashboard.
- `evidence.short.uv` — "UV" A label. Labels are fine; a game made of labels is a dashboard.
- `evidence.short.dots` — "D.O.T.S." A label. Labels are fine; a game made of labels is a dashboard.
- `evidence.short.writing` — "Writing" A label. Labels are fine; a game made of labels is a dashboard.
- `evidence.short.freezing` — "Freezing" A label. Labels are fine; a game made of labels is a dashboard.
- `evidence.short.fingerprints` — "Prints" A label. Labels are fine; a game made of labels is a dashboard.
- `evidence.short.ball` — "Orb" A label. Labels are fine; a game made of labels is a dashboard.
- `evidence.short.candle` — "Flame" A label. Labels are fine; a game made of labels is a dashboard.
- `evidence.short.salt` — "Salt" A label. Labels are fine; a game made of labels is a dashboard.
- `evidence.short.doll` — "Doll" A label. Labels are fine; a game made of labels is a dashboard.
- `evidence.short.footprints` — "Footsteps" A label. Labels are fine; a game made of labels is a dashboard.
- `evidence.short.light` — "Flicker" A label. Labels are fine; a game made of labels is a dashboard.
- `evidence.short.smudge` — "Smudge" A label. Labels are fine; a game made of labels is a dashboard.

### howto.ts — 76 keys

**Module verdict:** The tutorial. The longest continuous prose in the game; if it must exist, the game has not taught itself.

- `howto.eyebrow` — "How to play" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.title` — "Thirty seconds, and you are in" Functional copy.
- `howto.lead` — "You are paid to go into a house where something died and has not stopped walking." A full sentence in a place where the player needed a feeling; the prose is competent and generic enough to belong to any game with a ghost.
- `howto.contract.title` — "The contract" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.contract.p1` — "A night is a contract, and it is paid. Every contract ends one of three ways." A full sentence in a place where the player needed a feeling; the prose is competent and generic enough to belong to any game with a ghost.
- `howto.contract.bullet1.lead` — "Name it." A label. Labels are fine; a game made of labels is a dashboard.
- `howto.contract.bullet1.rest` — "Gather the evidence and name the ghost on the board." Functional copy.
- `howto.contract.bullet2.lead` — "Carry it out." A label. Labels are fine; a game made of labels is a dashboard.
- `howto.contract.bullet2.rest` — "Some nights hide an object: the bone, the urn, the relic, the keys. Find it and get it to the van." A full sentence in a place where the player needed a feeling; the prose is competent and generic enough to belong to any game with a ghost.
- `howto.contract.p2` — "Other nights end with the tools: a photograph of the ghost, or a smudge burned to drive it out of its room. The team that breaks is the team the ghost comes for." A full sentence in a place where the player needed a feeling; the prose is competent and generic enough to belong to any game with a ghost.
- `howto.torch.title` — "The torch" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.torch.p1` — "Your torch shows you the room. It runs down while you use it." Functional copy.
- `howto.torch.p2` — "Light is safe. Stand under a lamp and your nerve comes back. Your own torch costs more nerve than the dark does." A full sentence in a place where the player needed a feeling; the prose is competent and generic enough to belong to any game with a ghost.
- `howto.ghost.title` — "The ghost" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.ghost.p1` — "It hunts when the team breaks, and it has a patience of its own, so it comes even when everyone is holding on." A full sentence in a place where the player needed a feeling; the prose is competent and generic enough to belong to any game with a ghost.
- `howto.board.title` — "The board" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.board.p1` — "Tab opens the board. Every kind of evidence is on it: the ones the team has are marked, the ones it has not are still out there." A full sentence in a place where the player needed a feeling; the prose is competent and generic enough to belong to any game with a ghost.
- `howto.board.p2` — "The board says which reading would rule out the most ghosts. When one ghost is left, name it." A full sentence in a place where the player needed a feeling; the prose is competent and generic enough to belong to any game with a ghost.
- `howto.plan.title` — "The plan" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.plan.p1` — "M opens the plan. It follows the floor you are on: the truck, the rooms, your team, and where the ghost was last seen." A full sentence in a place where the player needed a feeling; the prose is competent and generic enough to belong to any game with a ghost.
- `howto.belt.title` — "The belt" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.belt.p1` — "The shop also sells a candle, a crucifix, smudge sticks and sanity pills." Functional copy.
- `howto.pay.title` — "The pay" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.pay.p1` — "The night pays on the contract. The report after the night shows where every coin came from." A full sentence in a place where the player needed a feeling; the prose is competent and generic enough to belong to any game with a ghost.
- `howto.keys.title` — "The keys" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.action.close` — "Got it" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.footer.hint` — "closes this" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.belt.flashlight.glyph` — "FL" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.belt.flashlight.name` — "Flashlight" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.belt.flashlight.desc` — "shows you the room" Functional copy.
- `howto.belt.emf.glyph` — "EM" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.belt.emf.name` — "EMF Reader" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.belt.emf.desc` — "a level, and five is a reading" Functional copy.
- `howto.belt.spiritbox.glyph` — "SB" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.belt.spiritbox.name` — "Spirit Box" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.belt.spiritbox.desc` — "ask it a question" Functional copy.
- `howto.belt.thermometer.glyph` — "TC" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.belt.thermometer.name` — "Thermometer" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.belt.thermometer.desc` — "a reading below freezing" Functional copy.
- `howto.belt.salt.glyph` — "SA" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.belt.salt.name` — "Salt" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.belt.salt.desc` — "it piles up where it walks" Functional copy.
- `howto.belt.uv.glyph` — "UV" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.belt.uv.name` — "UV Light" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.belt.uv.desc` — "prints, handprints, footsteps" Functional copy.
- `howto.belt.camera.glyph` — "VC" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.belt.camera.name` — "Video Camera" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.belt.camera.desc` — "the ghost on the feed" Functional copy.
- `howto.belt.dots.glyph` — "DT" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.belt.dots.name` — "D.O.T.S." A label. Labels are fine; a game made of labels is a dashboard.
- `howto.belt.dots.desc` — "a silhouette, through the lens" Functional copy.
- `howto.belt.writing.glyph` — "GW" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.belt.writing.name` — "Ghost Writing" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.belt.writing.desc` — "the pages write on their own" Functional copy.
- `howto.key.move.keys` — "W A S D" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.key.move.action` — "move" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.key.sprint.keys` — "Shift" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.key.sprint.action` — "sprint" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.key.crouch.keys` — "Ctrl" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.key.crouch.action` — "crouch" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.key.torch.keys` — "F" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.key.torch.action` — "torch" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.key.use.keys` — "E" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.key.use.action` — "use what is in hand" Functional copy.
- `howto.key.tool.keys` — "1\u20130" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.key.tool.action` — "pick a tool" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.key.board.keys` — "Tab" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.key.board.action` — "the board" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.key.plan.keys` — "M" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.key.plan.action` — "the plan" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.key.talk.keys` — "T" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.key.talk.action` — "talk" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.key.pushToTalk.keys` — "V" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.key.pushToTalk.action` — "push to talk" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.key.pause.keys` — "Esc" A label. Labels are fine; a game made of labels is a dashboard.
- `howto.key.pause.action` — "pause" A label. Labels are fine; a game made of labels is a dashboard.

### hud.ts — 55 keys

**Module verdict:** Labels and statuses: caps-lock abbreviations and clinical state words. Comprehended instantly, forgotten instantly.

- `hud.meter.sanity.label` — "Sanity" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.meter.sanity.state.steady` — "Steady" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.meter.sanity.state.shaking` — "Shaking" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.meter.sanity.state.dizzy` — "Dizzy" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.meter.sanity.state.hallucinating` — "Hallucinating" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.meter.sanity.state.blackingOut` — "Blacking out" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.meter.stamina.label` — "Stamina" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.meter.stamina.state.fresh` — "Fresh" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.meter.stamina.state.tired` — "Tired" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.meter.stamina.state.winded` — "Winded" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.meter.torch.label` — "Torch" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.meter.torch.state.charged` — "Charged" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.meter.torch.state.low` — "Low" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.meter.torch.state.critical` — "Critical" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.alert.blackout` — "You are about to black out" Functional copy.
- `hud.alert.torchDead` — "The torch is nearly dead" Functional copy.
- `hud.alert.winded` — "You are winded" Functional copy.
- `hud.readout.inHand` — "In hand" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.readout.torchSeconds` — "Torch \u2014 {seconds} s left" Reads as a number first and a sentence second: the design table leaking into the copy.
- `hud.objective.carrying` — "Carrying the objective \u2014 get it to the van" Functional copy.
- `hud.objective.hidden` — "Something is hidden in this building" Functional copy.
- `hud.objective.identify` — "Gather evidence to identify the ghost" Functional copy.
- `hud.objective.default` — "Investigate the building" Functional copy.
- `hud.voice.transmitting` — "TRANSMITTING" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.voice.off` — "MIC OFF" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.chat.placeholder` — "Press T to say something" Functional copy.
- `hud.prompt.torchAway` — "put the torch away" Functional copy.
- `hud.prompt.torchOn` — "turn on the torch" Functional copy.
- `hud.prompt.use` — "use {name}" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.prompt.doorOpen` — "open the door" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.prompt.doorClose` — "close the door" Functional copy.
- `hud.evidence.title` — "Evidence" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.evidence.found` — " \u2014 found" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.evidence.notFound` — " \u2014 not found" Functional copy.
- `hud.evidence.next` — "Next \u2014 {readings}" Reads as a number first and a sentence second: the design table leaking into the copy.
- `hud.evidence.separator` — " \u00b7 " A label. Labels are fine; a game made of labels is a dashboard.
- `hud.evidence.allIn` — "Every reading is in" Functional copy.
- `hud.evidence.none` — "Nothing recorded yet" Functional copy.
- `hud.belt.key` — " \u2014 key {key}" Functional copy.
- `hud.chat.hint.separator` — " \u00b7 " A label. Labels are fine; a game made of labels is a dashboard.
- `hud.chat.hint.dash` — " \u2014 " A label. Labels are fine; a game made of labels is a dashboard.
- `hud.chat.hint.move.keys` — "WASD" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.chat.hint.move.action` — "Move" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.chat.hint.sprint.keys` — "Shift" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.chat.hint.sprint.action` — "Sprint" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.chat.hint.crouch.keys` — "Ctrl" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.chat.hint.crouch.action` — "Crouch" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.chat.hint.torch.keys` — "F" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.chat.hint.torch.action` — "Torch" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.chat.hint.journal.keys` — "Tab" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.chat.hint.journal.action` — "Journal" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.chat.hint.talk.keys` — "T" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.chat.hint.talk.action` — "Talk" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.chat.hint.pushToTalk.keys` — "V" A label. Labels are fine; a game made of labels is a dashboard.
- `hud.chat.hint.pushToTalk.action` — "Push to talk" A label. Labels are fine; a game made of labels is a dashboard.

### index.ts — 0 keys

**Module verdict:** The text layer's plumbing: key types and lookups.

### journal.ts — 14 keys

**Module verdict:** Evidence names and states. This module is the game's deduction vocabulary and it reads like a specimen catalogue.

- `journal.eyebrow` — "Evidence board" Functional copy.
- `journal.title` — "What the team has found" Functional copy.
- `journal.action.close` — "Close" A label. Labels are fine; a game made of labels is a dashboard.
- `journal.card.foundBy` — "found by {finders}" Functional copy.
- `journal.card.unreliableFoundBy` — "unreliable, found by {finders}" Functional copy.
- `journal.card.notFound` — "not found" A label. Labels are fine; a game made of labels is a dashboard.
- `journal.identify.withName` — "Identify {name}" Functional copy.
- `journal.identify.submit` — "Submit the ghost" Functional copy.
- `journal.candidates.title` — "CANDIDATES \u2014 {count} of {total} REMAIN" Functional copy.
- `journal.summary.one` — "One reading on the board. The roster narrows with every one." Functional copy.
- `journal.summary.many` — "{count} readings on the board. The roster narrows with every one." Functional copy.
- `journal.summary.none` — "No evidence recorded yet. Every ghost is still possible." Functional copy.
- `journal.hints.title` — "Look for: {readings}" Functional copy.
- `journal.hints.separator` — " \u00b7 " A label. Labels are fine; a game made of labels is a dashboard.

### loading.ts — 6 keys

**Module verdict:** Loading copy. Promises atmosphere the frames do not deliver.

- `loading.renderer` — "Starting renderer" Functional copy.
- `loading.audio` — "Loading audio" A label. Labels are fine; a game made of labels is a dashboard.
- `loading.environment` — "Loading environment" Functional copy.
- `loading.subsystems` — "Preparing subsystems" Functional copy.
- `loading.location` — "Preparing the location" Functional copy.
- `loading.ready` — "Ready" A label. Labels are fine; a game made of labels is a dashboard.

### lobby.ts — 24 keys

**Module verdict:** Rules-lawyer prose about tiers and readings. The lobby explains its own mechanics because the game never teaches them through play.

- `lobby.title.host` — "Waiting for investigators" Functional copy.
- `lobby.title.guest` — "Connected \u2014 waiting for the host" Functional copy.
- `lobby.lead.host` — "Give the code to the others. The host sets the night." Functional copy.
- `lobby.lead.guest` — "You are in the room. The host sets the night." Functional copy.
- `lobby.tag.host` — "HOST" A label. Labels are fine; a game made of labels is a dashboard.
- `lobby.tag.ai` — "AI" A label. Labels are fine; a game made of labels is a dashboard.
- `lobby.tag.player` — "PLAYER" A label. Labels are fine; a game made of labels is a dashboard.
- `lobby.tag.speaking` — "SPEAKING" A label. Labels are fine; a game made of labels is a dashboard.
- `lobby.action.copyCode` — "Copy code" A label. Labels are fine; a game made of labels is a dashboard.
- `lobby.action.copyLink` — "Copy link" A label. Labels are fine; a game made of labels is a dashboard.
- `lobby.action.shop` — "Equipment shop" Functional copy.
- `lobby.action.start` — "Begin the investigation" Functional copy.
- `lobby.action.leave` — "Leave room" A label. Labels are fine; a game made of labels is a dashboard.
- `lobby.field.location` — "Location" A label. Labels are fine; a game made of labels is a dashboard.
- `lobby.field.difficulty` — "Difficulty" A label. Labels are fine; a game made of labels is a dashboard.
- `lobby.field.objective` — "Objective" A label. Labels are fine; a game made of labels is a dashboard.
- `lobby.error.connectionLost` — "The connection to the room was lost." Functional copy.
- `lobby.error.contractRefused` — "This contract cannot be played." Functional copy.
- `lobby.eyebrow` — "Contract room" A label. Labels are fine; a game made of labels is a dashboard.
- `lobby.eyebrow.invite` — "Invite code" A label. Labels are fine; a game made of labels is a dashboard.
- `lobby.eyebrow.investigators` — "Investigators" A label. Labels are fine; a game made of labels is a dashboard.
- `lobby.eyebrow.contract` — "The contract" A label. Labels are fine; a game made of labels is a dashboard.
- `lobby.hint` — "The shop is open until the night starts. Everything bought there is yours for the contract." A full sentence in a place where the player needed a feeling; the prose is competent and generic enough to belong to any game with a ghost.
- `lobby.hint.keys` — "Tab opens the board \u00b7 M opens the plan" Reads as a number first and a sentence second: the design table leaking into the copy.

### map.ts — 8 keys

**Module verdict:** Place names: eight real addresses with nothing said about them.

- `map.title` — "Where you are" A label. Labels are fine; a game made of labels is a dashboard.
- `map.summary` — "The building as it stands." Functional copy.
- `map.summary.rooms` — "{floor} \u2014 {rooms} rooms" Reads as a number first and a sentence second: the design table leaking into the copy.
- `map.summary.rooms.one` — "{floor} \u2014 one room" Functional copy.
- `map.action.close` — "Close" A label. Labels are fine; a game made of labels is a dashboard.
- `map.floor.ground` — "Ground floor" A label. Labels are fine; a game made of labels is a dashboard.
- `map.floor.upstairs` — "Upstairs" A label. Labels are fine; a game made of labels is a dashboard.
- `map.floor.number` — "Floor {floor}" A label. Labels are fine; a game made of labels is a dashboard.

### menu.ts — 40 keys

**Module verdict:** The first words a player reads. Marketing copy written by engineers: functional, correct, and not once frightening.

- `menu.brand` — "UMBRA" A label. Labels are fine; a game made of labels is a dashboard.
- `menu.documentTitle` — "UMBRA \u2014 a paranormal investigation" Functional copy.
- `menu.action.createRoom` — "Create room" A label. Labels are fine; a game made of labels is a dashboard.
- `menu.action.joinRoom` — "Join room" A label. Labels are fine; a game made of labels is a dashboard.
- `menu.action.solo` — "Play alone" A label. Labels are fine; a game made of labels is a dashboard.
- `menu.action.howTo` — "How to play" A label. Labels are fine; a game made of labels is a dashboard.
- `menu.action.career` — "Career record" A label. Labels are fine; a game made of labels is a dashboard.
- `menu.action.settings` — "Settings" A label. Labels are fine; a game made of labels is a dashboard.
- `menu.action.credits` — "Credits" A label. Labels are fine; a game made of labels is a dashboard.
- `menu.join.title` — "Enter the code" Functional copy.
- `menu.join.label` — "Invite code" A label. Labels are fine; a game made of labels is a dashboard.
- `menu.join.placeholder` — "e.g. K7QX4M~aBcDeFgHiJkLmNoPqRsTuV" Functional copy.
- `menu.join.action` — "Connect" A label. Labels are fine; a game made of labels is a dashboard.
- `menu.join.back` — "Back" A label. Labels are fine; a game made of labels is a dashboard.
- `menu.join.error.empty` — "Enter an invite code." Functional copy.
- `menu.join.error.unreachable` — "Could not reach that room. Check the code." Functional copy.
- `menu.join.error.relayUnreachable` — "the relay is unreachable" Functional copy.
- `menu.join.error.relayTimeout` — "the relay did not answer in time" Functional copy.
- `menu.join.error.roomFull` — "the room is full ({count} investigators)" Functional copy.
- `menu.join.error.relayRefused` — "the relay refused the join" Functional copy.
- `menu.settings.eyebrow` — "Settings" A label. Labels are fine; a game made of labels is a dashboard.
- `menu.settings.title` — "How it looks and sounds" Functional copy.
- `menu.settings.quality` — "Graphics quality" Functional copy.
- `menu.settings.quality.low` — "Low" A label. Labels are fine; a game made of labels is a dashboard.
- `menu.settings.quality.medium` — "Medium" A label. Labels are fine; a game made of labels is a dashboard.
- `menu.settings.quality.high` — "High" A label. Labels are fine; a game made of labels is a dashboard.
- `menu.settings.quality.ultra` — "Ultra" A label. Labels are fine; a game made of labels is a dashboard.
- `menu.settings.volume` — "Master volume" A label. Labels are fine; a game made of labels is a dashboard.
- `menu.settings.sensitivity` — "Look sensitivity" Functional copy.
- `menu.settings.fov` — "Field of view" A label. Labels are fine; a game made of labels is a dashboard.
- `menu.settings.done` — "Done" A label. Labels are fine; a game made of labels is a dashboard.
- `menu.credits.eyebrow` — "Credits" A label. Labels are fine; a game made of labels is a dashboard.
- `menu.credits.body` — "Every asset used in this build is open-licensed or procedurally generated. Sources are listed in public/assets/CREDITS.md." A full sentence in a place where the player needed a feeling; the prose is competent and generic enough to belong to any game with a ghost.
- `menu.credits.title` — "Credits & licences" Functional copy.
- `menu.credits.back` — "Back" A label. Labels are fine; a game made of labels is a dashboard.
- `menu.tagline` — "A paranormal investigation" Functional copy.
- `menu.hint` — "Up to four investigators \u00b7 host-authoritative netcode \u00b7 no server required" Reads as a number first and a sentence second: the design table leaking into the copy.
- `menu.join.eyebrow` — "Join a room" A label. Labels are fine; a game made of labels is a dashboard.
- `menu.join.hint` — "Enter connects" Functional copy.
- `menu.join.hint.body` — "Paste the full invite code from your host, or open their invite link." Functional copy.

### objectives.ts — 12 keys

**Module verdict:** Contract names and instructions. Commands, not story.

- `objective.identify.label` — "Identify the ghost" Functional copy.
- `objective.photo.label` — "Photograph the ghost" Functional copy.
- `objective.smudge.label` — "Burn a smudge stick" Functional copy.
- `objective.bone.label` — "Bring the bone to the van" Functional copy.
- `objective.urn.label` — "Bring the urn to the van" Functional copy.
- `objective.relic.label` — "Bring the relic to the van" Functional copy.
- `objective.escape.label` — "Find the keys, escape" Functional copy.
- `objective.relic.sealed` — "Sealed — gather more readings to break the seal" Functional copy.
- `tier.easy.label` — "Easy" A label. Labels are fine; a game made of labels is a dashboard.
- `tier.medium.label` — "Medium" A label. Labels are fine; a game made of labels is a dashboard.
- `tier.insane.label` — "Insane" A label. Labels are fine; a game made of labels is a dashboard.
- `tier.challenge.label` — "Challenge" A label. Labels are fine; a game made of labels is a dashboard.

### pause.ts — 19 keys

**Module verdict:** The house holding its breath above a keybinding table — the one place poetry appears, and it is a subtitle.

- `pause.eyebrow` — "Paused" A label. Labels are fine; a game made of labels is a dashboard.
- `pause.title` — "The house is holding its breath" Functional copy.
- `pause.action.resume` — "Resume" A label. Labels are fine; a game made of labels is a dashboard.
- `pause.action.settings` — "Settings" A label. Labels are fine; a game made of labels is a dashboard.
- `pause.action.leave` — "Leave the contract" Functional copy.
- `pause.belt.eyebrow` — "The belt" A label. Labels are fine; a game made of labels is a dashboard.
- `pause.rules.title` — "The nerve" A label. Labels are fine; a game made of labels is a dashboard.
- `pause.rules.body` — "Light is safe. Stand under a lamp and your nerve comes back. Your own torch shows you the room, and it costs more nerve than the dark does. The ghost hunts when the team breaks, an…" A full sentence in a place where the player needed a feeling; the prose is competent and generic enough to belong to any game with a ghost.
- `pause.hint.separator` — " \u00b7 " A label. Labels are fine; a game made of labels is a dashboard.
- `pause.hint.esc.keys` — "Esc" A label. Labels are fine; a game made of labels is a dashboard.
- `pause.hint.esc.action` — "resumes" A label. Labels are fine; a game made of labels is a dashboard.
- `pause.hint.m.keys` — "M" A label. Labels are fine; a game made of labels is a dashboard.
- `pause.hint.m.action` — "plan" A label. Labels are fine; a game made of labels is a dashboard.
- `pause.hint.tab.keys` — "Tab" A label. Labels are fine; a game made of labels is a dashboard.
- `pause.hint.tab.action` — "board" A label. Labels are fine; a game made of labels is a dashboard.
- `pause.hint.f.keys` — "F" A label. Labels are fine; a game made of labels is a dashboard.
- `pause.hint.f.action` — "torch" A label. Labels are fine; a game made of labels is a dashboard.
- `pause.hint.tools.keys` — "1\u20130" A label. Labels are fine; a game made of labels is a dashboard.
- `pause.hint.tools.action` — "pick a tool" A label. Labels are fine; a game made of labels is a dashboard.

### results.ts — 50 keys

**Module verdict:** The receipt language of a contract: awards, totals, verdict lines. Accounting as climax.

- `results.title.default` — "Investigation ended" Functional copy.
- `results.eyebrow.default` — "Night report" A label. Labels are fine; a game made of labels is a dashboard.
- `results.eyebrow.paidWhen` — "complete" A label. Labels are fine; a game made of labels is a dashboard.
- `results.eyebrow.paid` — "Night report \u2014 the contract was paid" Reads as a number first and a sentence second: the design table leaking into the copy.
- `results.payout.title` — "What the contract paid" Functional copy.
- `results.evidence.title` — "Evidence" A label. Labels are fine; a game made of labels is a dashboard.
- `results.note.label` — "What it was" A label. Labels are fine; a game made of labels is a dashboard.
- `results.evidence.finder` — " \u2014 {who}" A label. Labels are fine; a game made of labels is a dashboard.
- `results.evidence.empty` — "Nothing was recorded." Functional copy.
- `results.action.backToTruck` — "Return to the truck" Functional copy.
- `results.action.leave` — "Leave" A label. Labels are fine; a game made of labels is a dashboard.
- `results.title.win` — "Contract complete" Functional copy.
- `results.title.abort` — "Contract abandoned" Functional copy.
- `results.title.loss` — "Contract failed" Functional copy.
- `results.eyebrow.win` — "The night is over" Functional copy.
- `results.eyebrow.loss` — "The night ended" Functional copy.
- `results.verdict.win` — "You got out alive." Functional copy.
- `results.verdict.abort` — "You left the building." Functional copy.
- `results.verdict.loss` — "The team did not make it out." Functional copy.
- `results.reason.abandoned` — "You left the contract" Functional copy.
- `results.reason.over` — "The contract is over" Functional copy.
- `results.reason.objectiveLost` — "The ghost destroyed the objective" Functional copy.
- `results.reason.caughtLast` — "The ghost caught the last investigator" Functional copy.
- `results.reason.carried` — "You got the objective out of the building" Functional copy.
- `results.reason.photographed` — "You photographed the ghost" Functional copy.
- `results.reason.smudged` — "You drove the ghost out with a smudge" Functional copy.
- `results.reason.escaped` — "You got out of the building" Functional copy.
- `results.reason.identified` — "You identified {name}" Functional copy.
- `results.reason.identifiedUnknown` — "You identified the ghost" Functional copy.
- `results.fact.ghost` — "Ghost" A label. Labels are fine; a game made of labels is a dashboard.
- `results.fact.objective` — "Objective" A label. Labels are fine; a game made of labels is a dashboard.
- `results.fact.difficulty` — "Difficulty" A label. Labels are fine; a game made of labels is a dashboard.
- `results.fact.time` — "Time" A label. Labels are fine; a game made of labels is a dashboard.
- `results.fact.timeValue` — "{minutes}m {seconds}s" Functional copy.
- `results.fact.survivors` — "Survivors" A label. Labels are fine; a game made of labels is a dashboard.
- `results.fact.survivorsValue` — "{survivors} of {team}" Functional copy.
- `results.fact.wallet` — "Wallet" A label. Labels are fine; a game made of labels is a dashboard.
- `results.fact.moneyValue` — "${amount}" A label. Labels are fine; a game made of labels is a dashboard.
- `results.fact.moneyNegative` — "-${amount}" A label. Labels are fine; a game made of labels is a dashboard.
- `results.fact.payout` — "Payout" A label. Labels are fine; a game made of labels is a dashboard.
- `results.fact.unknownGhost` — "Unknown" A label. Labels are fine; a game made of labels is a dashboard.
- `results.fact.team` — "the team" A label. Labels are fine; a game made of labels is a dashboard.
- `results.payout.baseAward` — "Base award" A label. Labels are fine; a game made of labels is a dashboard.
- `results.payout.difficultyAward` — "Difficulty award" Functional copy.
- `results.payout.objectiveAward` — "Objective award" Functional copy.
- `results.payout.survivorAward` — "Survival bonus" Functional copy.
- `results.payout.ghostRating` — "Ghost rating" A label. Labels are fine; a game made of labels is a dashboard.
- `results.payout.total` — "A survivor’s total" Functional copy.
- `results.payout.yourShare` — "You were paid" A label. Labels are fine; a game made of labels is a dashboard.
- `results.payout.nothing` — "Nothing" A label. Labels are fine; a game made of labels is a dashboard.

### reward.ts — 3 keys

**Module verdict:** Money strings: per-investigator payout lines. The economy's whole voice is arithmetic.

- `reward.statement.paid` — "Each survivor was paid ${amount}." Functional copy.
- `reward.statement.abandoned` — "The contract was abandoned. It paid nothing." Functional copy.
- `reward.statement.lost` — "The contract was lost. It paid nothing." Functional copy.

### shop.ts — 16 keys

**Module verdict:** Tool descriptions paraphrased from the reference wiki. Accurate manuals; the tone of an instruction leaflet.

- `shop.title` — "Truck shop" A label. Labels are fine; a game made of labels is a dashboard.
- `shop.action.close` — "Close shop" A label. Labels are fine; a game made of labels is a dashboard.
- `shop.owned.count` — "{owned}/{max}" A label. Labels are fine; a game made of labels is a dashboard.
- `shop.owned.max` — "MAX {owned}/{max}" Functional copy.
- `shop.action.buy` — "Buy" A label. Labels are fine; a game made of labels is a dashboard.
- `shop.action.maxed` — "Maxed" A label. Labels are fine; a game made of labels is a dashboard.
- `shop.action.upgrade` — "Upgrade ${cost}" Functional copy.
- `shop.action.upgradeMax` — "Upgrade max" A label. Labels are fine; a game made of labels is a dashboard.
- `shop.upgrade.level` — "Upgrade level" A label. Labels are fine; a game made of labels is a dashboard.
- `shop.copy.noMedication` — "{description} On this tier the medicine does nothing at all, so a pill bought here is a pill for another night." A full sentence in a place where the player needed a feeling; the prose is competent and generic enough to belong to any game with a ghost.
- `shop.error.noWallet` — "The wallet could not be opened. Reload the page." Functional copy.
- `shop.refused.cash` — "Not enough money for that" Functional copy.
- `shop.refused.maxed` — "You are already carrying the most you can" Functional copy.
- `shop.refused.maxRank` — "That upgrade is already maxed" Functional copy.
- `shop.refused.generic` — "That could not be done" Functional copy.
- `shop.refused.noMedication` — "Medicine does nothing on this tier" Functional copy.

### toasts.ts — 33 keys

**Module verdict:** System messages. Each one is a small apology or an instruction — "Resolution lowered to keep the game smooth" being the flagship.

- `toast.identifiedGhost` — "You have identified the ghost: {name}" Functional copy.
- `toast.inviteCodeCopied` — "Invite code copied" Functional copy.
- `toast.inviteLinkCopied` — "Invite link copied" Functional copy.
- `toast.joiningRoom` — "Joining room\u2026" Functional copy.
- `toast.soloStarted` — "Solo session started" Functional copy.
- `toast.roomCreated` — "Room created \u2014 share the invite code" Functional copy.
- `toast.couldNotCreateRoom` — "Could not create the room" Functional copy.
- `toast.couldNotJoinRoom` — "Could not join that room" Functional copy.
- `toast.connectionLost` — "The connection to the room was lost" Functional copy.
- `toast.microphoneLive` — "Microphone live \u2014 hold V to talk" Functional copy.
- `toast.microphoneBlocked` — "Microphone blocked" Functional copy.
- `toast.somethingClose` — "Something is close" Functional copy.
- `toast.sawIt` — "You saw it: {what}" Functional copy.
- `toast.boardNames` — "The board names {name}. Open it to submit." Functional copy.
- `toast.notTheGhost` — "That is not the ghost in this building." Functional copy.
- `toast.hostLeft` — "The host left \u2014 the room is being handed over" Reads as a number first and a sentence second: the design table leaking into the copy.
- `toast.preparingLocation` — "Preparing the location\u2026" Functional copy.
- `toast.levelGeneratorUnavailable` — "Level generator unavailable" Functional copy.
- `toast.graphicsLowered` — "Graphics lowered to keep the game smooth" Functional copy.
- `toast.resolutionLowered` — "Resolution lowered to keep the game smooth" Functional copy.
- `toast.planDuringContract` — "The plan opens during a contract" Functional copy.
- `toast.contractPaid` — "The contract paid ${amount}" Functional copy.
- `toast.ghostTookYou` — "The ghost took you" Functional copy.
- `toast.wakeAtTruck` — "You wake up at the truck" Functional copy.
- `toast.pickedUpObjective` — "Picked up the objective" Functional copy.
- `toast.hostLeftYouHaveContract` — "The host left \u2014 you have the contract now" Functional copy.
- `toast.connectionStruggling` — "The connection is struggling" Functional copy.
- `toast.connectionBackedUp` — "The connection is backed up" Functional copy.
- `toast.kitRefused` — "{count} kit items could not be added to your wallet" Functional copy.
- `toast.voiceLinkFailed` — "Voice link failed with {name}: {reason}" Functional copy.
- `toast.voiceReason.connectionFailed` — "connection failed" Functional copy.
- `toast.voiceReason.offerUnanswered` — "they did not answer" Functional copy.
- `toast.voiceReason.teammate` — "a teammate" A label. Labels are fine; a game made of labels is a dashboard.

### tools.ts — 68 keys

**Module verdict:** Names and descriptions of the 13 tools. A manual, not an inventory of frightening objects.

- `tools.short.torch` — "Torch" A label. Labels are fine; a game made of labels is a dashboard.
- `tools.short.emf` — "EMF" A label. Labels are fine; a game made of labels is a dashboard.
- `tools.short.spiritbox` — "Spirit" A label. Labels are fine; a game made of labels is a dashboard.
- `tools.short.thermometer` — "Thermo" A label. Labels are fine; a game made of labels is a dashboard.
- `tools.short.salt` — "Salt" A label. Labels are fine; a game made of labels is a dashboard.
- `tools.short.uv` — "UV" A label. Labels are fine; a game made of labels is a dashboard.
- `tools.short.camera` — "Camera" A label. Labels are fine; a game made of labels is a dashboard.
- `tools.short.dots` — "D.O.T.S." A label. Labels are fine; a game made of labels is a dashboard.
- `tools.short.candle` — "Candle" A label. Labels are fine; a game made of labels is a dashboard.
- `tools.short.crucifix` — "Crucifix" A label. Labels are fine; a game made of labels is a dashboard.
- `tools.short.smudge` — "Smudge" A label. Labels are fine; a game made of labels is a dashboard.
- `tools.short.pills` — "Pills" A label. Labels are fine; a game made of labels is a dashboard.
- `tools.short.writing` — "Writing" A label. Labels are fine; a game made of labels is a dashboard.
- `tools.emf.reading.none` — "EMF Reader: no reading" Functional copy.
- `tools.emf.reading.level` — "EMF Reader: Level {level}" Functional copy.
- `tools.emf.reading.level5` — "EMF reached Level 5" Reads as a number first and a sentence second: the design table leaking into the copy.
- `tools.emf.readout.label` — "EMF Reader" A label. Labels are fine; a game made of labels is a dashboard.
- `tools.emf.readout.value` — "Level {level}" A label. Labels are fine; a game made of labels is a dashboard.
- `tools.spiritbox.reading.answered` — "The spirit box answered" Functional copy.
- `tools.spiritbox.reading.silent` — "The spirit box stayed silent" Functional copy.
- `tools.spiritbox.readout.label` — "Spirit Box" A label. Labels are fine; a game made of labels is a dashboard.
- `tools.spiritbox.readout.response` — "Response" A label. Labels are fine; a game made of labels is a dashboard.
- `tools.spiritbox.readout.static` — "Static" A label. Labels are fine; a game made of labels is a dashboard.
- `tools.thermometer.reading.freezing` — "The temperature dropped to {temp}°C" Functional copy.
- `tools.thermometer.reading.temperature` — "Temperature {temp}°C" Functional copy.
- `tools.thermometer.readout.label` — "Thermometer" A label. Labels are fine; a game made of labels is a dashboard.
- `tools.thermometer.readout.value` — "{temp}°C" A label. Labels are fine; a game made of labels is a dashboard.
- `tools.uv.reading.lit` — "The ghost is lit up by the UV light" Functional copy.
- `tools.uv.reading.fingerprints` — "Fingerprints under the UV light" Functional copy.
- `tools.uv.reading.footprints` — "Footprints under the UV light" Functional copy.
- `tools.uv.reading.none` — "No fingerprints under the UV light" Functional copy.
- `tools.uv.readout.label` — "UV Light" A label. Labels are fine; a game made of labels is a dashboard.
- `tools.uv.readout.value` — "Ready · {range} m" Functional copy.
- `tools.dots.reading.silhouette` — "A silhouette crossed the projector beams" Functional copy.
- `tools.dots.reading.nothing` — "Nothing on the D.O.T.S. projector" Functional copy.
- `tools.dots.readout.label` — "D.O.T.S." A label. Labels are fine; a game made of labels is a dashboard.
- `tools.dots.readout.value` — "Ready · {range} m" Functional copy.
- `tools.camera.reading.nothingInFrame` — "Nothing in frame" Functional copy.
- `tools.camera.reading.orb` — "A ghost orb on the camera feed" Functional copy.
- `tools.camera.readout.label` — "Camera" A label. Labels are fine; a game made of labels is a dashboard.
- `tools.camera.readout.value` — "Ready · {charge}%" Functional copy.
- `tools.crucifix.reading.none` — "No crucifix left" Functional copy.
- `tools.crucifix.readout.label` — "Crucifix" A label. Labels are fine; a game made of labels is a dashboard.
- `tools.crucifix.readout.active` — "Active · {range} m" Functional copy.
- `tools.crucifix.readout.ready` — "Ready" A label. Labels are fine; a game made of labels is a dashboard.
- `tools.smudge.reading.none` — "No smudge sticks left" Functional copy.
- `tools.smudge.reading.blinded` — "The ghost was blinded by the incense" Functional copy.
- `tools.smudge.readout.label` — "Smudge" A label. Labels are fine; a game made of labels is a dashboard.
- `tools.smudge.readout.value` — "Ready · {seconds} s" Functional copy.
- `tools.pills.reading.noMedication` — "The medication does nothing on this tier" Functional copy.
- `tools.pills.reading.steadier` — "You feel steadier (+{amount} sanity)" Functional copy.
- `tools.pills.reading.restores` — "The medication restores {amount} sanity" Functional copy.
- `tools.pills.readout.label` — "Medication" A label. Labels are fine; a game made of labels is a dashboard.
- `tools.pills.readout.value` — "Ready · +{restore}%" Functional copy.
- `tools.salt.reading.none` — "No salt left" A label. Labels are fine; a game made of labels is a dashboard.
- `tools.salt.reading.disturbed` — "The salt was disturbed" Functional copy.
- `tools.salt.readout.label` — "Salt" A label. Labels are fine; a game made of labels is a dashboard.
- `tools.salt.readout.value` — "Ready · {amount} kg" Functional copy.
- `tools.book.reading.wrote` — "The ghost wrote on the wall" Functional copy.
- `tools.book.reading.nothing` — "The book shows nothing new" Functional copy.
- `tools.book.readout.label` — "Ghost Book" A label. Labels are fine; a game made of labels is a dashboard.
- `tools.book.readout.value` — "Ready · +{rate}%" Functional copy.
- `tools.candle.reading.none` — "No candles left" Functional copy.
- `tools.candle.reading.flameOut` — "The ghost put out a flame" Functional copy.
- `tools.candle.readout.label` — "Firelight" A label. Labels are fine; a game made of labels is a dashboard.
- `tools.candle.readout.value` — "Ready · {seconds} s" Functional copy.
- `tools.flashlight.readout.label` — "Flashlight" A label. Labels are fine; a game made of labels is a dashboard.
- `tools.flashlight.readout.value` — "In hand · {seconds} s" Functional copy.

Word count across the text layer: 1707 words in 468 keys. The longest
strings are the ones that explain the rules or the tool — the game's biggest
prose investments are its manual and its spec tables. There is no line in this
table that a player would quote, screenshot, or remember at 2 a.m. The reference
game's scariest writing is one word in a journal; this game's writing is
correct, complete and bloodless.

## The scars — STATE.md defect chronicle

STATE.md is the takeover diary: every wave of lanes, every defect found, every
fix landed. Read as a ledger of the game's injuries, it is the most honest
product document in the repository. The rows below are its own sentences,
verbatim, grouped by whether the wound was visible to a player.

### - **Working tree is dirty**: 73 modified files (+5265/−924) + 9 untracked

- **Working tree is dirty**: 73 modified files (+5265/−924) + 9 untracked

**Why it matters to the player:** a defect recorded by the team and either fixed, re-opened, or still open — read it as a scar on the product.

### | VAL-005 | `e2e/contract.spec.ts:433` Challenge medicine | sanity +30.0 on pill, expected ≤1 (AC-033)

| VAL-005 | `e2e/contract.spec.ts:433` Challenge medicine | sanity +30.0 on pill, expected ≤1 (AC-033) |

**Why it matters to the player:** a defect recorded by the team and either fixed, re-opened, or still open — read it as a scar on the product.

### | VAL-005 | `e2e/features.spec.ts:38` objective item placement | two clients disagree (y 1.21 vs 1.09; retry

| VAL-005 | `e2e/features.spec.ts:38` objective item placement | two clients disagree (y 1.21 vs 1.09; retry x 18 vs 20) |

**Why it matters to the player:** two investigators hunted different objectives in the same night.

### | VAL-005 | `e2e/contract.spec.ts:725` pause menu | `.panel-foot` intercepts `#btn-leave-contra

| VAL-005 | `e2e/contract.spec.ts:725` pause menu | `.panel-foot` intercepts `#btn-leave-contract` clicks (flaky pass on retry₁ at HEAD) |

**Why it matters to the player:** a defect recorded by the team and either fixed, re-opened, or still open — read it as a scar on the product.

### | VAL-006 | `e2e/core-systems.spec.ts:205` Challenge kit | inventory has flashlight, wallet `owned=0`

| VAL-006 | `e2e/core-systems.spec.ts:205` Challenge kit | inventory has flashlight, wallet `owned=0` |

**Why it matters to the player:** money promises have a history of not arriving; the same defect reappeared in run 50683559856.

### | VAL-006 | `e2e/deep.spec.ts:187` witnessed tell | Historical: never reaches journal (300s tim

| VAL-006 | `e2e/deep.spec.ts:187` witnessed tell | Historical: never reaches journal (300s timeout) |

**Why it matters to the player:** a defect recorded by the team and either fixed, re-opened, or still open — read it as a scar on the product.

### | VAL-006 | `e2e/ghost-rules.spec.ts:446` remote crucifix | host never registers it (0 after 90s)

| VAL-006 | `e2e/ghost-rules.spec.ts:446` remote crucifix | host never registers it (0 after 90s) |

**Why it matters to the player:** the defensive tools — the only counterplay a hunt has — are the loop's most-defective path.

### | VAL-008 | `e2e/perf.spec.ts:31` perf overlay | text `3 fps 295.8 ms` lacks `/frame` and `J

| VAL-008 | `e2e/perf.spec.ts:31` perf overlay | text `3 fps 295.8 ms` lacks `/frame` and `JS x ms` fields |

**Why it matters to the player:** a defect recorded by the team and either fixed, re-opened, or still open — read it as a scar on the product.

### | Loadout/shop persistence | ⚠ broken at HEAD for Challenge kit wallet (VAL-006); fix cla

| Loadout/shop persistence | ⚠ broken at HEAD for Challenge kit wallet (VAL-006); fix claimed in dirty tree, unproven |

**Why it matters to the player:** money promises have a history of not arriving; the same defect reappeared in run 50683559856.

### | Enter site / spawn sightline | works (VAL-007/009/010 green at HEAD)

| Enter site / spawn sightline | works (VAL-007/009/010 green at HEAD) |

**Why it matters to the player:** the first frame of every contract was solved by an algorithm, not authored.

### | Evidence loop (13 tools, 14 evidence) | mostly works; witnessed-tell journal path broken at HEAD (VA

| Evidence loop (13 tools, 14 evidence) | mostly works; witnessed-tell journal path broken at HEAD (VAL-006) |

**Why it matters to the player:** a defect recorded by the team and either fixed, re-opened, or still open — read it as a scar on the product.

### | Hunt / sanity / crucifix-defense | ⚠ solo crucifix works; **remote (other player's) crucifix br

| Hunt / sanity / crucifix-defense | ⚠ solo crucifix works; **remote (other player's) crucifix broken at HEAD** (VAL-006) |

**Why it matters to the player:** the defensive tools — the only counterplay a hunt has — are the loop's most-defective path.

### | Challenge medicine rule | ⚠ broken at HEAD: pill still restores +30 (VAL-005)

| Challenge medicine rule | ⚠ broken at HEAD: pill still restores +30 (VAL-005) |

**Why it matters to the player:** a defect recorded by the team and either fixed, re-opened, or still open — read it as a scar on the product.

### | Objective item placement | ⚠ broken at HEAD: per-client nondeterminism (VAL-005)

| Objective item placement | ⚠ broken at HEAD: per-client nondeterminism (VAL-005) |

**Why it matters to the player:** two investigators hunted different objectives in the same night.

### | Pause menu leave | ⚠ click intercepted (VAL-005, flaky)

| Pause menu leave | ⚠ click intercepted (VAL-005, flaky) |

**Why it matters to the player:** a defect recorded by the team and either fixed, re-opened, or still open — read it as a scar on the product.

### | Perf overlay | ⚠ text format mismatch (VAL-008)

| Perf overlay | ⚠ text format mismatch (VAL-008) |

**Why it matters to the player:** a defect recorded by the team and either fixed, re-opened, or still open — read it as a scar on the product.

### - **CORRECTION:** placement lane claimed clients never receive ghostId.

- **CORRECTION:** placement lane claimed clients never receive ghostId.

**Why it matters to the player:** two investigators hunted different objectives in the same night.

### - **Trystero P2P messages dead** (exact patch designed): `msgWire()` mirror

- **Trystero P2P messages dead** (exact patch designed): `msgWire()` mirror

**Why it matters to the player:** the co-op path silently carried nothing while the tests examined the relay; the default transport is what most players use.

### - **Ghost LOS always false** on generated levels (XZ-only vs floor slabs):

- **Ghost LOS always false** on generated levels (XZ-only vs floor slabs):

**Why it matters to the player:** the monster's behaviour has repeatedly contradicted its own written rules.

### - **Ghost engine defects:** Revenant far-speed unreachable (targetId always

- **Ghost engine defects:** Revenant far-speed unreachable (targetId always

**Why it matters to the player:** the monster's behaviour has repeatedly contradicted its own written rules.

### - Historical: **Timeout budgets:** VAL-005 needs 21000s (declared 2100), VAL-006 18000

- Historical: **Timeout budgets:** VAL-005 needs 21000s (declared 2100), VAL-006 18000

**Why it matters to the player:** a defect recorded by the team and either fixed, re-opened, or still open — read it as a scar on the product.

### - **Economy:** grantKit refill `per`→`count*per` (destroys paid uses today);

- **Economy:** grantKit refill `per`→`count*per` (destroys paid uses today);

**Why it matters to the player:** money promises have a history of not arriving; the same defect reappeared in run 50683559856.

### - **Controller:** vertical unswept (desired.y=0) + dead-body sink loop

- **Controller:** vertical unswept (desired.y=0) + dead-body sink loop

**Why it matters to the player:** a defect recorded by the team and either fixed, re-opened, or still open — read it as a scar on the product.

### - **Crucifix spent path OK** (burn-down nulls holderPos same tick, host

- **Crucifix spent path OK** (burn-down nulls holderPos same tick, host

**Why it matters to the player:** the defensive tools — the only counterplay a hunt has — are the loop's most-defective path.

### - **Contracts proofs:** hauntable/paid/board/camera/smudge designs ready

- **Contracts proofs:** hauntable/paid/board/camera/smudge designs ready

**Why it matters to the player:** money promises have a history of not arriving; the same defect reappeared in run 50683559856.

### - **Bots:** lastGhostPos never assigned; pill restore clobbered by bot.ts:87

- **Bots:** lastGhostPos never assigned; pill restore clobbered by bot.ts:87

**Why it matters to the player:** the monster's behaviour has repeatedly contradicted its own written rules.

### - **Text:** full key-assignment table ready; howto+pause torch sentence

- **Text:** full key-assignment table ready; howto+pause torch sentence

**Why it matters to the player:** a defect recorded by the team and either fixed, re-opened, or still open — read it as a scar on the product.

### - **Docs counts:** 30 inspectors, 456 keys, 81 sounds (was 28 / 317 / 84 in the docs).

- **Docs counts:** 30 inspectors, 456 keys, 81 sounds (was 28 / 317 / 84 in the docs).

**Why it matters to the player:** a defect recorded by the team and either fixed, re-opened, or still open — read it as a scar on the product.

### - **Match pool:** works; duplicated OBJECTIVE_ORDER drift risk only.

- **Match pool:** works; duplicated OBJECTIVE_ORDER drift risk only.

**Why it matters to the player:** a defect recorded by the team and either fixed, re-opened, or still open — read it as a scar on the product.

### - **Floor plan:** works; markers not floor-filtered, no stairs drawn,

- **Floor plan:** works; markers not floor-filtered, no stairs drawn,

**Why it matters to the player:** a defect recorded by the team and either fixed, re-opened, or still open — read it as a scar on the product.

### - **Capture-shots:** shots 06/09-12 evaluate-staged; 48.7s blind sleeps;

- **Capture-shots:** shots 06/09-12 evaluate-staged; 48.7s blind sleeps;

**Why it matters to the player:** a defect recorded by the team and either fixed, re-opened, or still open — read it as a scar on the product.

### - **Schema guards:** import data ToolId union (not core string) in

- **Schema guards:** import data ToolId union (not core string) in

**Why it matters to the player:** a defect recorded by the team and either fixed, re-opened, or still open — read it as a scar on the product.

### - **Relay:** identity spoof (msg.id trusted) design queued.

- **Relay:** identity spoof (msg.id trusted) design queued.

**Why it matters to the player:** a defect recorded by the team and either fixed, re-opened, or still open — read it as a scar on the product.

### - **Scratch:** `tools/_scratch-lie/` = abandoned src copy, gitignored,

- **Scratch:** `tools/_scratch-lie/` = abandoned src copy, gitignored,

**Why it matters to the player:** a defect recorded by the team and either fixed, re-opened, or still open — read it as a scar on the product.

### - **Helpers:** pinGhost constant-value + silent-empty-roster risks;

- **Helpers:** pinGhost constant-value + silent-empty-roster risks;

**Why it matters to the player:** the monster's behaviour has repeatedly contradicted its own written rules.

### **Tools:** JSON per-test reports wired gate→CI artifacts (`617ee6e`,

**Tools:** JSON per-test reports wired gate→CI artifacts (`617ee6e`,

**Why it matters to the player:** a defect recorded by the team and either fixed, re-opened, or still open — read it as a scar on the product.

### wired. **Economy:** sell() ruled dead code → deletion briefed;

wired. **Economy:** sell() ruled dead code → deletion briefed;

**Why it matters to the player:** a defect recorded by the team and either fixed, re-opened, or still open — read it as a scar on the product.

### **Art:** urn shards + relic seal eyes wired; every map ambience bed

**Art:** urn shards + relic seal eyes wired; every map ambience bed

**Why it matters to the player:** a defect recorded by the team and either fixed, re-opened, or still open — read it as a scar on the product.

### signal chains). **Tools:** capture-shots failures all named+bounded;

signal chains). **Tools:** capture-shots failures all named+bounded;

**Why it matters to the player:** a defect recorded by the team and either fixed, re-opened, or still open — read it as a scar on the product.

## The CI ledger — every recorded run

The runs named across STATE.md and this critique's evidence, in order, with
what they cost and what they proved. The project pays roughly 40–60 minutes of
hosted compute per attempt and has done so seven times in the recorded window.
The pattern is the critique: the same three or four validator families fail,
are fixed, and another returns.

### Run 49894438081 — 2026-12-16 — HEAD 3829ed6

**Result:** lint ✓ assets ✓ build ✓ shots ✓ verify ✗ (59m57s)

**Verdict extracted:** VAL-005, VAL-006, VAL-008 fail. Challenge pill +30; placement disagree; pause intercept; Challenge kit wallet; witnessed tell; remote crucifix; perf overlay text.

**What it says about the project:** another full-price attempt, another player-visible failure. The gate is right; the product is not there. The cost column is the project's own time budget being spent proving the same loop over and over.

### Run 50207788314 — ~2026-12-18 — HEAD 111d2f3

**Result:** verify ✗

**Verdict extracted:** Only VAL-005 + VAL-006. Per-test: photo contract, payout, multiplayer payout all "#hud never active after Start"; pause readings empty; salt upgrade radius null; camera negative false. VAL-008 now green.

**What it says about the project:** another full-price attempt, another player-visible failure. The gate is right; the product is not there. The cost column is the project's own time budget being spent proving the same loop over and over.

### Run 50278336228 — 2026-12-18 — 77b6cbf

**Result:** verify ✗ in 5m20s

**Verdict extracted:** Died at prove-inspect-isolation BEFORE the gate (per-run bundle dir lives 110–150 ms since publicDir:false; 100 ms poll missed it). Shots failed only shot 07 (stricter sightline search, first room only). VAL-005/006 never judged.

**What it says about the project:** another full-price attempt, another player-visible failure. The gate is right; the product is not there. The cost column is the project's own time budget being spent proving the same loop over and over.

### Run 50287288483 — 2026-12-18 — 5eb07a2

**Result:** verify ✗

**Verdict extracted:** All inspectors + VAL-005 (25/25 incl. coop-menu) PASS; only VAL-006 FAIL (15/17): both crucifix margins — solo hold missed by 0.014 m (test margin widened to 0.35 m) and remote crucifix never reaches host (AC-008).

**What it says about the project:** another full-price attempt, another player-visible failure. The gate is right; the product is not there. The cost column is the project's own time budget being spent proving the same loop over and over.

### Run 50353154407 — 2026-12-18 — 75df8ee

**Result:** verify ✗ 40m53s

**Verdict extracted:** shots ✓. VAL-014 inspect-tier hop stale (fixed forward by 6fbfe0a); VAL-005 FAILED (1136s; passed 25/25 previous run — regression suspects in lazy Trystero import / adapter forwarding); VAL-006 FAILED (603s; AC-008 class).

**What it says about the project:** another full-price attempt, another player-visible failure. The gate is right; the product is not there. The cost column is the project's own time budget being spent proving the same loop over and over.

### Run 50451836586/50483784701/50488476920 — 2026-12-19 — feat/studio-round

**Result:** verify ✗ ~42–44m each

**Verdict extracted:** Overlap experiment: playwright killed under two-leg SwiftShader saturation.

**What it says about the project:** another full-price attempt, another player-visible failure. The gate is right; the product is not there. The cost column is the project's own time budget being spent proving the same loop over and over.

### Run 50506603562 — 2026-12-19 — bc12a40

**Result:** verify ✗ 40m26s

**Verdict extracted:** VAL-005 PASS, VAL-042 PASS, VAL-044 FAIL (1 test: Myling voice range — host-local ghost snapshot echo carried the secrecy-stripped id, whispers with maxDistance undefined). AC-008 PASS.

**What it says about the project:** another full-price attempt, another player-visible failure. The gate is right; the product is not there. The cost column is the project's own time budget being spent proving the same loop over and over.

### Run 50683559856 — 2026-12-20/21 — 27473ff (round 95)

**Result:** verify ✗ 1h1m27s; shots ✗

**Verdict extracted:** VAL-006, VAL-042, VAL-044, VAL-005 FAIL (4 validators; 22 ACs unfresh). Payout $0 on solo + guest; Challenge medicine red again; camera shutter missing; crucifix stuck selected; upgraded tool null. Shots: 09-ghost photographed no ghost (mode frozen). Deploy skipped.

**What it says about the project:** another full-price attempt, another player-visible failure. The gate is right; the product is not there. The cost column is the project's own time budget being spent proving the same loop over and over.

Eight recorded runs, eight reds at the gate, zero green releases in the
recorded window. The last one is the one that matters: at 27473ff the pushed
tip fails 4 validators, 22 ACs, and a screenshot job — and the screenshots it
did capture are the first honest gallery the project has produced, including
the empty-room ghost portrait that the capture tool itself called worthless.

## The defect-classes that keep returning

- The payout that does not pay: $0 to a first winner (run 50683559856) matches the wallet-storage.ts header written after it ("the first night every new player ever won paid nothing while the report said the night had been paid"). The class: test shows money, wallet says no.
- The Challenge tier that is not the Challenge tier: medicine red at 49894438081 and again at 50683559856, after a fix landed at the equipment layer. The class: a feature promised in HANDOFF and pinned in the contract that the shipped path does not honour.
- The sound that is named and not heard: loops regex stripping s, cameraShutter absent, no recorded audio played. The class: audio wired by string names and string names fall off.
- The ghost that is not there: one shared mesh, no manifestation in the current shot, LOS always-false indoors once. The class: the monster is the least-visually-finished system in a monster game.
- The co-op path that does not carry: P2P message never emitted, remote crucifix never on host, placement races, payout zero on guest. The class: multiplayer is tested and the test runs the relay; the player runs the default.
- The light that does not go dark: torch-off still readable in both shot sets. The class: sanity and hunt rules pinned against a darkness the renderer never draws.
- The room that is a label: 51 archetypes, 3 photographed. The class: content counted in specs, not in pictures.

Each class is a place where a large body of correct-looking work (tests,
inspectors, docs, manifest) surrounds a player-facing outcome that does not
happen. Fixing the class, not the instance, is the only thing that will move
the goal.

## Where the goal actually stands

Against the goal in AGENTS.md — the #1 browser horror game, AAA quality,
roughly $1,000/month, $0 spend, running well on Intel HD 4000 laptops — the
standing after four volumes of evidence is:

- Capability: medium-high. 54,300 lines of disciplined TypeScript, no any, deterministic seeded generation, a real 3D/audio/net stack, 44 validators.
- Product: pre-alpha in every sense that matters to a player. The current gallery has an empty ghost shot, a receipt that contradicts its own wallet, a lit "torch off", a corridor with a HUD, and a floor plan of floating rectangles.
- Distance to the reference: not measurable in iterations; it is a different category of artifact right now. Umbra is a simulation with a UI; Phasmophobia is an authored place with a haunting in it.
- The route is not more validators. It is: make the ghost a monster, make the dark dark, play the recordings, pay the player, photograph the rooms, ship two humans in one house. Seven items, each visible in a picture.
- The in-flight wave (wallet-storage, frozenBy, pointer lock, capture rewrite) targets the right failures. It is uncommitted. Its landing plus a green gate would be the first evidence in this document of the distance closing.

Volume 4 ends, as the others, with the same sentence: the machine is real, the
game is not there yet, and the queue does not end here.

— End of Volume 4.

# VOLUME 5 — THE SPEC AUDIT, AND THE 1,917 PROOFS

The project has a design specification dated 2026-12-14: "Approved for build
(user delegated full autonomy on 2026-12-14)." Volume 5 audits the spec's own
promises against the evidence, and then lists the complete proof ledger this
critique captured from the 31 inspectors (1,917 checks, all green on this
tree). The contrast between the two halves of this volume is the whole
argument: the spec named eight things a player would feel; the inspectors prove
the code agrees with itself.

## The design spec — promise by promise

### "complete, replayable Phasmophobia loop … escape in the van with loss states (death, failed objective, timeout)"

**Verdict:** The loop exists as state. "Escape in the van" is a button on the results screen (shot 12), not a van. Death is a career line and a physics rest position. The current build cannot pay the first winner (run 50683559856: $0) and cannot pose a ghost for its own photograph.

### "Multiplayer for friends over the web … works from a static host with no game server"

**Verdict:** The default WebRTC transport delivered no P2P messages at all for a wave (trystero-transport.ts never subscribed onMessage, STATE.md); the relay fallback trusted msg.id verbatim and kept same-id ghosts 110 s. Two humans in one house is still the STATE.md item-5 checklist.

### "Realism-first rendering and audio. Photogrammetry-derived PBR surfaces, physically-plausible lighting and material response, real recorded sound, spatial audio"

**Verdict:** Real recorded sound: none. The manifest says recordedFilesPlayedByTheGame: false; 81 recordings on disk, 0 heard. Photogrammetry: six procedural sets plus wood_floor; the shipped build reads beige corridors with a pale disc. Physically-plausible lighting: torch-off is still readable (shot 08 both runs). The spec's first sentence is the exact list of what is missing.

### "60fps at 1080p on integrated GPU at Medium quality"

**Verdict:** The only real-GPU measurement in the repo: 40 fps at 0.45 render scale, low preset, an earlier build (HANDOFF.md). At Medium the chain adds bloom; at HD 4000 the target exists only as a sentence. The governor's visible output is the resolution toast on the menu (shot 01).

### "Doors are kinematic bodies on a hinge (revolute joint) so they swing with inertia and can be blocked by a body — matching Phasmophobia's door-shove behaviour."

**Verdict:** Director ruling (STATE.md wave 62–74): doors are visual-only; colliders rejected because there was no player reopen verb and a ghost-slammed collider could soft-lock the contract. The player now toggles doors with E (535cdcc) and walks through the ghost's slammed ones. The spec's door-shove behaviour was abandoned in code and the ruling changed the wording, not the product.

### "Ghosts have no collider (they pass through walls) but their presence is simulated as a moving audio source + a cold-spot temperature field."

**Verdict:** No collider: still true. A moving audio source: the audio is synthesised and the manifest plays no recording of it. A cold-spot temperature field: the thermometer is a HUD text readout, not a field the player can feel. The simulation exists; the presence does not.

### "Post chain … film grain (animated), vignette, chromatic aberration that scales with _inverse sanity_, subtle barrel distortion at very low sanity, and a desaturating/warping 'hallucination' mode."

**Verdict:** The passes exist (passesFor: render → ssao → bloom → grade → output at high/ultra; grade at low/medium). In the frames the dominant effect is the torch disc; the hypothesis "the grade is why the room reads lit with the torch off" fits the evidence. A post chain whose visible signature is a flat lit room is a cheque nobody cashed.

### "Procedural synthesis (Web Audio nodes, no samples) for the signature Phasmophobia sounds: EMF rising buzz, spirit box carrier … heartbeat, breathing, sanity drone, static burst, camera shutter, UV hum, DOTS projection shimmer, crucifix burn hiss."

**Verdict:** The synthesis list is the one the engine uses (2,387 lines). And in run 50683559856 the camera shutter was the sound the test did not hear ("a tool in the hand makes a sound" expected cameraShutter, got thermometerClick). The signature sound list is also the list of what the engine substitutes for the 81 recordings it ignores.

### "Sampled ambience from mixkit: wind, rain, thunder, distant creaks, house settling, glass, impacts, footsteps, screams, whispers."

**Verdict:** Sampled: none. The manifest: "No recorded ambience track is engine-known or played. The engine's beds are all synthesised … 13 amb_* map beds and 3 state beds, made from noise and tones." The spec's "sampled" became "synthesised" in the manifest and nobody told the spec.

### "Per-ghost finite state machine over: roam → stalk → hunt → retreat → event. … killing (damage → death → body on floor)."

**Verdict:** The FSM exists (controller.ts, 2,309 lines) and is the most-lane-worked file in the repo. The body on the floor: inspect-player measures "where the dead come to rest" — a physics outcome once stuck in a sinking teleport loop "forever on permadeath". The kill exists as state; the corpse is a rest position.

### "Per-ghost modifiers (from data): speed, aggression, hunt sanity threshold, ability flags (hideFromSpiritBox, onlyMovesWhenUnobserved, stealsSalt, mimicsVoice, invisibleToCamera, drainsSanity, onlyMovesInDark, killsFromCamera) and the evidence table that drives what each tool reports."

**Verdict:** Ghosts.ts has the speed/aggression/threshold/difficulty and abilities flags, and the evidence tables are literally there. But the spec's idea of ghosts "told apart by modifier" is what the code implements and the player never sees: one mesh, one voice pipeline, wiki text. The data table is the ghost; the render is a placeholder.

### "Difficulty: Easy / Medium / Insane scale ghost aggression, hunt rate, evidence rarity, and item durability. Challenge = permadeath (no respawn, full-ghost loadout) as in the original."

**Verdict:** The refinement (tiers "easy/medium/insane/challenge" in the spec; the code calls them different names per the data) and the Challenge rules are pinned by the contract — and the Challenge medicine test is red at 50683559856 (contract.spec:439). The tier used not to travel at all historically (HANDOFF.md: every contract played medium). The spec's difficulty ladder has been a ladder of patches.

### "Agents work in parallel; they code against these interfaces, not against each other's files. No module may import from another agent's directory except the published interface file."

**Verdict:** The directory ownership table (src/core → CTO, src/game/ghosts → agent ghost-ai, src/ui → agent ui) describes a multi-agent initial build. The result is visible in the code: 836 exports across 124 files and a 5,754-line main.ts integration file that broke the layering the spec asked for. The interface discipline got the types; it did not get the product.

### "src/core/types.ts uses string aliases for these (ToolId, EvidenceId, GhostId) to avoid circular imports"

**Verdict:** The spec's own convenience — bare string ids instead of literal unions — is the class of design that lets "ToolId" be any string and `as never` appear 14 times in the tree. The layering rule was traded for compile speed at day one.

### "Not a commercial release: no accounts, no payments, no anti-cheat."

**Verdict:** True at the start; the owner's goal (AGENTS.md, this session) is now ~$1,000/month — the spec's boundary was revised by reality and the product still carries the 14 Dec architecture. The gap between the spec's "not commercial" and the goal's "AAA #1" is the amount the document moved; the code has not moved that far.

The spec is the oldest document in the project and its promises are, almost
line for line, the list of what is missing. That is not a coincidence: the spec
was written before the build and the build followed the spec's structure, not
its bar. Every "real recorded sound", "physically-plausible lighting", "doors
swing on a hinge", "60 fps at 1080p on integrated GPU" sentence is a job
description the product has not hired for. The spec's own final line — "no
commercial release" — was the honest scope all along.

## The proof ledger — every inspector assertion, as captured

On this tree (27473ff plus the 25-file dirty wave), node tools/run-inspect.mjs
passes all 31 inspectors; the logs total 5,725 lines and 1,917 "ok" assertions.
Below is the ledger, grouped by inspector: every check the proof machine makes,
verbatim from the run. The challenge for the reader is to find the check that
would have stopped the empty-room ghost portrait (run 50683559856) or the $0
first payout. There is none — the proof surface measures what it can reach in
node, and the product's most visible failures live in the browser.

### inspect-audio-director.ts — 44 ok, 0 FAIL, exit 0

Log lines: 75. Assertions in this inspector: 44.

- ok — every sound the event tables ask for exists — 44 distinct ids
- ok — every sound the game asks for can be made — 134 sounds built
- ok — the world event kinds were found — 25 kinds
- ok — every world event is heard — 25 events
- ok — every world event's sound exists — all resolve
- ok — no event plays the same sound twice — every event has one voice
- ok — the roster holds thirty ghosts — 30 ghosts
- ok — every one of the ninety voices resolves — 90 voices
- ok — every ghost has a voice profile of its own — no derived voices
- ok — the thirty ghosts are distinguishable by ear — 30 distinct idle voices
- ok — each ghost's three moments are three different sounds — 30 ghosts
- ok — the voice ids name the ghost and the moment — ghost_<id>_<moment>
- ok — a sound is silent at its reach
- ok — a sound is silent beyond its reach
- ok — a sound is full strength at the listener
- ok — the falloff never rises as the sound goes away
- ok — a sound is silent at its reach in the whole model — 0.0000
- ok — a sound is silent beyond its reach in the whole model
- ok — a shorter reach is quieter at every distance inside it — 12 m against 20 m
- ok — the reach of twelve metres silences the sound at twelve
- ok — a wall muffles and quietens — 900 Hz at -6 dB
- ok — the layers mix in the documented order — ambience < drone < player < world < ghost
- ok — every layer is heard over the one below it
- ok — the ghost's own voice is on the voice bus — voice
- ok — the sanity drone is a bed, on the ambience bus — ambience
- ok — a ghost event is heard in the ghost's own voice — 90 events
- ok — the ghost's voices go on the voice bus — every voice on the voice bus
- ok — the drone sits under the investigator's own steps — drone 0.5, player 0.9
- ok — a hunt pushes the room further down than a close ghost — 0.85 against 0.25
- ok — every map's bed is one the engine knows — 8 maps
- ok — the eight maps do not name the same bed — 8 distinct beds
- ok — every bed the engine knows is a bed something plays — 16 beds in use
- ok — the room can react to the state of the night — presence, tension, hunt
- ok — every bed the room can play can be built — 16 beds built
- ok — a voice is the same voice every time it is asked for
- ok — the noise is seeded by what it is
- ok — every tool id survives the director's normalisation unchanged — 13 ids
- ok — every tool in hand is heard: the EMF, the spirit box, the UV lamp, the D.O.T.S. — 4 tools
- ok — the tool in hand is the only layer the player runs — one loop at a time
- ok — a layer is started once and then modulated, not started again every frame — one source per layer
- ok — putting the tool away releases its layer — every handle stopped
- ok — the Myling hunt voice is limited to its 12 m rule range — [{"id":"heartbeat"},{"id":"breathing"},{"id":"ghost_myling_hunt","maxDistance":12},{"id":"staticBurst","maxDistance":12}]
- ok — without a ghost id the range is undefined (client secrecy by design) — [{"id":"heartbeat"},{"id":"breathing"},{"id":"staticBurst"}]
- ok — a ghost voice event carries its rule range from the event ghost — [{"id":"heartbeat"},{"id":"breathing"},{"id":"ghost_myling_hunt","maxDistance":12}]

**What this inspector proves:** 44 assertions about its subsystem in a node environment. **What it cannot prove:** anything a player sees, hears or touches. This is the proof machine at full strength — and it is the reason the team can be genuinely surprised by a screenshot.

### inspect-audio.ts — 58 ok, 0 FAIL, exit 0

Log lines: 61. Assertions in this inspector: 58.

- ok — a sound is silent at its reach
- ok — a sound is silent beyond its reach
- ok — a sound is full strength at the listener
- ok — a shorter reach is quieter at 1 m — 0.917 against 0.950
- ok — a shorter reach is quieter at 3 m — 0.750 against 0.850
- ok — a shorter reach is quieter at 6 m — 0.500 against 0.700
- ok — a shorter reach is quieter at 9 m — 0.250 against 0.550
- ok — a shorter reach is quieter at 11 m — 0.083 against 0.450
- ok — the Myling carries twelve metres — 12 m
- ok — the Myling is silent at twelve metres
- ok — the Myling is quieter than an ordinary sound inside its reach — 0.750 against 0.850
- ok — the chair scrape is synthesized — oneshot 0.75s
- ok — the body fall is synthesized — oneshot 0.5s
- ok — a dragged chair is spatial in the table
- ok — a dragged chair resolves through the ghostEvent sound path
- ok — a death carries the body fall
- ok — emitted event footstep resolves to a sound — footstep
- ok — emitted event door resolves to a sound — door
- ok — emitted event objectThrow resolves to a sound — objectThrow
- ok — emitted event lightFlicker resolves to a sound — lightFlicker
- ok — emitted event ghostBall resolves to a sound — ghostBall
- ok — emitted event ghostCandle resolves to a sound — ghostCandle
- ok — emitted event ghostDoll resolves to a sound — ghostDoll
- ok — emitted event heartbeat resolves to a sound — heartbeat
- ok — emitted event breath resolves to a sound — breath
- ok — emitted event playerDeath resolves to a sound — playerDeath
- ok — emitted event saltBreak resolves to a sound — saltBreak
- ok — emitted event sanityDrain resolves to a sound — sanityDrain
- ok — emitted event ghostEvent resolves to a sound — ghostEvent
- ok — ghostEvent type airball resolves to a sound — airball
- ok — ghostEvent type mimic resolves to a sound — mimic
- ok — map tanglewood bed amb_wind resolves — amb_wind
- ok — map tanglewood bed amb_house_settle resolves — amb_house_settle
- ok — map tanglewood bed amb_crickets resolves — amb_crickets
- ok — map grafton bed amb_wind resolves — amb_wind
- ok — map grafton bed amb_house_settle resolves — amb_house_settle
- ok — map grafton bed amb_distant_dog resolves — amb_distant_dog
- ok — map brownstone bed amb_wind resolves — amb_wind
- ok — map brownstone bed amb_corridor_echo resolves — amb_corridor_echo
- ok — map brownstone bed amb_house_settle resolves — amb_house_settle
- ok — map prison bed amb_wind resolves — amb_wind
- ok — map prison bed amb_corridor_echo resolves — amb_corridor_echo
- ok — map prison bed amb_chain_rattle resolves — amb_chain_rattle
- ok — map bleasdale bed amb_wind resolves — amb_wind
- ok — map bleasdale bed amb_animals resolves — amb_animals
- ok — map bleasdale bed amb_house_settle resolves — amb_house_settle
- ok — map maple_lodge bed amb_wind resolves — amb_wind
- ok — map maple_lodge bed amb_forest resolves — amb_forest
- ok — map maple_lodge bed amb_campfire resolves — amb_campfire
- ok — map maple_lodge bed amb_rain resolves — amb_rain
- ok — map sunny_meadows bed amb_wind resolves — amb_wind
- ok — map sunny_meadows bed amb_corridor_echo resolves — amb_corridor_echo
- ok — map sunny_meadows bed amb_hospital_wheel resolves — amb_hospital_wheel
- ok — map point_hope bed amb_wind resolves — amb_wind
- ok — map point_hope bed amb_sea resolves — amb_sea
- ok — map point_hope bed amb_gull resolves — amb_gull
- ok — map point_hope bed amb_house_settle resolves — amb_house_settle
- ok — every registered map bed is used by at least one map — all used

**What this inspector proves:** 58 assertions about its subsystem in a node environment. **What it cannot prove:** anything a player sees, hears or touches. This is the proof machine at full strength — and it is the reason the team can be genuinely surprised by a screenshot.

### inspect-beds.ts — 54 ok, 0 FAIL, exit 0

Log lines: 81. Assertions in this inspector: 54.

- ok — every bed the game plays has a material — 16 beds
- ok — every bed is made of the material it was designed from — 16 beds match the design
- ok — no two beds are the same material — 16 distinct materials
- ok — two beds in the same family are never on top of each other — 5 families
- ok — every bed the room can play can be built — 16 beds built
- ok — every location's beds are beds the engine knows — 8 locations
- ok — every map bed is a bed a location actually plays — 13 map beds in use
- ok — no two locations are made of the same material — 8 distinct materials
- ok — no two locations share every bed they play — 8 locations, all different
- ok — a location's beds do not fight for the same band of sound — every stack is spread out
- ok — the presence bed swells as the ghost comes close — 0 at 30 m, 0.5 at 6 m, 1 on top of the player
- ok — the presence bed is silent beyond the distance the ghost counts as near — 0 at 30 m
- ok — the presence bed is at its loudest when the ghost is on top of the player — 1
- ok — the presence bed does not move when the investigator loses their nerve — 0 against 0
- ok — the tension bed rises as the investigator loses their nerve — 0 at 100 sanity, 0.65 at 20, 1 at 0
- ok — the tension bed is silent while the investigator is steady — 0
- ok — the tension bed does not move when the ghost comes close — the same at 0 m and at 30 m
- ok — the hunt bed is on while the ghost is hunting — 1 hunting, 0 not hunting
- ok — the room is pushed down when the ghost is close — 0.25
- ok — the room is pushed down further while the ghost hunts — 0.85 against 0.25 for a close ghost
- ok — the three state beds answer three different things — the ghost, the nerve and the hunt
- ok — the ghost counts as near at twelve metres everywhere — the room 12 m, the presence voice 12 m, the heartbeat 12 m
- ok — the drone fades in under thirty sanity — 30
- ok — the breathing comes up under forty-five sanity — 45
- ok — the room tightens under fifty-five sanity — 55
- ok — the documentation says the same twelve metres, thirty and forty-five — mechanics.md section 10
- ok — a state bed plays inside the level it was designed at — the presence bed at half is 0.3, not 0.5
- ok — the room plays at the ceiling the mix gives it — the ambience bus at 0.6, the mix says 0.6
- ok — each bracketing moment makes exactly one sound — van=vanDoor, truck=truckRadio, contractStart=contractStart, contractEnd=contractEnd, bell=bellStrike
- ok — no two bracketing moments make the same sound — vanDoor, truckRadio, contractStart, contractEnd, bellStrike
- ok — the bell is a sound in the world, not in the head — bellStrike:spatial
- ok — the bell is not a local cue, so it cannot be heard twice — nothing
- ok — the bell is a sound the engine can make — bellStrike
- ok — the bell is raised once in the whole game — main.ts
- ok — the bell is raised with a position, so it is heard where it was rung — kind: 'bell', pos: bell
- ok — the bell is not queued as a local cue — 0 cues
- ok — the bell is raised only in Brownstone, and only by the host — guarded by the map id and the host
- ok — the night is framed in order: the van, the radio, the bell, the contract — van, truck, bell, contractStart
- ok — the director plays the cues once each, in order — vanDoor, truckRadio, contractStart
- ok — the director plays the bell in the world, once — bellStrike
- ok — the bell is heard where it was rung — 31,6,14
- ok — the director does not play a second copy of the contract beginning — 1 copies
- ok — the director does not play the bell in the head as well — 0 copies
- ok — the contract-start sound carries the van and the radio no more — the sound is the opening and nothing else
- ok — the event table no longer says nothing rings the bell — the entry describes the bell the school rings
- ok — the event table says the bell belongs to Brownstone — the entry names the building
- ok — the documentation says the bell is only heard in Brownstone — mechanics.md section 10
- ok — the falloff never rises as the sound goes away
- ok — a sound is silent at its reach and beyond it — 12 m, 20 m, 30 m and 45 m
- ok — a shorter reach is quieter at every distance inside it — 12 m against 20 m
- ok — a far sound is quiet, not loud — at 40 m 0.003, at 10 m 0.087, at the listener 1.000
- ok — the panner is the inverse distance model, so distance is quietness — inverse
- ok — the panner is the HRTF model, so a sound has a side — HRTF
- ok — no emitter is put on the linear distance model — the linear model is louder than the inverse one inside the reach

**What this inspector proves:** 54 assertions about its subsystem in a node environment. **What it cannot prove:** anything a player sees, hears or touches. This is the proof machine at full strength — and it is the reason the team can be genuinely surprised by a screenshot.

### inspect-boot.ts — 14 ok, 0 FAIL, exit 0

Log lines: 29. Assertions in this inspector: 14.

- ok — the economy module exports what the host calls
- ok — the data module exports what the host calls
- ok — the rules module exports what the host calls
- ok — the level module exports what the host calls
- ok — the ghost module exports what the host calls
- ok — the objective module exports what the host calls
- ok — the audio director exports what the host calls
- ok — the prop module exports what the host calls
- ok — the host calls only what the interface has - 24 calls
- ok — the host calls only what the equipment has - 6 calls
- ok — the host calls only what the wallet has - 4 calls
- ok — the host calls only what the session has - 11 calls
- ok — the wallet can buy something
- ok — the wallet takes a share - 100

**What this inspector proves:** 14 assertions about its subsystem in a node environment. **What it cannot prove:** anything a player sees, hears or touches. This is the proof machine at full strength — and it is the reason the team can be genuinely surprised by a screenshot.

### inspect-bots.ts — 44 ok, 0 FAIL, exit 0

Log lines: 53. Assertions in this inspector: 44.

- ok — a pill puts the nerve back — 70 after the pill
- ok — the pill says what it did — You feel steadier (+30 sanity)
- ok — a pill at full nerve does nothing — 100 nerve
- ok — and it says so — You feel steadier (+30 sanity)
- ok — an investigator burns the smoke when the ghost is close — smudge, emf, emf, emf
- ok — and tells the team — It is here. Run!
- ok — a bot does not re-burn smudge at an already-smoked-out ghost — smudge burns 1 while frozen, 2 after it moved and returned
- ok — a blinded ghost is not smoked again even after it moves — burns 1 initial, 1 while blinded+moved, 2 once unblinded
- ok — a stationary unblinded ghost is smoked on cooldown — 2 burns in 15s at a stationary unblinded ghost (mode investigate, sanity 83.7, defenceTimer 10.2, toolTimer 0.6)
- ok — a bot on a no-medication tier never burns a pill — 0 pills, 9 readings in 10s at sanity 20
- ok — off that tier, low sanity still takes cooldown-spaced pills — 5 pills in 5s at sanity 20
- ok — a bot at full sanity never burns a pill — 0 pills in 3s at sanity 100
- ok — an investigator does not waste the smoke on a ghost that is far away — emf, spiritbox, thermometer, emf
- ok — an investigator reads with a tool that reads — emf, spiritbox, thermometer, emf, spiritbox, thermometer, emf
- ok — and cycles through the kit so the team gathers different evidence — emf, spiritbox, thermometer
- ok — an investigator with no nerve left takes a pill — pills, pills, pills, pills, pills, pills, pills, pills, pills, pills, pills, pills, pills, pills, pills, pills, pills
- ok — a ghost event sends the investigator to investigate — investigate
- ok — a teammate beyond the group radius makes the bot regroup — regroup
- ok — a teammate list that includes the bot itself does not regroup — explore
- ok — a pill restores the controller sanity on the next tick — 49.983333333333334 after the pill
- ok — a bot pill spends exactly once from the shared wallet — spends 1
- ok — a refused bot pill spend restores nothing — spends 1
- ok — a bot salt pour creates a pile where the bot stands — 1 pile(s) after the pour
- ok — a bot smudge burns and registers where the bot lit it — 1 burn(s), 1 burning
- ok — a pill restores exactly its amount, once per pill — 50 after one pill, 80 after a second
- ok — upgrades reach a bot kit exactly as they reach the player kit — crucifix radius 4 -> 5 at rank 2
- ok — bots tick and use tools through their own equipment instance — bot loop in main.ts
- ok — the bot equipment context reaches the wallet, the session and the ghost — equipmentContextAt callbacks in main.ts
- ok — spawnBots applies the wallet upgrade ranks to each bot kit — spawnBots in main.ts
- ok — bots spend pills from the shared wallet at spawn wiring — createBot spendPill in spawnBots, main.ts
- ok — the human pill spend sits inside restoreSanity, before the restore — restoreSanity callback in main.ts equipmentContext
- ok — the bot context carries ghostBlinded and noMedication from the host — botCtx construction in main.ts
- ok — a failed voice link toasts the peer name and plain reason — voice subscription in main.ts
- ok — wallet load passes undefined for absent paidContracts — readStoredWallet in src/game/economy/wallet-storage.ts
- ok — a wallet that was never stored is a new wallet and is paid at once — freshWalletSnapshot in src/game/economy/wallet-storage.ts
- ok — the boot path restores the wallet through the stored-form module — loadWallet in main.ts
- ok — shop callbacks pass the tier profile to buy and upgrade — openShop callbacks in main.ts
- ok — the no-medication refusal is named before the generic one — openShop refusal derivation in main.ts
- ok — a bot death on a permadeath tier ends the contract through finishMatch — playerDeath bot branch in main.ts
- ok — the ghost context smudge piles include every bot kit — ghostContext smudgePiles in main.ts
- ok — the ghost avatar despawns on every exit from in_game — restoreMenuScene + finishMatch in main.ts
- ok — the airball event names the throwWhoosh sound — airball emit in behaviours.ts
- ok — the bot snapshot carries the bot sprint state — collectPlayerStates bot block in main.ts
- ok — the bot snapshot carries the bot held tool — collectPlayerStates bot block in main.ts

**What this inspector proves:** 44 assertions about its subsystem in a node environment. **What it cannot prove:** anything a player sees, hears or touches. This is the proof machine at full strength — and it is the reason the team can be genuinely surprised by a screenshot.

### inspect-career.ts — 59 ok, 0 FAIL, exit 0

Log lines: 75. Assertions in this inspector: 59.

- ok — a new record is empty
- ok — a night is written down
- ok — the same night twice is one night - 1 nights on the record
- ok — the money the nights have paid is on the record - $150
- ok — the ghost the team named is on the record - demon
- ok — the record counts the nights, the survivors and the money - 2 nights, 1 survived, $150
- ok — a night the team did not name does not count as a ghost named - demon
- ok — the record is written under its own key - umbra.career
- ok — the record survives a reload - 2 nights after the reload
- ok — the nights come back in the order they were played - night-2 is the newest
- ok — a record that cannot be read is an empty record, not a broken one
- ok — the record opens with a sentence - 2 contracts. 1 night ended with the team walking back to the truck, and you have 1 ghost named.
- ok — the record is not a table
- ok — every night reads as a sentence - At Browns Point, The Jinn was never named. The team did not make it out. It paid nothing. It took 3m 0s.
- ok — a night that paid nothing says so - At Browns Point, You named the Demon. Everyone got out. $150. It took 7m 0s.
- ok — a night the team lost says so
- ok — the journal is a list of sentences in the markup
- ok — the ghosts the player has named are listed in their own words - Named: Demon. You have met 2 ghosts in total.
- ok — the record says what the nights are worth - $150
- ok — a contract that was abandoned pays nothing - The contract was abandoned. It paid nothing.
- ok — a contract that was lost pays nothing - The contract was lost. It paid nothing.
- ok — a contract that was won is paid in full - $300
- ok — the parts of the award add up to the total - 300 against 300
- ok — the breakdown is per investigator: survivor count does not scale it - survival $36 at 0 survivors standing, as at 4
- ok — a harder ghost is paid more - $252 against $348
- ok — a harder tier is paid more - $209 against $674
- ok — the report says the number the wallet took - Each survivor was paid $324.
- ok — the report says nothing was paid when nothing was paid - The contract was lost. It paid nothing.
- ok — the same night cannot be paid twice - 324 after a second payout of the same night
- ok — a night that was paid for cannot be paid for again after a reload - 324 after the reload
- ok — a payout with no contract id is refused, both times - 0 after two id-less payments
- ok — the snapshot carries the granted set - crucifix
- ok — a sold granted crucifix is not re-granted after a reload - owned 0, cash 515
- ok — a fresh economy over the same snapshot also cannot re-grant - owned 0
- ok — a legacy snapshot without granted still cannot re-grant owned kit - owned 0
- ok — wallet snapshot stays a tripwire-small fraction of quota at 2000 nights - 88102 chars
- ok — career snapshot stays a tripwire-small fraction of quota at 2000 nights - 259186 chars
- ok — a payout from two nights ago is still refused after restore - replayed N-1 credited 0
- ok — career retention is capped at CAREER_MAX_ENTRIES, newest kept - retained 1000, oldest tanglewood:medium:identify:spirit:1001000
- ok — an oversized legacy career snapshot trims to the cap on load - retained 1000
- ok — career trimming leaves wallet granted/paidContracts untouched - granted crucifix
- ok — a pre-paidContracts save refuses its first payout, then pays normally - first 0, second 300, money 400
- ok — a present-but-empty paidContracts pays at once - credited 300
- ok — the unknown-paid state survives a snapshot round-trip - credited 0
- ok — the same night recorded again after a reload is still one night - entries 1
- ok — a distinct night after the reload still records - entries 2
- ok — buying pills on a no-medication tier is refused, wallet unchanged - money 200, pills owned 0
- ok — buying pills on a medication tier pays and grants the use - money 180, uses 1
- ok — a buy with no tier supplied behaves as before - salt uses 2
- ok — a valid upgrade charges once and raises the rank - rank 1, money 99980
- ok — a pills upgrade on a no-medication tier is refused, wallet unchanged - money 100000, rank 0
- ok — an upgrade with insufficient funds is refused unpaid - money 0
- ok — an upgrade past max rank is refused unpaid - rank 5, money 999820
- ok — a quota failure on saveCareer is signalled, not swallowed - saveCareer returned false
- ok — saveCareer succeeds once storage recovers and the record loads back - entries 1
- ok — trimCareerSnapshot keeps exactly the newest entries - kept 100, first trim-1400
- ok — trimCareerSnapshot to zero keeps nothing - kept 0
- ok — summary totals stay lifetime-true past the retention cap - contracts 1200, earned 12000, identified spirit
- ok — a pre-counter legacy snapshot derives lifetime totals from its entries - contracts 1500, earned 15000

**What this inspector proves:** 59 assertions about its subsystem in a node environment. **What it cannot prove:** anything a player sees, hears or touches. This is the proof machine at full strength — and it is the reason the team can be genuinely surprised by a screenshot.

### inspect-contracts.ts — 45 ok, 0 FAIL, exit 0

Log lines: 206. Assertions in this inspector: 45.

- ok — there are eight buildings to play in - tanglewood, grafton, brownstone, prison, bleasdale, maple_lodge, sunny_meadows, point_hope
- ok — there are thirty ghosts to meet - aswang, banshee, dayan, deildegast, demon, deogen, gallu, goryo, hantu, jinn, kormos, mare, moroi, myling, obake, obambo, oni, onryo, phantom, poltergeist, raiju, revenant, shade, spirit, thaye, the_mimic, the_twins, wraith, yokai, yurei
- ok — there are four tiers and seven kinds of contract - easy, medium, insane, challenge / identify, bone, urn, relic, photo, smudge, escape
- ok — the easy pool and the objective table offer the same contracts - identify, bone, urn, relic, photo, smudge, escape
- ok — the medium pool and the objective table offer the same contracts - identify, bone, urn, relic, photo, smudge, escape
- ok — the insane pool and the objective table offer the same contracts - identify, bone, urn, relic, photo, smudge
- ok — the challenge pool and the objective table offer the same contracts - identify, bone, urn, relic
- ok — every building has a ball in it, so every building can push a ghost orb - 8 of 8 buildings
- ok — the generator produced at least two hundred contracts - 287 contracts from 286 requests
- ok — every contract can be finished in the building it was given - 287 contracts
- ok — every contract is solvable from its own readings - 287 contracts
- ok — every contract is honest about the ghost haunting the building - 287 contracts
- ok — every contract is paid the rules' money - 287 contracts
- ok — no contract offers a kind of contract its tier does not - every objective is in its tier's pool
- ok — every delivery contract puts its object somewhere an investigator can reach - every item is in a room and in reach
- ok — every tool a contract needs is a tool the game has - every tool is in the catalogue
- ok — a contract that cannot produce a reading says so plainly - 0 contracts carry the note
- ok — the board names the ghost from the contract's own readings - 287 contracts named
- ok — no other ghost fits the readings the contract leaves behind - one ghost fits every contract
- ok — every contract promises the readings its board rules with - the identifying readings come from the ghost's own roster entry
- ok — every ghost in the roster can be named on the board - all thirty can be named
- ok — every award is exactly what contractReward pays - 287 contracts paid
- ok — the rules pay the hand-worked table, tier by tier, kind by kind - 16 hand-worked entries agree
- ok — a published payout credits a fresh wallet by exactly its share, once - 226 credited of 226 promised
- ok — every building produced contracts - tanglewood: 34, grafton: 41, brownstone: 36, prison: 35, bleasdale: 35, maple_lodge: 35, sunny_meadows: 34, point_hope: 37
- ok — every tier produced contracts - easy: 72, medium: 103, insane: 64, challenge: 48
- ok — every ghost played a part in a contract - all thirty
- ok — every kind of contract was on offer at least once - identify: 48, bone: 45, urn: 49, relic: 41, photo: 41, smudge: 34, escape: 29
- ok — most contracts put the ghost in a room of its own - 287 haunt a room of their own, 0 were issued without one
- ok — a contract the tier does not offer is refused - the challenge tier does not offer a escape contract
- ok — a contract in a building that does not exist is refused - there is no building called atlantis
- ok — a contract with a ghost that does not exist is refused - there is no ghost called gengar
- ok — a ghost with no room of its own in the building is refused - The Demon has no room of its own in this building - it prefers bedroom, hobby_room, foyer - so it will haunt whatever it finds.
- ok — a photo contract for the Phantom proves - the camera frames the Phantom in the Living Room at 3.0 m and takes the picture and vanishes for 5 s once it is filmed
- ok — a photo contract in a building with no rooms is refused - the Phantom has no room in this building that an investigator can walk to and frame
- ok — a smudge contract proves through the real controller blind - a smudge stick burns and holds the Spirit out of its room for 180.0 s
- ok — smoke beyond its radius does not blind the ghost - mode after far smoke: roam
- ok — a Goryo identify contract proves under its real constraints - goryo
- ok — a spirit-box reading for a ghost that hides from the box is an obstacle - the Shade leaves no spirit box reading to hear
- ok — a salt reading for a ghost with no salt evidence is an obstacle - the Shade leaves no disturbed-salt reading
- ok — every refusal says why in plain words - 0 combinations refused, 0 different reasons
- ok — the host asks for a contract before the night starts - the contract is asked for first and the match is entered after it
- ok — a refused contract stops the night before it starts - the lobby is told why, and the match is not entered
- ok — the host tells the room where the item goes before the night starts - the placement is written into the shared state, then the state is published
- ok — the clients place the item where the host published it - the client reads the placement from the state, keeps it to its own night, checks its shape, and puts the item there

**What this inspector proves:** 45 assertions about its subsystem in a node environment. **What it cannot prove:** anything a player sees, hears or touches. This is the proof machine at full strength — and it is the reason the team can be genuinely surprised by a screenshot.

### inspect-equipment.ts — 36 ok, 0 FAIL, exit 0

Log lines: 61. Assertions in this inspector: 36.

- ok — the medicine puts the investigator nerve back - 30 points, spends 1
- ok — the medicine says what it did - You feel steadier (+30 sanity)
- ok — the medicine does nothing on the challenge tier - 0 points, spends 0
- ok — the medicine says why it did nothing - The medication does nothing on this tier
- ok — the crucifix protects the place it was raised
- ok — the crucifix does not protect the whole building
- ok — the crucifix says where it was raised
- ok — the crucifix burns down near the ghost - 12.9 s of burning
- ok — the crucifix holds while the ghost is far away
- ok — the salt is poured on the floor
- ok — the pile is there afterwards
- ok — the ghost scatters the pile it walks over
- ok — a ghost that does not disturb salt leaves the pile whole - five seconds standing in the pile, signal zero
- ok — a ghost that disturbs salt breaks the pile and leaves the reading - broken true, reading salt
- ok — recording a scattered remote pile puts the salt reading pending - noteSaltDisturbed with the signal live
- ok — the upgrade widens the salt pile - 1.20 m against 1.32 m
- ok — a heavier pile survives more passes of the ghost - 1 passes against 3
- ok — and it is still whole before the last pass - 3 passes to scatter it
- ok — and it is scattered on the last one
- ok — the host records the salt reading when it scatters a remote pile - main.ts scatterSalt wrapper
- ok — the wheel walks to the next tool - emf
- ok — the wheel keeps walking - spiritbox
- ok — the wheel wraps at the end of the loadout - flashlight
- ok — the wheel walks back the other way - spiritbox
- ok — a wheel that does not turn changes nothing - spiritbox
- ok — the camera in the hand is heard - cameraShutter
- ok — the picture names the same shutter - cameraShutter
- ok — photographing an empty room takes no picture - nothing
- ok — an empty room reads as nothing in frame - Nothing in frame
- ok — a harder tier burns through the gear faster - 6.0 s against 4.0 s
- ok — a quiet field reads level 0 - value=0
- ok — a middling field reads level 2 after the needle settles - value=2
- ok — sub-5 readings emit the emfRead beep event - 2 emfRead emits
- ok — a full field reads level 5 as positive evidence - value=5
- ok — a full writing signal reads as writing - value=1 evidence=writing
- ok — no writing signal reads as nothing - value=0

**What this inspector proves:** 36 assertions about its subsystem in a node environment. **What it cannot prove:** anything a player sees, hears or touches. This is the proof machine at full strength — and it is the reason the team can be genuinely surprised by a screenshot.

### inspect-ghost-los.ts — 9 ok, 0 FAIL, exit 0

Log lines: 10. Assertions in this inspector: 9.

- ok — same-room pair at eye height sees over the floor slab — from (0, 1.6, 0) to (3, 1.6, 0) — got true, want true
- ok — a pair inside the slab, below the floor surface, is blocked — from (0, -0.1, 0) to (3, -0.1, 0) — got false, want false
- ok — a segment climbing through the slab from below is blocked — from (0, -0.6, 0) to (0, 1.6, 0) — got false, want false
- ok — a full-height wall blocks at eye height — from (0, 1.6, 0) to (4, 1.6, 0) — got false, want false
- ok — a segment at eye height clears a 1 m wall — from (0, 1.6, 0) to (4, 1.6, 0) — got true, want true
- ok — a collider marked occludes: false does not block — from (0, 1.6, 0) to (4, 1.6, 0) — got true, want true
- ok — a closed door blocks at eye height — from (0, 1.6, 0) to (0, 1.6, 4) — got false, want false
- ok — a closed door is seen over its top — from (0, 2.5, 0) to (0, 2.5, 4) — got true, want true
- ok — an open door lets the sight line through — from (0, 1.6, 0) to (0, 1.6, 4) — got true, want true

**What this inspector proves:** 9 assertions about its subsystem in a node environment. **What it cannot prove:** anything a player sees, hears or touches. This is the proof machine at full strength — and it is the reason the team can be genuinely surprised by a screenshot.

### inspect-ghosts.ts — 259 ok, 0 FAIL, exit 0

Log lines: 305. Assertions in this inspector: 259.

- ok — the hideFromSpiritBox ability belongs to a ghost — aswang, banshee, deildegast, demon, goryo, hantu, jinn, myling, obake, obambo, oni, raiju, revenant, shade, thaye
- ok — the hideFromSpiritBox ability is read by the code that plays it — src/game/contracts/readings.ts:133
- ok — the stealsSalt ability belongs to a ghost — hantu
- ok — the stealsSalt ability is read by the code that plays it — src/game/ghosts/behaviours.ts:353
- ok — the mimicsVoice ability belongs to a ghost — myling
- ok — the mimicsVoice ability is read by the code that plays it — src/game/ghosts/behaviours.ts:539
- ok — the drainsSanity ability belongs to a ghost — jinn, moroi, yurei
- ok — the drainsSanity ability is read by the code that plays it — src/game/ghosts/behaviours.ts:625
- ok — the cannotMoveInLight ability belongs to a ghost — onryo
- ok — the cannotMoveInLight ability is read by the code that plays it — src/game/ghosts/behaviours.ts:141
- ok — the teleports ability belongs to a ghost — wraith
- ok — the teleports ability is read by the code that plays it — src/game/ghosts/behaviours.ts:694
- ok — the roster sets no ability the schema does not have
- ok — the rule sense is read — src/game/ghosts/controller.ts:1931
- ok — the rule senseRange is read — src/game/ghosts/rules.ts:575
- ok — the rule stalkRange is read — src/game/ghosts/controller.ts:1925
- ok — the rule huntSpeed is read — src/game/ghosts/controller.ts:741
- ok — the rule fixedSpeedCondition is read — src/game/ghosts/controller.ts:1690
- ok — the rule huntSpeedValue is read — src/game/ghosts/controller.ts:1689
- ok — the rule farSpeed is read — src/game/ghosts/controller.ts:889
- ok — the rule nearSpeed is read — src/game/ghosts/controller.ts:1652
- ok — the rule closeRange is read — src/game/ghosts/controller.ts:1660
- ok — the rule blockedByFlame is read — src/game/ghosts/controller.ts:1838
- ok — the rule cannotHuntSameRoom is read — src/game/ghosts/controller.ts:1850
- ok — the rule smudgeResist is read — src/game/ghosts/controller.ts:2468
- ok — the rule crucifixRadiusFactor is read — src/game/ghosts/controller.ts:1982
- ok — the rule saltImmune is read — src/game/ghosts/controller.ts:591
- ok — the rule huntThresholdInLight is read — src/game/ghosts/controller.ts:1797
- ok — the rule huntThresholdWhileTalking is read — src/game/ghosts/controller.ts:1801
- ok — the rule huntsAtAnySanityAfterFlames is read — src/game/ghosts/controller.ts:499
- ok — the rule onlyTargetsOne is read — src/game/ghosts/controller.ts:838
- ok — the rule states is read — src/game/ghosts/controller.ts:418
- ok — the rule stateSeconds is read — src/game/ghosts/controller.ts:381
- ok — the rule ageing is read — src/game/ghosts/controller.ts:382
- ok — the rule vanishesWhenFilmed is read — src/game/contracts/finishing.ts:599
- ok — the rule cameraOnly is read — src/game/ghosts/presence.ts:156
- ok — the rule speedWithLineOfSight is read — src/game/ghosts/controller.ts:1645
- ok — the rule alwaysThrows is read — src/game/ghosts/controller.ts:974
- ok — the rule throwCount is read — src/game/ghosts/controller.ts:980
- ok — the rule throwDrainsSanity is read — src/game/ghosts/controller.ts:993
- ok — the rule voiceRange is read — src/game/audio-director/director.ts:150
- ok — the rule drainsSanityHit is read — src/game/ghosts/controller.ts:1193
- ok — the rule sightDrainFactor is read — src/game/ghosts/behaviours.ts:649
- ok — the rule teleportsToPlayer is read — src/game/ghosts/behaviours.ts:699
- ok — the rule speedRamp is read — src/game/ghosts/controller.ts:1595
- ok — the rule huntsAtAnySanityChance is read — src/game/ghosts/controller.ts:480
- ok — the rule huntThresholdWhileSprinting is read — src/game/ghosts/controller.ts:1807
- ok — the rule huntThresholdWithEquipment is read — src/game/ghosts/controller.ts:1814
- ok — the rule huntCooldownFactor is read — src/game/ghosts/controller.ts:1481
- ok — the rule huntLengthFactor is read — src/game/ghosts/controller.ts:1519
- ok — the rule speedByTemperature is read — src/game/ghosts/controller.ts:956
- ok — the rule slowsByPropsMoved is read — src/game/ghosts/controller.ts:1181
- ok — the rule eventFrequencyFactor is read — src/game/ghosts/controller.ts:2017
- ok — the rule singsOften is read — src/game/ghosts/behaviours.ts:362
- ok — the rule neverEvents is read — src/game/ghosts/behaviours.ts:326
- ok — the rule neverTurnsLightsOn is read — src/game/ghosts/behaviours.ts:576
- ok — the rule neverTurnsLightsOff is read — src/game/ghosts/behaviours.ts:341
- ok — the rule silentFootsteps is read — src/game/ghosts/controller.ts:2113
- ok — the rule visibleAtCloseRange is read — src/game/ghosts/presence.ts:171
- ok — the rule visibleWhileHunting is read — src/game/ghosts/presence.ts:150
- ok — the rule huntVanishSeconds is read — src/game/ghosts/controller.ts:936
- ok — the rule huntVanishPeriod is read — src/game/ghosts/controller.ts:940
- ok — the rule drainsOnSight is read — src/game/ghosts/controller.ts:1171
- ok — the rule walksToRandomPlayer is read — src/game/ghosts/controller.ts:1184
- ok — the rule slamsDoors is read — src/game/ghosts/behaviours.ts:347
- ok — the rule curseSeconds is read — src/game/ghosts/controller.ts:1144
- ok — the rule curseDrainFactor is read — src/game/ghosts/behaviours.ts:658
- ok — the rule modelBlinkSeconds is read — src/game/ghosts/controller.ts:936
- ok — the rule fakeGhostOrbs is read — src/game/ghosts/evidence.ts:259
- ok — the rule copiesGhosts is read — src/game/ghosts/controller.ts:387
- ok — the rule staysNearFavouriteRoom is read — src/game/ghosts/controller.ts:856
- ok — the rule paranormalInterval is read — src/game/ghosts/controller.ts:1125
- ok — the rule spiritBreath is read — src/game/ghosts/controller.ts:1204
- ok — the rule fingerprints is read — src/game/equipment/system.ts:126
- ok — the rule moreActiveNearPlayers is read — src/game/ghosts/controller.ts:2020
- ok — the rule ragesWithTools is read — src/game/ghosts/controller.ts:591
- ok — the rule dotsOnlyWhenRoomEmpty is read — src/game/ghosts/evidence.ts:205
- ok — the rule huntSenseRange is read — src/game/ghosts/controller.ts:1011
- ok — the Onryo owns the hunt-at-any-sanity rule — after 3 flames
- ok — the Yokai does not own the hunt-at-any-sanity rule
- ok — the Onryo counts the flames it puts out — 3 flames
- ok — the Onryo hunts at any sanity after its third flame — threshold 1.00
- ok — the Onryo comes for a team that still has its nerve
- ok — the count is spent by the hunt it paid for — 0 left
- ok — three deaths do not make the Onryo hunt at any sanity — threshold 0.60
- ok — three deaths do not make the Yokai hunt at any sanity — threshold 0.50
- ok — the Onryo puts out flames more often once investigators have died — 15.0s against 20.9s
- ok — the Yokai hunts at 80 percent while its room is being talked in — threshold 0.80
- ok — the Yokai goes back to its own number when the room falls silent — threshold 0.50
- ok — the Yokai does not hear a team talking in another room — threshold 0.50
- ok — the plain threshold carries the tier bonus — easy 0.50, insane 0.60, base 0.5
- ok — the two-state threshold carries the tier bonus — calm base 0.1, insane 0.20
- ok — the lit-room threshold carries the tier bonus — lit base 0.4, insane 0.50
- ok — the Aswang takes no broken-gap breather after a hunt — second hunt inside 12s of a broken team being hunted
- ok — an ordinary ghost still sits out the broken gap — one hunt, then the gap, team broken throughout
- ok — a permanent-hunt tier takes no gap even while the team holds on — second hunt inside 12s at full sanity on challenge
- ok — patience hunts arrive on the tier interval, easy rarest — easy first hunt 103.0s (base 102.5), insane 78.0s (base 77.5)
- ok — exactly one ghost takes no breather at all — aswang
- ok — the Thaye starts at 2.75 m/s — 2.75 m/s
- ok — the Thaye starts hunting at 75 percent sanity — 0.75
- ok — the Thaye ages ten times — 10 age steps
- ok — the Thaye ends at 1 m/s — 1 m/s
- ok — the Thaye ends at 15 percent sanity — 0.15
- ok — the Thaye does not use the Obambo two-state rule
- ok — the Thaye hunts at 15 percent sanity once it has aged out — threshold 0.15
- ok — the Thaye hunts at 2.75 m/s while it is young — 2.75 m/s
- ok — the Thaye hunts at 1 m/s once it has aged out — 1.00 m/s
- ok — the Phantom can be filmed — the real game photographs it, and that is its tell
- ok — the Phantom vanishes when it is filmed — 5.0s
- ok — the Phantom stays off the camera while it is gone
- ok — an ordinary ghost can be filmed
- ok — a ghost that has been filmed drops out of the picture
- ok — a ghost that has been filmed comes back
- ok — the Goryo is invisible to the naked eye while it walks — the camera is the only pair of eyes that finds it
- ok — the Goryo is seen through a camera
- ok — the Goryo is seen through a camera
- ok — the Goryo manifests when it hunts — mode hunt
- ok — a higher event frequency shortens the event interval — 26.7s against 14.9s
- ok — the ghost with the higher tier works the world over sooner — 16.4s against 28.3s
- ok — a higher sanity drain scales the nerve drain — 1.200 against 2.040 a second
- ok — a tier that never stops hunting comes for a sane team
- ok — a ghost with no tier waits for its patience
- ok — a ghost with no tier works the world over as often as the base game
- ok — a ghost with no tier bleeds the nerve as fast as the base game
- ok — a lit flame within 4 m holds the Onryo off
- ok — an ordinary lamp fitting does not hold the Onryo off
- ok — a ghost that is walking the building is invisible — it has no body until it manifests
- ok — a ghost with the D.O.T.S. evidence shows a silhouette in the beam — resolved 1.00
- ok — the silhouette is only there while the beam is on it
- ok — a ghost that manifests during a hunt is seen — mode hunt
- ok — a ghost that manifests during a ghost event is seen
- ok — the fade is continuous: the ghost resolves as the beam catches it — 32 frames between nothing and solid
- ok — the ghost does not strobe on the rim of the beam — the flag has a gap between its two thresholds
- ok — the Goryo only shows its silhouette when nobody is in its room — 0 with a player in the room, 0.20 on its own
- ok — the Goryo does not freeze when a player is watching it — mode retreat, moved 10.8m in 5s under observation
- ok — the Goryo shows no D.O.T.S. signal while its room is occupied — 0 occupied, 0.20 empty
- ok — a ghost that has just been photographed vanishes from the picture — 4.8s of nothing there
- ok — the Mare puts the lights out — intensity 0
- ok — the Mare never turns a light on — the brightest it managed was 1.2
- ok — the Raiju never turns the lights off — intensity 1.2
- ok — the Onryo never lights a fire source itself — the brightest it managed was 1.2
- ok — the Hantu takes the salt the investigators poured out
- ok — the Hantu breathes freezing air on a hunt while the power is off
- ok — the Yurei slams the doors on the investigators
- ok — the Wraith cannot be tracked by its footsteps — 0 steps against 9
- ok — the Wraith leaves no footprints and the Obake does — 0 against 0.69
- ok — the Oni never performs the airball ghost event — the Oni never has it in its pool, another ghost does
- ok — the Aswang accelerates with line of sight and tops out after 8.7 seconds — 1.70 m/s at first, 2.53 m/s after nine seconds
- ok — the general ghost takes thirteen seconds of being watched to reach 2.8 m/s — 2.80 m/s
- ok — the Aswang hunts with no grace period at all — 0.0s against 13.9s
- ok — the Dayan slows down while its victim stands still — 1.20 m/s standing, 2.25 m/s walking
- ok — the Jinn keeps 2.5 m/s while it can see a player and the power is on — 2.50 m/s with the power on
- ok — the Raiju keeps 2.5 m/s while there is live equipment near it — 2.50 m/s with the gear out
- ok — the Revenant is slow until it has detected somebody — 1.00 m/s blind in a hunt, 3.00 m/s detected
- ok — the Revenant roams at its slow pace until it detects somebody — 1.00 m/s roaming undetected
- ok — the Deildegast slows by a tenth for every prop the investigators move — 3.00 m/s against 2.90 m/s
- ok — the Hantu is slow in a warm room and quick below freezing — 1.40 m/s in a warm room, 2.70 m/s below freezing
- ok — the Hantu is slowed by a warm room it can read for itself — 2.70 m/s in a cellar
- ok — the Obambo hunts shorter while it is aggressive — 36.4s calm against 21.8s aggressive
- ok — the Kormos hunts at 70 percent while somebody is sprinting near it — 0.7
- ok — the Raiju hunts at 65 percent while the team has its equipment out — 0.65
- ok — the Demon can start a hunt at any sanity
- ok — the Demon only ever does it when the dice say so
- ok — the Oni is more active the closer the investigators are — 9.0s near, 18.0s far
- ok — a crucifix held continuously does not enrage the Gallu — enraged false, salt 1, threshold 0.60 of 0.6
- ok — the Gallu rages when the team brings its tools out again and calms down after a hunt — raged true, calmed false
- ok — an enraged Gallu walks over salt without disturbing it — 0 while raged, 1 calmed
- ok — the enraged Gallu hunts sooner, and only while it is enraged — threshold 0.45 enraged, 0.60 calmed
- ok — the Goryo stays near the room it likes and rarely roams — shrine
- ok — the Banshee sings and the other ghosts do not — 1 songs
- ok — the Banshee sings more often than the other ghosts — 9.4s against 26.7s
- ok — the Banshee keeps its chosen investigator across hunts — first hunt a, second hunt a with b now lowest
- ok — the Banshee chooses again only when its investigator dies — hunt after a's death targets b
- ok — an ordinary ghost re-picks by sanity on the second hunt — first hunt a, second hunt b
- ok — the Moroi curses the investigator who asked it a question
- ok — the Myling makes its paranormal sound every 64 to 127 seconds — 64.0s against 80.0s
- ok — the Obake wipes the prints that are already there — 1 before, 0 after it touched something
- ok — the Deogen answers the spirit box with heavy breathing about a third of the time — 32 answers in 120 questions
- ok — the Deogen can barely be seen at close range — 0.31 close, 1.00 far
- ok — the Phantom is less visible while it hunts — resolved 0.55
- ok — the Phantom walks to a random investigator every now and then — 35.4m to begin with, 25.1m at its closest
- ok — looking at the Phantom while it manifests bleeds the sanity of the one who looks — 6.5 points in two seconds
- ok — the Shade will not work the world over while an investigator is in its room — 0 inside, 7 outside
- ok — the Thaye works the world over less and less as it ages — 17.2s young, 43.1s old
- ok — the Mimic copies the rules of another ghost
- ok — the Mimic always shows fake ghost orbs — 1
- ok — the Mimic copies Banshee, then Spirit, then Banshee again — banshee x2, spirit x1
- ok — the copied Banshee binds its first hunt target and keeps it — first hunt a, second hunt a with b lowest
- ok — the re-copied Banshee binds afresh, not to the stale investigator — hunt after re-copy targets b
- ok — a Yokai hunt begun beyond its sense range does not abort — still hunting after 2s with the victim fifteen metres away to begin with
- ok — the Yokai cannot kill beyond its 8 metre sense range — no death with the victim held 9 metres away
- ok — the Yokai kills inside its sense range — death inside 8 metres
- ok — the Jinn takes a quarter of a player nerve in one go — 25 points
- ok — the Jinn leaves an EMF 5 reading when it takes its bite — the signal reached 1.00 against a field of 0.77
- ok — the reading the Jinn leaves is the one the event announces
- ok — a ghost that cannot leave EMF 5 never leaves one — level 2 against a field of 2
- ok — a ghost with EMF 5 in its evidence leaves one when it touches somebody — level 2 against 5
- ok — a salt-evidence ghost leaves no salt signal with no pile poured — gallu calm, empty floor
- ok — the salt signal lives only while a pile is within range — pile at 2m against pile at 10m
- ok — the Wraith leaves no salt signal even standing in a pile — salt-immune, pile underfoot
- ok — tool readings are measured from the holder, not the nearest player — holder at 10m reads 0, neighbour at 1m reads 0.89
- ok — the holder reads the cold once they stand next to the ghost — holder adjacent reads 0.89
- ok — a lone investigator reads exactly what the shared map reads — per-player 0.67 against shared 0.67
- ok — the Wraith teleports to a random investigator and becomes active near them — 1 jumps, 3.0m at its closest
- ok — smudging the Yurei puts it down for a while — 21.2s against 42.5s
- ok — the body closes the gap instead of jumping — 0.100m in one frame against a gap of 1.5m
- ok — the body arrives where the room said the ghost was — 0.000m short of the mark
- ok — a position too far to be a correction is where the body is at once — 0.000m away after one frame
- ok — despawn hides the body at once — was visible, now hidden
- ok — after despawn the body is placed at once, not walked across — 0.000m away after one frame
- ok — the body never moves faster than the pace it is allowed — 0.090m at 15Hz against 0.023m at 60Hz
- ok — the picture is the same whether the room speaks at 15Hz or at the frame rate — 5.31m at 15Hz against 5.33m at 60Hz
- ok — the body holds the last place it was seen when the room goes quiet — 0.100m, and still there
- ok — the body never writes to the position it was given — the ghost is simulated on the host, not here
- ok — the body does not walk on its own — it stays where the room said
- ok — a ghost that can leave a ghost orb pushes the ball across the floor — ghostBall
- ok — the Onryo puts a candle out — ghostCandle
- ok — the Poltergeist manifests the voodoo doll — ghostDoll
- ok — the voodoo doll is left in the room the ghost was standing in — the doll is at 0.0,0.0
- ok — a ghost whose evidence does not name a ghost orb never pushes one — it performed no tell at all
- ok — a ghost whose evidence does not name a flame never puts one out — it performed no tell at all
- ok — a ghost whose evidence does not name the doll never manifests one — it performed no tell at all
- ok — a building says which seed named it — seed 20251215
- ok — a building says which map it was made from — tanglewood
- ok — the building a contract is played in is not the menu's building — the menu is seed 20251214, the night is seed 20251215
- ok — two contracts with different seeds do not produce the same building — seed 11 against seed 22
- ok — the contract is built from the seed it names — level seed 4242, contract seed 4242
- ok — the building the contract was proved against is the building that is played — the proved building and the played building are the same one
- ok — every room preference is keyed by a ghost the roster has — 30 ghosts
- ok — every ghost the roster has says which rooms it prefers — all 30
- ok — every rule is keyed by a ghost the roster has — 30 rules
- ok — every room a ghost prefers is a room the eight buildings build — all eight maps
- ok — every ghost has a room of its own in at least one of the eight buildings — all 30 ghosts
- ok — the Myling haunts the rooms written for it — hallway, attic, foyer
- ok — every map is found by its own id and by its building style — all eight maps
- ok — the building's own rooms win over the ghost's own — the Yokai prefers classroom, gym, principal_office instead of attic, utility_room, basement
- ok — the ghost falls back to its own rooms when the building says nothing — attic, utility_room, basement
- ok — every building says which rooms its ghost prefers, and every one of them is a room it has — all eight buildings
- ok — every room a map names is a room that map builds — all eight maps
- ok — every room a map names is a room the building that is built has — all eight buildings
- ok — a building that is not one of the eight has nothing to say — so the ghost uses its own rooms
- ok — the rule that picks the rooms a ghost prefers is written once — src/game/ghosts/behaviours.ts
- ok — the test for a room a ghost prefers is written once — src/game/ghosts/behaviours.ts
- ok — the ghost roster's own list of rooms is written once — src/game/ghosts/behaviours.ts
- ok — the ghost roster's table of rooms is not copied anywhere — src/game/ghosts/behaviours.ts
- ok — the contract's room is the room the building names — all eight buildings
- ok — a building that could be two of the eight says nothing — so the ghost uses its own rooms
- ok — the ghost walks to the room the building prefers — classroom
- ok — the ghost does not walk to a room the building does not prefer — the kitchen is the ghost's own room, and the building says otherwise
- ok — a reused ctx is re-read every frame (no stale salt piles or temperature) — 0.80 m/s warm+slowed / 1.40 hunt, then 1.87 / 2.70 cold+clear on the same ctx object
- ok — the beam holds a ghost that cannot move in light — mode frozen, held by light
- ok — a ghost held by the beam does not hunt — mode frozen, hunts: none
- ok — the ghost is let go when the beam moves — 0.43 s of game time, and it went to hunt
- ok — the hunt asked for while it was held is taken when it is let go — mode hunt
- ok — a hunting ghost is seen — visible: true
- ok — a ghost that is not held manifests on the frame it is told to hunt — mode hunt, visible: true
- ok — the ghost comes on its own: the night is playable — it came after 84.0 s of game time
- ok — the capture waits longer, in game time, than the ghost takes to be let go — 6 s of game time against 0.43 s to be let go
- ok — the capture's wall-clock backstop covers the wait at one frame a second — 120 s of wall clock for 6 s of game time at 20 frames a game second (the frame loop clamps the step to 0.05 s)

**What this inspector proves:** 259 assertions about its subsystem in a node environment. **What it cannot prove:** anything a player sees, hears or touches. This is the proof machine at full strength — and it is the reason the team can be genuinely surprised by a screenshot.

### inspect-governor.ts — 12 ok, 0 FAIL, exit 0

Log lines: 21. Assertions in this inspector: 12.

- ok — a frame over the budget gives the resolution up first (scale 1.00 -> 0.85, quality high)
- ok — the resolution goes down to the floor before the quality level does (scale 0.40 (floor 0.4), quality low, 3 scale steps and 2 quality steps)
- ok — a frame under the budget gives the quality level back (quality high, 2 restores)
- ok — a frame under the budget gives the resolution back (scale 1.00 of 1.00)
- ok — a frame inside the dead band changes nothing (19 ms is between 17.5 ms and 20.8 ms)
- ok — the governor waits out its cooldown before it changes anything again (1500 ms of cooldown, the next frame changed nothing)
- ok — a dead-band frame over the JavaScript budget gives the resolution up (12 ms of js is 1.50x the 8 ms budget, down at 1.25x, frame at 19 ms)
- ok — the governor waits out its cooldown under JavaScript pressure (1500 ms of cooldown, the next 12 ms js frame changed nothing)
- ok — a JavaScript figure of zero or not a number is not a measurement (jsMs 0 and NaN on a 19 ms frame, scale 0.85)
- ok — a frame inside the dead band with no JavaScript figure changes nothing (a 19 ms frame, scale 0.85)
- ok — the renderer never goes above the quality the player asked for (quality medium, scale 0.80 of 0.80)
- ok — the step the governor takes is the step in the budget (step 0.15, floor 0.4)

**What this inspector proves:** 12 assertions about its subsystem in a node environment. **What it cannot prove:** anything a player sees, hears or touches. This is the proof machine at full strength — and it is the reason the team can be genuinely surprised by a screenshot.

### inspect-hunt.ts — 6 ok, 0 FAIL, exit 0

Log lines: 17. Assertions in this inspector: 6.

- ok — the ghost comes even when the team is holding on — 7 hunts in ten minutes
- ok — the ghost does not come in the first minute — 90s
- ok — a broken team brings it sooner — 45s against 90s
- ok — there is a breather between two hunts — the shortest gap is 82s
- ok — an easy contract is more patient than an insane one — 103s against 78s
- ok — the ghost is not in the building all night — 7 hunts in ten minutes

**What this inspector proves:** 6 assertions about its subsystem in a node environment. **What it cannot prove:** anything a player sees, hears or touches. This is the proof machine at full strength — and it is the reason the team can be genuinely surprised by a screenshot.

### inspect-identify.ts — 0 ok, 0 FAIL, exit 0

Log lines: 20. Assertions in this inspector: 0.

**What this inspector proves:** 0 assertions about its subsystem in a node environment. **What it cannot prove:** anything a player sees, hears or touches. This is the proof machine at full strength — and it is the reason the team can be genuinely surprised by a screenshot.

### inspect-level.ts — 0 ok, 0 FAIL, exit 0

Log lines: 77. Assertions in this inspector: 0.

**What this inspector proves:** 0 assertions about its subsystem in a node environment. **What it cannot prove:** anything a player sees, hears or touches. This is the proof machine at full strength — and it is the reason the team can be genuinely surprised by a screenshot.

### inspect-levels.ts — 0 ok, 0 FAIL, exit 0

Log lines: 45. Assertions in this inspector: 0.

**What this inspector proves:** 0 assertions about its subsystem in a node environment. **What it cannot prove:** anything a player sees, hears or touches. This is the proof machine at full strength — and it is the reason the team can be genuinely surprised by a screenshot.

### inspect-lights.ts — 0 ok, 0 FAIL, exit 0

Log lines: 35. Assertions in this inspector: 0.

**What this inspector proves:** 0 assertions about its subsystem in a node environment. **What it cannot prove:** anything a player sees, hears or touches. This is the proof machine at full strength — and it is the reason the team can be genuinely surprised by a screenshot.

### inspect-lore.ts — 230 ok, 0 FAIL, exit 0

Log lines: 246. Assertions in this inspector: 230.

- ok — every ghost in the roster has a description
- ok — every ghost in the roster has a line of lore
- ok — the lore and the roster are the same set of ghosts - 30 lines for 30 ghosts
- ok — no description and no line of lore is a placeholder
- ok — Aswang names only the readings it leaves - no readings named
- ok — Banshee names only the readings it leaves - no readings named
- ok — Dayan names only the readings it leaves - no readings named
- ok — Deildegast names only the readings it leaves - no readings named
- ok — Demon names only the readings it leaves - no readings named
- ok — Deogen names only the readings it leaves - spiritbox
- ok — Gallu names only the readings it leaves - salt
- ok — Goryo names only the readings it leaves - dots
- ok — Hantu names only the readings it leaves - salt
- ok — Jinn names only the readings it leaves - no readings named
- ok — Kormos names only the readings it leaves - no readings named
- ok — Mare names only the readings it leaves - no readings named
- ok — Moroi names only the readings it leaves - no readings named
- ok — Myling names only the readings it leaves - no readings named
- ok — Obake names only the readings it leaves - fingerprints
- ok — Obambo names only the readings it leaves - no readings named
- ok — Oni names only the readings it leaves - no readings named
- ok — Onryo names only the readings it leaves - no readings named
- ok — Phantom names only the readings it leaves - no readings named
- ok — Poltergeist names only the readings it leaves - no readings named
- ok — Raiju names only the readings it leaves - no readings named
- ok — Revenant names only the readings it leaves - no readings named
- ok — Shade names only the readings it leaves - no readings named
- ok — Spirit names only the readings it leaves - no readings named
- ok — Thaye names only the readings it leaves - no readings named
- ok — The Mimic names only the readings it leaves - ball
- ok — The Twins names only the readings it leaves - no readings named
- ok — Wraith names only the readings it leaves - no readings named
- ok — Yokai names only the readings it leaves - no readings named
- ok — Yurei names only the readings it leaves - no readings named
- ok — Aswang names only the readings it leaves, in its lore - no readings named
- ok — Banshee names only the readings it leaves, in its lore - no readings named
- ok — Dayan names only the readings it leaves, in its lore - no readings named
- ok — Deildegast names only the readings it leaves, in its lore - no readings named
- ok — Demon names only the readings it leaves, in its lore - no readings named
- ok — Deogen names only the readings it leaves, in its lore - no readings named
- ok — Gallu names only the readings it leaves, in its lore - salt
- ok — Goryo names only the readings it leaves, in its lore - no readings named
- ok — Hantu names only the readings it leaves, in its lore - freezing, salt
- ok — Jinn names only the readings it leaves, in its lore - no readings named
- ok — Kormos names only the readings it leaves, in its lore - no readings named
- ok — Mare names only the readings it leaves, in its lore - no readings named
- ok — Moroi names only the readings it leaves, in its lore - no readings named
- ok — Myling names only the readings it leaves, in its lore - no readings named
- ok — Obake names only the readings it leaves, in its lore - fingerprints
- ok — Obambo names only the readings it leaves, in its lore - no readings named
- ok — Oni names only the readings it leaves, in its lore - no readings named
- ok — Onryo names only the readings it leaves, in its lore - candle
- ok — Phantom names only the readings it leaves, in its lore - no readings named
- ok — Poltergeist names only the readings it leaves, in its lore - no readings named
- ok — Raiju names only the readings it leaves, in its lore - no readings named
- ok — Revenant names only the readings it leaves, in its lore - no readings named
- ok — Shade names only the readings it leaves, in its lore - no readings named
- ok — Spirit names only the readings it leaves, in its lore - no readings named
- ok — Thaye names only the readings it leaves, in its lore - no readings named
- ok — The Mimic names only the readings it leaves, in its lore - ball
- ok — The Twins names only the readings it leaves, in its lore - no readings named
- ok — Wraith names only the readings it leaves, in its lore - no readings named
- ok — Yokai names only the readings it leaves, in its lore - no readings named
- ok — Yurei names only the readings it leaves, in its lore - no readings named
- ok — the code still holds the number the words quote: 0.4 - src/game/ghosts/controller.ts
- ok — the code still holds the number the words quote: 3 - src/game/ghosts/controller.ts
- ok — the code still holds the number the words quote: 20 - src/audio/spatial.ts
- ok — the code still holds the number the words quote: 80 - src/game/ghosts/controller.ts
- ok — the code still holds the number the words quote: 6 - src/game/ghosts/controller.ts
- ok — Aswang quotes only numbers its own code has, in its description - 2.53 m/s, 8.7 seconds
- ok — Aswang quotes only numbers its own code has, in its lore - 2.53 metres, 8.7 seconds
- ok — Banshee quotes only numbers its own code has, in its description - no numbers
- ok — Banshee quotes only numbers its own code has, in its lore - 2 number
- ok — Dayan quotes only numbers its own code has, in its description - 2.25 m/s, 10 metres, 1.2 m/s
- ok — Dayan quotes only numbers its own code has, in its lore - 2.25 metres, 1.2 metre, 10 metres
- ok — Deildegast quotes only numbers its own code has, in its description - 0.4 m/s, 3 m/s, 0.1 m/s
- ok — Deildegast quotes only numbers its own code has, in its lore - 3 metres, 10 percent
- ok — Demon quotes only numbers its own code has, in its description - 70 percent, 50 percent
- ok — Demon quotes only numbers its own code has, in its lore - 70 percent, 55 percent, 50 percent
- ok — Deogen quotes only numbers its own code has, in its description - 3 m/s, 2.42 m, 0.4 m/s, 33 percent, 1 metre
- ok — Deogen quotes only numbers its own code has, in its lore - 3 metres, 40 percent, 33 percent
- ok — Gallu quotes only numbers its own code has, in its description - no numbers
- ok — Gallu quotes only numbers its own code has, in its lore - no numbers
- ok — Goryo quotes only numbers its own code has, in its description - no numbers
- ok — Goryo quotes only numbers its own code has, in its lore - no numbers
- ok — Hantu quotes only numbers its own code has, in its description - no numbers
- ok — Hantu quotes only numbers its own code has, in its lore - no numbers
- ok — Jinn quotes only numbers its own code has, in its description - 2.5 m/s, 3 metres, 25 percent, 3 metres
- ok — Jinn quotes only numbers its own code has, in its lore - 2.5 number, 3 metres, 25 percent
- ok — Kormos quotes only numbers its own code has, in its description - 30 m, 15 m, 10 m, 70 percent
- ok — Kormos quotes only numbers its own code has, in its lore - 30 metres, 15 metres, 10 metres, 70 percent
- ok — Mare quotes only numbers its own code has, in its description - 60 percent, 40 percent
- ok — Mare quotes only numbers its own code has, in its lore - 60 percent, 40 percent
- ok — Moroi quotes only numbers its own code has, in its description - 50 percent
- ok — Moroi quotes only numbers its own code has, in its lore - 2 number, 20 seconds, 50 percent
- ok — Myling quotes only numbers its own code has, in its description - 12 m, 20 m, 64 seconds, 127 seconds, 80 seconds, 127 seconds
- ok — Myling quotes only numbers its own code has, in its lore - 12 metres, 20 metres
- ok — Obake quotes only numbers its own code has, in its description - no numbers
- ok — Obake quotes only numbers its own code has, in its lore - no numbers
- ok — Obambo quotes only numbers its own code has, in its description - 1.445 m/s, 10 percent, 1.955 m/s, 65 percent
- ok — Obambo quotes only numbers its own code has, in its lore - 1.45 metre, 1.95 metre, 65 percent
- ok — Oni quotes only numbers its own code has, in its description - no numbers
- ok — Oni quotes only numbers its own code has, in its lore - 2 number
- ok — Onryo quotes only numbers its own code has, in its description - 60 percent
- ok — Onryo quotes only numbers its own code has, in its lore - 4 metres
- ok — Phantom quotes only numbers its own code has, in its description - no numbers
- ok — Phantom quotes only numbers its own code has, in its lore - 2.5 number, 5 seconds
- ok — Poltergeist quotes only numbers its own code has, in its description - no numbers
- ok — Poltergeist quotes only numbers its own code has, in its lore - no numbers
- ok — Raiju quotes only numbers its own code has, in its description - 2.5 m/s, 10 metres, 65 percent
- ok — Raiju quotes only numbers its own code has, in its lore - 2.5 number, 10 metres, 65 percent
- ok — Revenant quotes only numbers its own code has, in its description - 1 m/s, 3 m/s
- ok — Revenant quotes only numbers its own code has, in its lore - 1 metre, 3 metres
- ok — Shade quotes only numbers its own code has, in its description - 35 percent
- ok — Shade quotes only numbers its own code has, in its lore - 35 percent
- ok — Spirit quotes only numbers its own code has, in its description - 180 seconds
- ok — Spirit quotes only numbers its own code has, in its lore - 180 seconds
- ok — Thaye quotes only numbers its own code has, in its description - 2.75 m/s, 0.175 m/s, 1 m/s, 75 percent, 15 percent
- ok — Thaye quotes only numbers its own code has, in its lore - 2.75 metres, 1 metre, 75 percent, 15 percent
- ok — The Mimic quotes only numbers its own code has, in its description - 30 seconds, 120 seconds
- ok — The Mimic quotes only numbers its own code has, in its lore - 30 seconds, 120 seconds
- ok — The Twins quotes only numbers its own code has, in its description - no numbers
- ok — The Twins quotes only numbers its own code has, in its lore - 1.7 metre, 3.15 metres
- ok — Wraith quotes only numbers its own code has, in its description - no numbers
- ok — Wraith quotes only numbers its own code has, in its lore - no numbers
- ok — Yokai quotes only numbers its own code has, in its description - 80 percent, 8 metres
- ok — Yokai quotes only numbers its own code has, in its lore - 80 percent, 8 metres
- ok — Yurei quotes only numbers its own code has, in its description - no numbers
- ok — Yurei quotes only numbers its own code has, in its lore - no numbers
- ok — no description gives its ghost away
- ok — Aswang prefers rooms the buildings have - infirmary, attic, hallway
- ok — Banshee prefers rooms the buildings have - hallway, attic, foyer
- ok — Dayan prefers rooms the buildings have - kitchen, foyer, hallway
- ok — Deildegast prefers rooms the buildings have - basement, utility_room, attic
- ok — Demon prefers rooms the buildings have - kitchen, hallway, foyer
- ok — Deogen prefers rooms the buildings have - hallway, attic, foyer
- ok — Gallu prefers rooms the buildings have - living_room, bedroom, kitchen
- ok — Goryo prefers rooms the buildings have - infirmary, bedroom, attic
- ok — Hantu prefers rooms the buildings have - basement, utility_room, kitchen
- ok — Jinn prefers rooms the buildings have - attic, utility_room, basement
- ok — Kormos prefers rooms the buildings have - hallway, attic, basement
- ok — Mare prefers rooms the buildings have - bedroom, day_room, hallway
- ok — Moroi prefers rooms the buildings have - attic, infirmary, utility_room
- ok — Myling prefers rooms the buildings have - hallway, attic, foyer
- ok — Obake prefers rooms the buildings have - infirmary, foyer, bedroom
- ok — Obambo prefers rooms the buildings have - living_room, bedroom, hallway
- ok — Oni prefers rooms the buildings have - hallway, greenhouse, foyer
- ok — Onryo prefers rooms the buildings have - bedroom, foyer, hallway
- ok — Phantom prefers rooms the buildings have - hallway, study, foyer
- ok — Poltergeist prefers rooms the buildings have - kitchen, living_room, bedroom
- ok — Raiju prefers rooms the buildings have - study, living_room, hallway
- ok — Revenant prefers rooms the buildings have - hallway, study, foyer
- ok — Shade prefers rooms the buildings have - bedroom, day_room, living_room
- ok — Spirit prefers rooms the buildings have - hallway, foyer, bedroom
- ok — Thaye prefers rooms the buildings have - living_room, bedroom, hallway
- ok — The Mimic prefers rooms the buildings have - foyer, hallway, kitchen
- ok — The Twins prefers rooms the buildings have - bedroom, day_room, hallway
- ok — Wraith prefers rooms the buildings have - hallway, attic, basement
- ok — Yokai prefers rooms the buildings have - attic, utility_room, basement
- ok — Yurei prefers rooms the buildings have - hallway, foyer, bedroom
- ok — tanglewood names rooms it builds - bedroom, hobby_room, foyer
- ok — grafton names rooms it builds - work_room, library, attic
- ok — brownstone names rooms it builds - classroom, gym, principal_office
- ok — prison names rooms it builds - cell_block, cell, yard
- ok — bleasdale names rooms it builds - barn, attic, bedroom
- ok — maple_lodge names rooms it builds - campsite, campfire, cabin
- ok — sunny_meadows names rooms it builds - ward, cell_block, courtyard
- ok — point_hope names rooms it builds - attic, master_bedroom, study
- ok — Aswang names only rooms the buildings have, in its description - no rooms named
- ok — Aswang names only rooms the buildings have, in its lore - no rooms named
- ok — Banshee names only rooms the buildings have, in its description - no rooms named
- ok — Banshee names only rooms the buildings have, in its lore - no rooms named
- ok — Dayan names only rooms the buildings have, in its description - no rooms named
- ok — Dayan names only rooms the buildings have, in its lore - no rooms named
- ok — Deildegast names only rooms the buildings have, in its description - no rooms named
- ok — Deildegast names only rooms the buildings have, in its lore - no rooms named
- ok — Demon names only rooms the buildings have, in its description - no rooms named
- ok — Demon names only rooms the buildings have, in its lore - no rooms named
- ok — Deogen names only rooms the buildings have, in its description - no rooms named
- ok — Deogen names only rooms the buildings have, in its lore - no rooms named
- ok — Gallu names only rooms the buildings have, in its description - no rooms named
- ok — Gallu names only rooms the buildings have, in its lore - no rooms named
- ok — Goryo names only rooms the buildings have, in its description - no rooms named
- ok — Goryo names only rooms the buildings have, in its lore - no rooms named
- ok — Hantu names only rooms the buildings have, in its description - no rooms named
- ok — Hantu names only rooms the buildings have, in its lore - no rooms named
- ok — Jinn names only rooms the buildings have, in its description - no rooms named
- ok — Jinn names only rooms the buildings have, in its lore - no rooms named
- ok — Kormos names only rooms the buildings have, in its description - no rooms named
- ok — Kormos names only rooms the buildings have, in its lore - no rooms named
- ok — Mare names only rooms the buildings have, in its description - no rooms named
- ok — Mare names only rooms the buildings have, in its lore - no rooms named
- ok — Moroi names only rooms the buildings have, in its description - no rooms named
- ok — Moroi names only rooms the buildings have, in its lore - no rooms named
- ok — Myling names only rooms the buildings have, in its description - no rooms named
- ok — Myling names only rooms the buildings have, in its lore - no rooms named
- ok — Obake names only rooms the buildings have, in its description - no rooms named
- ok — Obake names only rooms the buildings have, in its lore - no rooms named
- ok — Obambo names only rooms the buildings have, in its description - no rooms named
- ok — Obambo names only rooms the buildings have, in its lore - no rooms named
- ok — Oni names only rooms the buildings have, in its description - no rooms named
- ok — Oni names only rooms the buildings have, in its lore - no rooms named
- ok — Onryo names only rooms the buildings have, in its description - no rooms named
- ok — Onryo names only rooms the buildings have, in its lore - no rooms named
- ok — Phantom names only rooms the buildings have, in its description - no rooms named
- ok — Phantom names only rooms the buildings have, in its lore - no rooms named
- ok — Poltergeist names only rooms the buildings have, in its description - no rooms named
- ok — Poltergeist names only rooms the buildings have, in its lore - no rooms named
- ok — Raiju names only rooms the buildings have, in its description - no rooms named
- ok — Raiju names only rooms the buildings have, in its lore - no rooms named
- ok — Revenant names only rooms the buildings have, in its description - no rooms named
- ok — Revenant names only rooms the buildings have, in its lore - no rooms named
- ok — Shade names only rooms the buildings have, in its description - no rooms named
- ok — Shade names only rooms the buildings have, in its lore - no rooms named
- ok — Spirit names only rooms the buildings have, in its description - no rooms named
- ok — Spirit names only rooms the buildings have, in its lore - no rooms named
- ok — Thaye names only rooms the buildings have, in its description - no rooms named
- ok — Thaye names only rooms the buildings have, in its lore - no rooms named
- ok — The Mimic names only rooms the buildings have, in its description - no rooms named
- ok — The Mimic names only rooms the buildings have, in its lore - no rooms named
- ok — The Twins names only rooms the buildings have, in its description - no rooms named
- ok — The Twins names only rooms the buildings have, in its lore - no rooms named
- ok — Wraith names only rooms the buildings have, in its description - no rooms named
- ok — Wraith names only rooms the buildings have, in its lore - no rooms named
- ok — Yokai names only rooms the buildings have, in its description - no rooms named
- ok — Yokai names only rooms the buildings have, in its lore - no rooms named
- ok — Yurei names only rooms the buildings have, in its description - no rooms named
- ok — Yurei names only rooms the buildings have, in its lore - no rooms named
- ok — every key the text layer has is asked for by the game - 468 keys
- ok — every string the text layer writes says something

**What this inspector proves:** 230 assertions about its subsystem in a node environment. **What it cannot prove:** anything a player sees, hears or touches. This is the proof machine at full strength — and it is the reason the team can be genuinely surprised by a screenshot.

### inspect-net.ts — 160 ok, 0 FAIL, exit 0

Log lines: 2857. Assertions in this inspector: 160.

- ok — the room has exactly one owner — 1 owners
- ok — every machine names the same owner — r1
- ok — the owner is the peer that opened the room — the owner is r1
- ok — the election survives a departure — the new owner is r2
- ok — the peer that left does not own the room any more — null
- ok — a late joiner is told the players — 2 in the room
- ok — a late joiner is told the objective — Bring the bone out of the building
- ok — a late joiner is not told the ghost until post_game — null
- ok — a late joiner is told the journal — 1 readings
- ok — a late joiner is told the phase of the night — in_game
- ok — a late joiner is told the seed and the map — the same contract
- ok — the same night is paid once — 1 payouts
- ok — the contract and the message do not pay the night twice — 1 payouts
- ok — a reading that arrives twice is recorded once — 1 readings from the guest
- ok — a reading with an unknown evidence id is dropped — 2 readings at the owner
- ok — a reading with an unknown tool, a non-finite value or an overlong value is dropped — 2 readings at the owner
- ok — an honest reading still reaches the journal past the gate — 1 writing readings
- ok — a reading whose tool does not match its evidence is dropped — 3 readings at the owner
- ok — honest equipment, tell and uv-family pairs still reach the journal — emf5,emf5,writing,dots,ball,fingerprints
- ok — a chat flood is rate-limited at the session bound (4 of 10 accepted) — 4 of 10 chats accepted
- ok — an evidence flood is rate-limited at the session bound (8 of 12 recorded) — 8 of 12 flooded readings recorded
- ok — duplicate acts do not spend burst tokens (dedupe first) — 6 of 6 fresh acts accepted after 5 dupes
- ok — an act flood is rate-limited at dispatch (8 of 16 fresh accepted) — 8 of 16 fresh acts accepted
- ok — a paced act after refill is accepted again — 9 acts accepted in total
- ok — a rate-dropped act is found by draining the bucket (probe act dropped) — 1 drained accepts before the drop
- ok — the same act id retried after refill is applied exactly once — 1 applied after retry
- ok — the retried act then dedupes normally — 1 applied after duplicate
- ok — a claimed sanity of 9999 is clamped to the real maximum — 100
- ok — a claimed stamina of -50 is clamped to zero — 0
- ok — a pose far outside the building is dropped (last good kept) — {"x":1,"y":1,"z":1,"yaw":0,"pitch":0,"crouch":false,"sprint":false,"flashlightOn":false,"sanity":100,"stamina":0,"dead":false,"carryingItem":null,"age":179.95029999999952}
- ok — an in-bounds pose is recorded — {"x":40,"y":1,"z":40,"yaw":0,"pitch":0,"crouch":false,"sprint":false,"flashlightOn":false,"sanity":50,"stamina":50,"dead":false,"carryingItem":null,"age":14.84310000000005}
- ok — a pose exactly at the bound is recorded — {"x":88,"y":32,"z":72,"yaw":0,"pitch":0,"crouch":false,"sprint":false,"flashlightOn":false,"sanity":50,"stamina":50,"dead":false,"carryingItem":null,"age":18.215400000000045}
- ok — a van-zone pose (z=-6, truck area) is recorded — {"x":40,"y":1,"z":-6,"yaw":0,"pitch":0,"crouch":false,"sprint":false,"flashlightOn":false,"sanity":50,"stamina":50,"dead":false,"carryingItem":null,"age":15.069800000000214}
- ok — a pose exactly at the y floor bound (-3) is recorded — {"x":40,"y":-3,"z":-6,"yaw":0,"pitch":0,"crouch":false,"sprint":false,"flashlightOn":false,"sanity":50,"stamina":50,"dead":false,"carryingItem":null,"age":15.402000000000044}
- ok — a pose below the y floor bound (-3.1) is dropped (last good kept) — {"x":40,"y":-3,"z":-6,"yaw":0,"pitch":0,"crouch":false,"sprint":false,"flashlightOn":false,"sanity":50,"stamina":50,"dead":false,"carryingItem":null,"age":175.26379999999972}
- ok — a pose exactly at the min bounds (-8,-8) is recorded — {"x":-8,"y":1,"z":-8,"yaw":0,"pitch":0,"crouch":false,"sprint":false,"flashlightOn":false,"sanity":50,"stamina":50,"dead":false,"carryingItem":null,"age":18.193699999999808}
- ok — a pose carrier claim is stored per player — {"x":40,"y":1,"z":40,"yaw":0,"pitch":0,"crouch":false,"sprint":false,"flashlightOn":false,"sanity":50,"stamina":50,"dead":false,"carryingItem":"bone","age":15.384800000000723}
- ok — an oversized carrier claim is stored as null — {"x":40,"y":1,"z":40,"yaw":0,"pitch":0,"crouch":false,"sprint":false,"flashlightOn":false,"sanity":50,"stamina":50,"dead":false,"carryingItem":null,"age":164.3751000000002}
- ok — takeover adoption falls back to fresh pose carrier claims (source pin) — function takeOverContract(whoLeft: string): void { | const session = G.session; | if (!session) return; | const me = session.match.players[G.selfId]; | if (me) me.isHost = true; | delete session.match.players[whoLeft]; | // The tier goes with the room: the new owner plays the tier the night was | // started on, whatever its own lobby said. The tier is in the state the | // room published, so the new owner reads it off there. | const tier = session.match.difficulty;
- ok — flashlightOn:true stores true and pitch 99 clamps to 1.45 — {"x":41,"y":1,"z":40,"yaw":0,"pitch":1.45,"crouch":false,"sprint":false,"flashlightOn":true,"sanity":50,"stamina":50,"dead":false,"carryingItem":null,"age":14.434799999999996}
- ok — pitch -99 clamps to -1.45 — {"x":42,"y":1,"z":40,"yaw":0,"pitch":-1.45,"crouch":false,"sprint":false,"flashlightOn":false,"sanity":50,"stamina":50,"dead":false,"carryingItem":null,"age":15.23449999999957}
- ok — a string flashlightOn claim stores false (strict-true only) — {"x":42,"y":1,"z":40,"yaw":0,"pitch":-1.45,"crouch":false,"sprint":false,"flashlightOn":false,"sanity":50,"stamina":50,"dead":false,"carryingItem":null,"age":15.38299999999981}
- ok — a numeric flashlightOn claim stores false — {"x":43,"y":1,"z":40,"yaw":0,"pitch":0,"crouch":false,"sprint":false,"flashlightOn":false,"sanity":50,"stamina":50,"dead":false,"carryingItem":null,"age":18.952800000000025}
- ok — an absent flashlightOn claim stores false — {"x":44,"y":1,"z":40,"yaw":0,"pitch":0,"crouch":false,"sprint":false,"flashlightOn":false,"sanity":50,"stamina":50,"dead":false,"carryingItem":null,"age":15.619700000000194}
- ok — pose bound literals match the level planner sources (drift guard) — if (x < -8 || x > 88 || z < -8 || z > 72 || y < -3 || y > 32) vs derived x[-8,88] z[-8,72] y[-3,32] (cell 2, grid 40x32, floors 10 x 3m)
- ok — the y headroom covers the jump apex — apex 0.90 m at jumpSpeed 4.2
- ok — pose publish is gated by CONFIG.net.inputHz with remainder carry — Publish our own pose so other peers can render this avatar, at the
- ok — a dead claim from a sender still moving is not believed — false
- ok — a stationary dead claim is believed after 500 ms — true
- ok — a confirmed dead claim is revoked when the sender moves again — false
- ok — input messages are ignored (dead channel deleted, no storage) — remoteInputs in ownerSession: false
- ok — the same act is applied once — 1 acts applied
- ok — an act echoed back to its sender is applied once — 1 acts applied
- ok — a guest with the granted truck kit raises the crucifix — 0 crucifix uses left
- ok — the raised crucifix event carries the raise position — {"x":5,"y":1,"z":5}
- ok — a second raise with no uses left is refused without a new event — true
- ok — the crucifix act reaches the host session from the guest — r2
- ok — the act sender id is the id the host knows the guest pose by — r2
- ok — the host session dispatches the crucifix act to its handler seam — crucifix,crucifix,crucifix,crucifix,crucifix,crucifix,crucifix,crucifix,crucifix,crucifix,crucifix,identify,identify,crucifix
- ok — the trystero room config uses ephemeral per-tab identity (none) — identity: none
- ok — a voice signal reaches the registered callback — voice-guest:state
- ok — after reconnect the same callback fires exactly once more (no double-subscribe) — voice-guest:state,voice-guest:state
- ok — after unsubscribe a voice signal does not fire — voice-guest:state,voice-guest:state
- ok — reconnect restores the user-state subscription (pose flows again) — [{"x":7,"y":1,"z":7}]
- ok — reconnect restores the value channel (authoritative write flows again) — [{"phase":"lobby","marker":"after-reconnect"}]
- ok — a targeted send reaches the named peer before it leaves — before-leave
- ok — after leave the departed peer is gone from the public peers maps — host peers churn-guest / guest peers churn-host
- ok — a targeted send to a departed peer reaches nobody (no stale route) — heard by the new peer; host peers churn-guest,churn-new
- ok — reconnect cycles keep peer map sizes stable — host 2 / guest 2
- ok — targeted routing still reaches the guest after reconnect cycles — after-cycles
- ok — transport self id updated on reconnect — self-b
- ok — own past journal readings are rekeyed to the new id — emf5:self-b
- ok — an already-synced payout share is rekeyed to the new id — {"self-b":500}
- ok — roster has exactly one self entry, under the new id — self-b
- ok — a late payout keyed by the old id credits the new id — [{"self-b":500},{"self-b":777}]
- ok — wire: relay holds the guest connection to drop — r1
- ok — relay re-mint emits self-change exactly once with the new id — r2 self=r2
- ok — session migrates journal and payout share on relay self-change — r2 {"r2":400}
- ok — pre-join flush keeps every offer (ICE shed first) — offers=10 ice=22 total=32
- ok — survivors flush in original order minus the shed ICE — offer:offer-0 offer:offer-1 offer:offer-2 ice:ice-11 offer:offer-3 ice:ice-13 ice:ice-14 ice:ice-15 offer:offer-4 ice:ice-17 ice:ice-18 ice:ice-19 offer:offer-5 ice:ice-21 ice:ice-22 ice:ice-23 offer:offer-6 ice:ice-25 ice:ice-26 ice:ice-27 offer:offer-7 ice:ice-29 ice:ice-30 ice:ice-31 offer:offer-8 ice:ice-33 ice:ice-34 ice:ice-35 offer:offer-9 ice:ice-37 ice:ice-38 ice:ice-39 ||| offer:offer-0 offer:offer-1 offer:offer-2 ice:ice-11 offer:offer-3 ice:ice-13 ice:ice-14 ice:ice-15 offer:offer-4 ice:ice-17 ice:ice-18 ice:ice-19 offer:offer-5 ice:ice-21 ice:ice-22 ice:ice-23 offer:offer-6 ice:ice-25 ice:ice-26 ice:ice-27 offer:offer-7 ice:ice-29 ice:ice-30 ice:ice-31 offer:offer-8 ice:ice-33 ice:ice-34 ice:ice-35 offer:offer-9 ice:ice-37 ice:ice-38 ice:ice-39
- ok — an all-non-ICE queue grows to the 256 hard ceiling, oldest shed — count=256 first=offer:big-44
- ok — props and flights land on the guest session from published state — {"ball":{"pos":{"x":1,"y":2,"z":3},"rot":{"x":0,"y":0,"z":0}}} [{"id":"ball","from":{"x":0,"y":0,"z":0},"to":{"x":9,"y":0,"z":0},"t":0.5,"duration":1,"arc":1}]
- ok — guest prop/flight copies are deep (host objects unaffected) — {"ball":{"pos":{"x":1,"y":2,"z":3},"rot":{"x":0,"y":0,"z":0}}} [{"id":"ball","from":{"x":0,"y":0,"z":0},"to":{"x":9,"y":0,"z":0},"t":0.5,"duration":1,"arc":1}]
- ok — oversized flights/props lists are capped at the session bound — flights 64 props 256
- ok — door states land on the guest session from published state — [{"id":"door-a","open":true},{"id":"door-b","open":false}]
- ok — guest door copies are deep (host objects unaffected) — [{"id":"door-a","open":true},{"id":"door-b","open":false}]
- ok — an oversized door list is capped at the session bound (<=256) — doors 256
- ok — snapshot handler applies avatar identity and dead state (source pin) — onSnapshot: (players, ghost, events) => {
- ok — updateRemoteAvatars applies crouch/dead/pitch/flashlight (source pin) — function updateRemoteAvatars(dt: number): void {
- ok — the owner owns the room — r1
- ok — a write from anybody but the owner is refused — the contract still names revenant
- ok — the owner still owns the room after the forged write — r1
- ok — a peer cannot write the contract at all — the contract still names revenant
- ok — a payout forged by a peer is refused — 0 forged payouts paid
- ok — a chat line is attributed to the machine that sent it — the receiver says r1
- ok — the guest is in the room before it drops — r2
- ok — a machine that lost the connection does not own the room — null
- ok — the machine that came back is the same player — r2
- ok — the machine that came back is told the contract again — no ghost id, the objective and 6 readings
- ok — the room still has one owner after the rejoin — r1
- ok — the owner still holds the contract after the rejoin — revenant
- ok — the pipe counts as backed up — 524288 bytes waiting
- ok — a chat line is not stuck behind the backlog — is anybody there
- ok — the world frame is dropped instead of queued — 0 frames reached the room
- ok — both rooms open with one owner — the relay says r1, the peer room says user-1
- ok — a peer-to-peer peer cannot write the contract — null
- ok — both rooms hand the contract to the next peer in the order — the relay says r2, the peer room says user-2
- ok — the two transports agree about who owns the room — the relay says r2, the peer room says user-2
- ok — the owner the room elected may write the contract — poltergeist
- ok — a late joiner is told the whole contract in a peer room — no ghost id, the objective, 1 reading and the phase in_game
- ok — the world frames carry on after the handover — 3 before, 4 after
- ok — the peer room has exactly one owner after the handover — the owner is hand-2
- ok — the room does not consider the machine that left its owner — the room says hand-2
- ok — the contract carries on with the new owner — no ghost id, the objective, 1 reading and the phase in_game
- ok — the room keeps the contract after the handover — no ghost id, the objective, 1 reading and the phase in_game
- ok — the new owner can write the contract — urn
- ok — the machine that left cannot write the contract — the contract still holds the urn and names no ghost to the room
- ok — a peer that does not own the room cannot write the contract — the contract still holds the urn and names no ghost to the room
- ok — a write forged on the wire is refused — the contract still holds the urn and names no ghost to the room
- ok — the relay room hands the contract to the next peer in the order — no ghost id, the objective, 1 reading and the phase in_game
- ok — the relay new owner can write the contract — urn
- ok — the machine that came back is the same player — hand-3
- ok — the machine that came back is told the contract again — no ghost id, the objective, 1 reading and the phase in_game
- ok — the room still has exactly one owner after the rejoin — hand-2
- ok — a machine that comes back keeps its id — r2
- ok — the room still has one owner while it is away — r1
- ok — a machine the room has counted as gone takes a new id — r3
- ok — the room still has one owner after the machine comes back — r1
- ok — the machine that came back is in the room again — r3
- ok — a relay that is unreachable says so — failed: the relay is unreachable | closed:
- ok — a relay that answers too late says so — failed: the relay did not answer in time
- ok — a room that is full says so — failed: the room is full (2 investigators)
- ok — a relay that refuses the place says why, in its own words — failed: the room is full
- ok — a refusal is not also reported as a dropped connection — failed
- ok — the machine that was refused never took a place in the room — 1 places held
- ok — a machine that was refused is not put back on the wire — this transport has been closed, 2 sockets opened
- ok — a chat line reaches every other peer in a peer room — 1 and 1 lines
- ok — the sender of a chat line is named by its user id — chat-2
- ok — a chat line is not handed back to the machine that sent it — 0 lines came back
- ok — a chat line that names one peer reaches only that peer — 1 lines reached the peer it named
- ok — the sender of a chat line that names one peer is named by its user id — chat-3
- ok — a peer that only listened sent nothing — nothing
- ok — the badge machine owns the room while it is present — m-host, m-host
- ok — the guests converge on the same owner after the badge leaves — a-guest, a-guest, a-guest, a-guest
- ok — a ghost the owner publishes is drawn on the guest — 1 frames drawn
- ok — a despawned ghost is not drawn on the guest — 4 frames drawn
- ok — a despawned ghost stays gone — 4 frames after the despawn, 0 with a ghost
- ok — a ghost that comes back is drawn again — true
- ok — a peer that joins appears in the room roster — r1,r2
- ok — the guest sees the host in the room roster — r1,r2
- ok — the room has one owner and one guest — r1
- ok — a peer that joins appears in the peer-to-peer roster — lobby-host,lobby-guest
- ok — the peer-to-peer guest sees the host in the roster — lobby-host,lobby-guest
- ok — a code in lower case names the same room — r1,r2
- ok — the room is named in one case — K7QX4M and K7QX4M
- ok — a code that names no room is refused — failed
- ok — the refusal says why — Could not reach that room. Check the code.
- ok — a refused join opens no socket — 0 sockets opened
- ok — a refused join names no room
- ok — the peer-to-peer path refuses it too — Could not reach that room. Check the code.

**What this inspector proves:** 160 assertions about its subsystem in a node environment. **What it cannot prove:** anything a player sees, hears or touches. This is the proof machine at full strength — and it is the reason the team can be genuinely surprised by a screenshot.

### inspect-objectives.ts — 54 ok, 0 FAIL, exit 0

Log lines: 77. Assertions in this inspector: 54.

- ok — the objective table cannot lie
- ok — every kind of contract has exactly one rule - identify, bone, urn, relic, photo, smudge, escape
- ok — every kind has a rule
- ok — no two kinds are finished in the same way - board:identify | event:photograph | event:smudge | delivery:bone | delivery:urn | delivery:relic | delivery:escape
- ok — every kind is offered on at least one tier
- ok — the easy pool and the rules offer the same contracts - bone, escape, identify, photo, relic, smudge, urn
- ok — the easy pool reads out in OBJECTIVE_KINDS order - identify, bone, urn, relic, photo, smudge, escape
- ok — the medium pool and the rules offer the same contracts - bone, escape, identify, photo, relic, smudge, urn
- ok — the medium pool reads out in OBJECTIVE_KINDS order - identify, bone, urn, relic, photo, smudge, escape
- ok — the insane pool and the rules offer the same contracts - bone, identify, photo, relic, smudge, urn
- ok — the insane pool reads out in OBJECTIVE_KINDS order - identify, bone, urn, relic, photo, smudge
- ok — the challenge pool and the rules offer the same contracts - bone, identify, relic, urn
- ok — the challenge pool reads out in OBJECTIVE_KINDS order - identify, bone, urn, relic
- ok — the bone is a thing in the world - placed at 40, 25
- ok — the bone can be found, carried and brought out - delivered
- ok — the urn is a thing in the world - placed at 17, 29
- ok — the urn can be found, carried and brought out - delivered
- ok — the relic is a thing in the world - placed at 37, 9
- ok — the relic can be found, carried and brought out - delivered
- ok — the escape is a thing in the world - placed at 32, 29
- ok — the escape can be found, carried and brought out - delivered
- ok — the identify has no prop to find
- ok — the photo has no prop to find
- ok — the smudge has no prop to find
- ok — every kind has a distinct completion predicate - none
- ok — the relic is the gated kind: two readings break its seal - relic requires 2
- ok — the relic is placed
- ok — the relic refuses a pickup at one reading
- ok — a sealed relic has dim eyes in the world - emissiveIntensity=0.15
- ok — the relic opens at two readings
- ok — an unsealed relic has bright eyes in the world - emissiveIntensity=0.9
- ok — the urn is placed
- ok — brief sprint bursts do not shatter the urn (timer resets) - destroyed after bursts: false
- ok — the urn rattles a warning before it can shatter - 2 objectiveWarn event(s)
- ok — sustained sprint shatters the urn
- ok — a shattered urn hides its body and leaves its shards - body=false shards=true
- ok — the shards stay shattered on later ticks
- ok — sustained sprint does not shatter the bone
- ok — a dead carrier drops the item for the next investigator - carrierId p2, events objectivePickup,objectiveDrop, repicked true
- ok — a dropped item rests on the ground where it was dropped - y=0.020 against exterior rest 0.020
- ok — a takeover replica adopts the carrier and cannot double-pickup - adopted true, wrong-kind false, double pickup false, delivered true
- ok — the ghost can take the bone away
- ok — a ghost-broken bone is hidden whole, with no shard state
- ok — the ghost can take the urn away
- ok — a ghost-broken urn leaves its shards like a sprint-shattered one
- ok — the ghost cannot take the relic away
- ok — the ghost cannot take the escape away
- ok — the objective calls from close by at the start of the night - 5.5 m
- ok — the objective calls further as the night goes on - 5.5 m at the start against 30 m after ten minutes
- ok — the objective never calls further than the building is - 30 m
- ok — a sealed relic has dim eyes - emissiveIntensity=0.15
- ok — an unsealed relic has bright eyes - emissiveIntensity=0.9
- ok — a crouched carrier lowers the carried item by the avatar sink - 1.05 -> 0.63
- ok — standing back up restores the carried height - 1.05 -> 1.05

**What this inspector proves:** 54 assertions about its subsystem in a node environment. **What it cannot prove:** anything a player sees, hears or touches. This is the proof machine at full strength — and it is the reason the team can be genuinely surprised by a screenshot.

### inspect-payout.ts — 47 ok, 0 FAIL, exit 0

Log lines: 87. Assertions in this inspector: 47.

- ok — the published total is the sum of the shares — 3900 paid out over the party
- ok — a living investigator takes the whole award, whatever the party — 1000 each
- ok — a dead investigator loses only the survival component — 900 against 1000
- ok — an investigator outside the split is paid nothing
- ok — one living investigator still takes the whole award — 3700 paid out over the party
- ok — a living player is paid the same at 1p, 2p and 4p — 1000, 1000, 1000
- ok — a dead player is paid award-minus-survival at any party size — 900, 900, 900
- ok — the wallet takes its own share — 1000 against 1000
- ok — the wallet does not take somebody else's share — 1000 against 1000, and the other investigator takes 1000 of the same night
- ok — the same contract cannot be paid twice — 1000 after a second payout of the same night
- ok — the next night is paid — 2000 after the second night
- ok — the same payout replayed after a reload is not credited twice — 2000 after the replay, against 2000
- ok — a new night still pays after the reload — 3000 after night-3
- ok — a payout with an empty contract id is refused, twice — 0 then 0, wallet at 0
- ok — an id-less payout is still refused after a snapshot/restore cycle — 0 after the reload, wallet at 0
- ok — the first grant puts the kit in the wallet — 2 uses of salt
- ok — a second grant does not refill thrown uses — 0 uses after the second grant
- ok — a second grant does not add a second container — salt 1, crucifix 1
- ok — a granted item no longer owned is not re-granted — crucifix owned 0, cash 515
- ok — the granted-set survives a snapshot/restore cycle — crucifix owned 0 after the reload
- ok — buying back a granted item still works — crucifix owned 1 after buying it back
- ok — the parts of the award add up to the total
- ok — a harder tier pays more — 209 < 300 < 482 < 674
- ok — a harder ghost pays more — 252 < 276 < 300 < 324 < 348
- ok — the per-investigator award does not scale with survivors standing — 300 = 300 = 300 = 300 = 300
- ok — a contract that was lost pays nothing — 0 was paid
- ok — a lost contract has no breakdown to show
- ok — the host and the rules agree that a lost contract pays nothing — The contract was lost. It paid nothing.
- ok — the host and the rules agree on what a won contract pays — 300 against 300
- ok — the parts of the award add up to the total the host publishes
- ok — every ghost carries a rating between one and five
- ok — the roster pays differently from one ghost to the next — 252 against 348
- ok — a player with no saved wallet is a fresh wallet, not an unknown one — nights already paid: []
- ok — a fresh wallet starts with the starting purse — 250 dollars
- ok — a wallet stored before the game kept the list of paid nights cannot prove what it was paid for — nights already paid: undefined
- ok — a wallet that carries the list keeps the nights it was paid for — ["night-one"] and ["crucifix"]
- ok — a won night pays exactly what the rules model says, for every kind of contract
- ok — the first night a new player wins is paid — the purse grew by 353, the report says 353
- ok — the share the report shows is the share the wallet takes — 353 on both sides
- ok — a lost night pays nothing — 250 in the purse, the night was worth 0
- ok — the night is paid once — the purse grew by 353, the report says 353
- ok — the same night is not paid twice — 603 after the second payout of the same night
- ok — the same night is not paid twice after a reload — 603 after the reload, against 603
- ok — the next night is paid after the reload — 956 after the next night
- ok — a wallet that cannot prove what it was paid for is not paid for the same night again — 300 in the purse, the night was worth 353
- ok — paying resumes from the next night, across a reload — 653 in the purse
- ok — the refused night is not paid later either — 653 after the refused night was offered again

**What this inspector proves:** 47 assertions about its subsystem in a node environment. **What it cannot prove:** anything a player sees, hears or touches. This is the proof machine at full strength — and it is the reason the team can be genuinely surprised by a screenshot.

### inspect-perf.ts — 358 ok, 0 FAIL, exit 0

Log lines: 397. Assertions in this inspector: 358.

- ok — map "tanglewood" seed 20251214: the scene builds and its draw calls are inside the budget (113 of 200)
- ok — map "tanglewood" seed 20251214: the triangles are inside the budget (57,764 of 300,000)
- ok — map "tanglewood" seed 20251214: the shadow-casting lights are inside the budget (1 of 2)
- ok — map "tanglewood" seed 20251214: the shadow-map draws are inside the bound (0 of 0)
- ok — map "tanglewood" seed 20251214: the lights drawn at low are inside the budget (9 of 17)
- ok — map "tanglewood" seed 20251214: the lights drawn at medium are inside the budget (12 of 20)
- ok — map "tanglewood" seed 20251214: the lights drawn at high are inside the budget (17 of 25)
- ok — map "tanglewood" seed 20251214: the lights drawn at ultra are inside the budget (20 of 32)
- ok — map "tanglewood" seed 20251214: the culling switches off the point lights that are far away (2 dropped, the nearest at 33.2 m)
- ok — map "tanglewood" seed 20251214: the culling switches off the spot lights that are far away (1 dropped, the nearest at 38.4 m)
- ok — map "tanglewood" seed 20251214: the nearest practical keeps its slot at low (points 3 of 3, nearest practical lit)
- ok — map "tanglewood" seed 987654321: the scene builds and its draw calls are inside the budget (118 of 200)
- ok — map "tanglewood" seed 987654321: the triangles are inside the budget (58,912 of 300,000)
- ok — map "tanglewood" seed 987654321: the shadow-casting lights are inside the budget (1 of 2)
- ok — map "tanglewood" seed 987654321: the shadow-map draws are inside the bound (0 of 0)
- ok — map "tanglewood" seed 987654321: the lights drawn at low are inside the budget (9 of 17)
- ok — map "tanglewood" seed 987654321: the lights drawn at medium are inside the budget (12 of 20)
- ok — map "tanglewood" seed 987654321: the lights drawn at high are inside the budget (17 of 25)
- ok — map "tanglewood" seed 987654321: the lights drawn at ultra are inside the budget (20 of 32)
- ok — map "tanglewood" seed 987654321: the culling switches off the point lights that are far away (2 dropped, the nearest at 30.5 m)
- ok — map "tanglewood" seed 987654321: the culling switches off the spot lights that are far away (1 dropped, the nearest at 28.3 m)
- ok — map "tanglewood" seed 987654321: the nearest practical keeps its slot at low (points 3 of 3, nearest practical lit)
- ok — map "tanglewood" seed 424242: the scene builds and its draw calls are inside the budget (117 of 200)
- ok — map "tanglewood" seed 424242: the triangles are inside the budget (57,592 of 300,000)
- ok — map "tanglewood" seed 424242: the shadow-casting lights are inside the budget (1 of 2)
- ok — map "tanglewood" seed 424242: the shadow-map draws are inside the bound (0 of 0)
- ok — map "tanglewood" seed 424242: the lights drawn at low are inside the budget (9 of 17)
- ok — map "tanglewood" seed 424242: the lights drawn at medium are inside the budget (12 of 20)
- ok — map "tanglewood" seed 424242: the lights drawn at high are inside the budget (17 of 25)
- ok — map "tanglewood" seed 424242: the lights drawn at ultra are inside the budget (20 of 32)
- ok — map "tanglewood" seed 424242: the culling switches off the point lights that are far away (2 dropped, the nearest at 35.3 m)
- ok — map "tanglewood" seed 424242: the culling switches off the spot lights that are far away (1 dropped, the nearest at 37.7 m)
- ok — map "tanglewood" seed 424242: the nearest practical keeps its slot at low (points 3 of 3, nearest practical lit)
- ok — map "grafton" seed 20251214: the scene builds and its draw calls are inside the budget (133 of 200)
- ok — map "grafton" seed 20251214: the triangles are inside the budget (75,212 of 300,000)
- ok — map "grafton" seed 20251214: the shadow-casting lights are inside the budget (1 of 2)
- ok — map "grafton" seed 20251214: the shadow-map draws are inside the bound (0 of 0)
- ok — map "grafton" seed 20251214: the lights drawn at low are inside the budget (9 of 17)
- ok — map "grafton" seed 20251214: the lights drawn at medium are inside the budget (12 of 20)
- ok — map "grafton" seed 20251214: the lights drawn at high are inside the budget (17 of 25)
- ok — map "grafton" seed 20251214: the lights drawn at ultra are inside the budget (22 of 32)
- ok — map "grafton" seed 20251214: the culling switches off the point lights that are far away (4 dropped, the nearest at 26.0 m)
- ok — map "grafton" seed 20251214: the culling switches off the spot lights that are far away (1 dropped, the nearest at 25.0 m)
- ok — map "grafton" seed 20251214: the nearest practical keeps its slot at low (points 3 of 3, nearest practical lit)
- ok — map "grafton" seed 987654321: the scene builds and its draw calls are inside the budget (131 of 200)
- ok — map "grafton" seed 987654321: the triangles are inside the budget (75,360 of 300,000)
- ok — map "grafton" seed 987654321: the shadow-casting lights are inside the budget (1 of 2)
- ok — map "grafton" seed 987654321: the shadow-map draws are inside the bound (0 of 0)
- ok — map "grafton" seed 987654321: the lights drawn at low are inside the budget (9 of 17)
- ok — map "grafton" seed 987654321: the lights drawn at medium are inside the budget (12 of 20)
- ok — map "grafton" seed 987654321: the lights drawn at high are inside the budget (17 of 25)
- ok — map "grafton" seed 987654321: the lights drawn at ultra are inside the budget (22 of 32)
- ok — map "grafton" seed 987654321: the culling switches off the point lights that are far away (4 dropped, the nearest at 24.3 m)
- ok — map "grafton" seed 987654321: the culling switches off the spot lights that are far away (1 dropped, the nearest at 10.7 m)
- ok — map "grafton" seed 987654321: the nearest practical keeps its slot at low (points 3 of 3, nearest practical lit)
- ok — map "grafton" seed 424242: the scene builds and its draw calls are inside the budget (135 of 200)
- ok — map "grafton" seed 424242: the triangles are inside the budget (72,048 of 300,000)
- ok — map "grafton" seed 424242: the shadow-casting lights are inside the budget (1 of 2)
- ok — map "grafton" seed 424242: the shadow-map draws are inside the bound (0 of 0)
- ok — map "grafton" seed 424242: the lights drawn at low are inside the budget (9 of 17)
- ok — map "grafton" seed 424242: the lights drawn at medium are inside the budget (12 of 20)
- ok — map "grafton" seed 424242: the lights drawn at high are inside the budget (17 of 25)
- ok — map "grafton" seed 424242: the lights drawn at ultra are inside the budget (22 of 32)
- ok — map "grafton" seed 424242: the culling switches off the point lights that are far away (4 dropped, the nearest at 26.3 m)
- ok — map "grafton" seed 424242: the culling switches off the spot lights that are far away (1 dropped, the nearest at 23.3 m)
- ok — map "grafton" seed 424242: the nearest practical keeps its slot at low (points 3 of 3, nearest practical lit)
- ok — map "brownstone" seed 20251214: the scene builds and its draw calls are inside the budget (165 of 200)
- ok — map "brownstone" seed 20251214: the triangles are inside the budget (235,468 of 300,000)
- ok — map "brownstone" seed 20251214: the shadow-casting lights are inside the budget (1 of 2)
- ok — map "brownstone" seed 20251214: the shadow-map draws are inside the bound (0 of 0)
- ok — map "brownstone" seed 20251214: the lights drawn at low are inside the budget (9 of 17)
- ok — map "brownstone" seed 20251214: the lights drawn at medium are inside the budget (12 of 20)
- ok — map "brownstone" seed 20251214: the lights drawn at high are inside the budget (17 of 25)
- ok — map "brownstone" seed 20251214: the lights drawn at ultra are inside the budget (24 of 32)
- ok — map "brownstone" seed 20251214: the culling switches off the point lights that are far away (13 dropped, the nearest at 43.6 m)
- ok — map "brownstone" seed 20251214: the culling switches off the spot lights that are far away (1 dropped, the nearest at 71.9 m)
- ok — map "brownstone" seed 20251214: the nearest practical keeps its slot at low (points 3 of 3, nearest practical lit)
- ok — map "brownstone" seed 987654321: the scene builds and its draw calls are inside the budget (167 of 200)
- ok — map "brownstone" seed 987654321: the triangles are inside the budget (232,156 of 300,000)
- ok — map "brownstone" seed 987654321: the shadow-casting lights are inside the budget (1 of 2)
- ok — map "brownstone" seed 987654321: the shadow-map draws are inside the bound (0 of 0)
- ok — map "brownstone" seed 987654321: the lights drawn at low are inside the budget (9 of 17)
- ok — map "brownstone" seed 987654321: the lights drawn at medium are inside the budget (12 of 20)
- ok — map "brownstone" seed 987654321: the lights drawn at high are inside the budget (17 of 25)
- ok — map "brownstone" seed 987654321: the lights drawn at ultra are inside the budget (24 of 32)
- ok — map "brownstone" seed 987654321: the culling switches off the point lights that are far away (13 dropped, the nearest at 34.5 m)
- ok — map "brownstone" seed 987654321: the culling switches off the spot lights that are far away (1 dropped, the nearest at 50.7 m)
- ok — map "brownstone" seed 987654321: the nearest practical keeps its slot at low (points 3 of 3, nearest practical lit)
- ok — map "brownstone" seed 424242: the scene builds and its draw calls are inside the budget (174 of 200)
- ok — map "brownstone" seed 424242: the triangles are inside the budget (232,640 of 300,000)
- ok — map "brownstone" seed 424242: the shadow-casting lights are inside the budget (1 of 2)
- ok — map "brownstone" seed 424242: the shadow-map draws are inside the bound (0 of 0)
- ok — map "brownstone" seed 424242: the lights drawn at low are inside the budget (9 of 17)
- ok — map "brownstone" seed 424242: the lights drawn at medium are inside the budget (12 of 20)
- ok — map "brownstone" seed 424242: the lights drawn at high are inside the budget (17 of 25)
- ok — map "brownstone" seed 424242: the lights drawn at ultra are inside the budget (24 of 32)
- ok — map "brownstone" seed 424242: the culling switches off the point lights that are far away (13 dropped, the nearest at 42.9 m)
- ok — map "brownstone" seed 424242: the culling switches off the spot lights that are far away (1 dropped, the nearest at 54.8 m)
- ok — map "brownstone" seed 424242: the nearest practical keeps its slot at low (points 3 of 3, nearest practical lit)
- ok — map "prison" seed 20251214: the scene builds and its draw calls are inside the budget (148 of 200)
- ok — map "prison" seed 20251214: the triangles are inside the budget (90,084 of 300,000)
- ok — map "prison" seed 20251214: the shadow-casting lights are inside the budget (1 of 2)
- ok — map "prison" seed 20251214: the shadow-map draws are inside the bound (0 of 0)
- ok — map "prison" seed 20251214: the lights drawn at low are inside the budget (9 of 17)
- ok — map "prison" seed 20251214: the lights drawn at medium are inside the budget (12 of 20)
- ok — map "prison" seed 20251214: the lights drawn at high are inside the budget (17 of 25)
- ok — map "prison" seed 20251214: the lights drawn at ultra are inside the budget (24 of 32)
- ok — map "prison" seed 20251214: the culling switches off the point lights that are far away (15 dropped, the nearest at 33.4 m)
- ok — map "prison" seed 20251214: the culling switches off the spot lights that are far away (1 dropped, the nearest at 50.2 m)
- ok — map "prison" seed 20251214: the nearest practical keeps its slot at low (points 3 of 3, nearest practical lit)
- ok — map "prison" seed 987654321: the scene builds and its draw calls are inside the budget (165 of 200)
- ok — map "prison" seed 987654321: the triangles are inside the budget (88,996 of 300,000)
- ok — map "prison" seed 987654321: the shadow-casting lights are inside the budget (1 of 2)
- ok — map "prison" seed 987654321: the shadow-map draws are inside the bound (0 of 0)
- ok — map "prison" seed 987654321: the lights drawn at low are inside the budget (9 of 17)
- ok — map "prison" seed 987654321: the lights drawn at medium are inside the budget (12 of 20)
- ok — map "prison" seed 987654321: the lights drawn at high are inside the budget (17 of 25)
- ok — map "prison" seed 987654321: the lights drawn at ultra are inside the budget (24 of 32)
- ok — map "prison" seed 987654321: the culling switches off the point lights that are far away (15 dropped, the nearest at 28.8 m)
- ok — map "prison" seed 987654321: the culling switches off the spot lights that are far away (1 dropped, the nearest at 34.8 m)
- ok — map "prison" seed 987654321: the nearest practical keeps its slot at low (points 3 of 3, nearest practical lit)
- ok — map "prison" seed 424242: the scene builds and its draw calls are inside the budget (159 of 200)
- ok — map "prison" seed 424242: the triangles are inside the budget (89,136 of 300,000)
- ok — map "prison" seed 424242: the shadow-casting lights are inside the budget (1 of 2)
- ok — map "prison" seed 424242: the shadow-map draws are inside the bound (0 of 0)
- ok — map "prison" seed 424242: the lights drawn at low are inside the budget (9 of 17)
- ok — map "prison" seed 424242: the lights drawn at medium are inside the budget (12 of 20)
- ok — map "prison" seed 424242: the lights drawn at high are inside the budget (17 of 25)
- ok — map "prison" seed 424242: the lights drawn at ultra are inside the budget (24 of 32)
- ok — map "prison" seed 424242: the culling switches off the point lights that are far away (14 dropped, the nearest at 38.9 m)
- ok — map "prison" seed 424242: the culling switches off the spot lights that are far away (1 dropped, the nearest at 70.7 m)
- ok — map "prison" seed 424242: the nearest practical keeps its slot at low (points 3 of 3, nearest practical lit)
- ok — map "bleasdale" seed 20251214: the scene builds and its draw calls are inside the budget (161 of 200)
- ok — map "bleasdale" seed 20251214: the triangles are inside the budget (93,312 of 300,000)
- ok — map "bleasdale" seed 20251214: the shadow-casting lights are inside the budget (1 of 2)
- ok — map "bleasdale" seed 20251214: the shadow-map draws are inside the bound (0 of 0)
- ok — map "bleasdale" seed 20251214: the lights drawn at low are inside the budget (9 of 17)
- ok — map "bleasdale" seed 20251214: the lights drawn at medium are inside the budget (12 of 20)
- ok — map "bleasdale" seed 20251214: the lights drawn at high are inside the budget (17 of 25)
- ok — map "bleasdale" seed 20251214: the lights drawn at ultra are inside the budget (24 of 32)
- ok — map "bleasdale" seed 20251214: the culling switches off the point lights that are far away (10 dropped, the nearest at 36.1 m)
- ok — map "bleasdale" seed 20251214: the culling switches off the spot lights that are far away (1 dropped, the nearest at 44.2 m)
- ok — map "bleasdale" seed 20251214: the nearest practical keeps its slot at low (points 3 of 3, nearest practical lit)
- ok — map "bleasdale" seed 987654321: the scene builds and its draw calls are inside the budget (159 of 200)
- ok — map "bleasdale" seed 987654321: the triangles are inside the budget (87,348 of 300,000)
- ok — map "bleasdale" seed 987654321: the shadow-casting lights are inside the budget (1 of 2)
- ok — map "bleasdale" seed 987654321: the shadow-map draws are inside the bound (0 of 0)
- ok — map "bleasdale" seed 987654321: the lights drawn at low are inside the budget (9 of 17)
- ok — map "bleasdale" seed 987654321: the lights drawn at medium are inside the budget (12 of 20)
- ok — map "bleasdale" seed 987654321: the lights drawn at high are inside the budget (17 of 25)
- ok — map "bleasdale" seed 987654321: the lights drawn at ultra are inside the budget (24 of 32)
- ok — map "bleasdale" seed 987654321: the culling switches off the point lights that are far away (10 dropped, the nearest at 40.8 m)
- ok — map "bleasdale" seed 987654321: the culling switches off the spot lights that are far away (1 dropped, the nearest at 59.8 m)
- ok — map "bleasdale" seed 987654321: the nearest practical keeps its slot at low (points 3 of 3, nearest practical lit)
- ok — map "bleasdale" seed 424242: the scene builds and its draw calls are inside the budget (147 of 200)
- ok — map "bleasdale" seed 424242: the triangles are inside the budget (84,508 of 300,000)
- ok — map "bleasdale" seed 424242: the shadow-casting lights are inside the budget (1 of 2)
- ok — map "bleasdale" seed 424242: the shadow-map draws are inside the bound (0 of 0)
- ok — map "bleasdale" seed 424242: the lights drawn at low are inside the budget (9 of 17)
- ok — map "bleasdale" seed 424242: the lights drawn at medium are inside the budget (12 of 20)
- ok — map "bleasdale" seed 424242: the lights drawn at high are inside the budget (17 of 25)
- ok — map "bleasdale" seed 424242: the lights drawn at ultra are inside the budget (24 of 32)
- ok — map "bleasdale" seed 424242: the culling switches off the point lights that are far away (10 dropped, the nearest at 36.8 m)
- ok — map "bleasdale" seed 424242: the culling switches off the spot lights that are far away (1 dropped, the nearest at 23.2 m)
- ok — map "bleasdale" seed 424242: the nearest practical keeps its slot at low (points 3 of 3, nearest practical lit)
- ok — map "maple_lodge" seed 20251214: the scene builds and its draw calls are inside the budget (160 of 200)
- ok — map "maple_lodge" seed 20251214: the triangles are inside the budget (64,348 of 300,000)
- ok — map "maple_lodge" seed 20251214: the shadow-casting lights are inside the budget (1 of 2)
- ok — map "maple_lodge" seed 20251214: the shadow-map draws are inside the bound (0 of 0)
- ok — map "maple_lodge" seed 20251214: the lights drawn at low are inside the budget (9 of 17)
- ok — map "maple_lodge" seed 20251214: the lights drawn at medium are inside the budget (12 of 20)
- ok — map "maple_lodge" seed 20251214: the lights drawn at high are inside the budget (17 of 25)
- ok — map "maple_lodge" seed 20251214: the lights drawn at ultra are inside the budget (24 of 32)
- ok — map "maple_lodge" seed 20251214: the culling switches off the point lights that are far away (6 dropped, the nearest at 44.1 m)
- ok — map "maple_lodge" seed 20251214: the culling switches off the spot lights that are far away (1 dropped, the nearest at 54.6 m)
- ok — map "maple_lodge" seed 20251214: the nearest practical keeps its slot at low (points 3 of 3, nearest practical lit)
- ok — map "maple_lodge" seed 987654321: the scene builds and its draw calls are inside the budget (166 of 200)
- ok — map "maple_lodge" seed 987654321: the triangles are inside the budget (69,144 of 300,000)
- ok — map "maple_lodge" seed 987654321: the shadow-casting lights are inside the budget (1 of 2)
- ok — map "maple_lodge" seed 987654321: the shadow-map draws are inside the bound (0 of 0)
- ok — map "maple_lodge" seed 987654321: the lights drawn at low are inside the budget (9 of 17)
- ok — map "maple_lodge" seed 987654321: the lights drawn at medium are inside the budget (12 of 20)
- ok — map "maple_lodge" seed 987654321: the lights drawn at high are inside the budget (17 of 25)
- ok — map "maple_lodge" seed 987654321: the lights drawn at ultra are inside the budget (24 of 32)
- ok — map "maple_lodge" seed 987654321: the culling switches off the point lights that are far away (6 dropped, the nearest at 35.4 m)
- ok — map "maple_lodge" seed 987654321: the culling switches off the spot lights that are far away (1 dropped, the nearest at 35.3 m)
- ok — map "maple_lodge" seed 987654321: the nearest practical keeps its slot at low (points 3 of 3, nearest practical lit)
- ok — map "maple_lodge" seed 424242: the scene builds and its draw calls are inside the budget (174 of 200)
- ok — map "maple_lodge" seed 424242: the triangles are inside the budget (65,460 of 300,000)
- ok — map "maple_lodge" seed 424242: the shadow-casting lights are inside the budget (1 of 2)
- ok — map "maple_lodge" seed 424242: the shadow-map draws are inside the bound (0 of 0)
- ok — map "maple_lodge" seed 424242: the lights drawn at low are inside the budget (9 of 17)
- ok — map "maple_lodge" seed 424242: the lights drawn at medium are inside the budget (12 of 20)
- ok — map "maple_lodge" seed 424242: the lights drawn at high are inside the budget (17 of 25)
- ok — map "maple_lodge" seed 424242: the lights drawn at ultra are inside the budget (24 of 32)
- ok — map "maple_lodge" seed 424242: the culling switches off the point lights that are far away (6 dropped, the nearest at 43.3 m)
- ok — map "maple_lodge" seed 424242: the culling switches off the spot lights that are far away (1 dropped, the nearest at 42.2 m)
- ok — map "maple_lodge" seed 424242: the nearest practical keeps its slot at low (points 3 of 3, nearest practical lit)
- ok — map "sunny_meadows" seed 20251214: the scene builds and its draw calls are inside the budget (171 of 200)
- ok — map "sunny_meadows" seed 20251214: the triangles are inside the budget (124,832 of 300,000)
- ok — map "sunny_meadows" seed 20251214: the shadow-casting lights are inside the budget (1 of 2)
- ok — map "sunny_meadows" seed 20251214: the shadow-map draws are inside the bound (0 of 0)
- ok — map "sunny_meadows" seed 20251214: the lights drawn at low are inside the budget (9 of 17)
- ok — map "sunny_meadows" seed 20251214: the lights drawn at medium are inside the budget (12 of 20)
- ok — map "sunny_meadows" seed 20251214: the lights drawn at high are inside the budget (17 of 25)
- ok — map "sunny_meadows" seed 20251214: the lights drawn at ultra are inside the budget (24 of 32)
- ok — map "sunny_meadows" seed 20251214: the culling switches off the point lights that are far away (22 dropped, the nearest at 26.4 m)
- ok — map "sunny_meadows" seed 20251214: the culling switches off the spot lights that are far away (1 dropped, the nearest at 63.3 m)
- ok — map "sunny_meadows" seed 20251214: the nearest practical keeps its slot at low (points 3 of 3, nearest practical lit)
- ok — map "sunny_meadows" seed 987654321: the scene builds and its draw calls are inside the budget (175 of 200)
- ok — map "sunny_meadows" seed 987654321: the triangles are inside the budget (121,424 of 300,000)
- ok — map "sunny_meadows" seed 987654321: the shadow-casting lights are inside the budget (1 of 2)
- ok — map "sunny_meadows" seed 987654321: the shadow-map draws are inside the bound (0 of 0)
- ok — map "sunny_meadows" seed 987654321: the lights drawn at low are inside the budget (9 of 17)
- ok — map "sunny_meadows" seed 987654321: the lights drawn at medium are inside the budget (12 of 20)
- ok — map "sunny_meadows" seed 987654321: the lights drawn at high are inside the budget (17 of 25)
- ok — map "sunny_meadows" seed 987654321: the lights drawn at ultra are inside the budget (24 of 32)
- ok — map "sunny_meadows" seed 987654321: the culling switches off the point lights that are far away (22 dropped, the nearest at 35.2 m)
- ok — map "sunny_meadows" seed 987654321: the culling switches off the spot lights that are far away (1 dropped, the nearest at 48.2 m)
- ok — map "sunny_meadows" seed 987654321: the nearest practical keeps its slot at low (points 3 of 3, nearest practical lit)
- ok — map "sunny_meadows" seed 424242: the scene builds and its draw calls are inside the budget (169 of 200)
- ok — map "sunny_meadows" seed 424242: the triangles are inside the budget (122,796 of 300,000)
- ok — map "sunny_meadows" seed 424242: the shadow-casting lights are inside the budget (1 of 2)
- ok — map "sunny_meadows" seed 424242: the shadow-map draws are inside the bound (0 of 0)
- ok — map "sunny_meadows" seed 424242: the lights drawn at low are inside the budget (9 of 17)
- ok — map "sunny_meadows" seed 424242: the lights drawn at medium are inside the budget (12 of 20)
- ok — map "sunny_meadows" seed 424242: the lights drawn at high are inside the budget (17 of 25)
- ok — map "sunny_meadows" seed 424242: the lights drawn at ultra are inside the budget (24 of 32)
- ok — map "sunny_meadows" seed 424242: the culling switches off the point lights that are far away (22 dropped, the nearest at 39.6 m)
- ok — map "sunny_meadows" seed 424242: the culling switches off the spot lights that are far away (1 dropped, the nearest at 70.1 m)
- ok — map "sunny_meadows" seed 424242: the nearest practical keeps its slot at low (points 3 of 3, nearest practical lit)
- ok — map "point_hope" seed 20251214: the scene builds and its draw calls are inside the budget (130 of 200)
- ok — map "point_hope" seed 20251214: the triangles are inside the budget (64,216 of 300,000)
- ok — map "point_hope" seed 20251214: the shadow-casting lights are inside the budget (1 of 2)
- ok — map "point_hope" seed 20251214: the shadow-map draws are inside the bound (0 of 0)
- ok — map "point_hope" seed 20251214: the lights drawn at low are inside the budget (9 of 17)
- ok — map "point_hope" seed 20251214: the lights drawn at medium are inside the budget (12 of 20)
- ok — map "point_hope" seed 20251214: the lights drawn at high are inside the budget (17 of 25)
- ok — map "point_hope" seed 20251214: the lights drawn at ultra are inside the budget (21 of 32)
- ok — map "point_hope" seed 20251214: the culling switches off the point lights that are far away (3 dropped, the nearest at 24.4 m)
- ok — map "point_hope" seed 20251214: the culling switches off the spot lights that are far away (1 dropped, the nearest at 33.3 m)
- ok — map "point_hope" seed 20251214: the nearest practical keeps its slot at low (points 3 of 3, nearest practical lit)
- ok — map "point_hope" seed 987654321: the scene builds and its draw calls are inside the budget (135 of 200)
- ok — map "point_hope" seed 987654321: the triangles are inside the budget (71,936 of 300,000)
- ok — map "point_hope" seed 987654321: the shadow-casting lights are inside the budget (1 of 2)
- ok — map "point_hope" seed 987654321: the shadow-map draws are inside the bound (0 of 0)
- ok — map "point_hope" seed 987654321: the lights drawn at low are inside the budget (9 of 17)
- ok — map "point_hope" seed 987654321: the lights drawn at medium are inside the budget (12 of 20)
- ok — map "point_hope" seed 987654321: the lights drawn at high are inside the budget (17 of 25)
- ok — map "point_hope" seed 987654321: the lights drawn at ultra are inside the budget (21 of 32)
- ok — map "point_hope" seed 987654321: the culling switches off the point lights that are far away (3 dropped, the nearest at 24.8 m)
- ok — map "point_hope" seed 987654321: the culling switches off the spot lights that are far away (1 dropped, the nearest at 25.2 m)
- ok — map "point_hope" seed 987654321: the nearest practical keeps its slot at low (points 3 of 3, nearest practical lit)
- ok — map "point_hope" seed 424242: the scene builds and its draw calls are inside the budget (141 of 200)
- ok — map "point_hope" seed 424242: the triangles are inside the budget (68,092 of 300,000)
- ok — map "point_hope" seed 424242: the shadow-casting lights are inside the budget (1 of 2)
- ok — map "point_hope" seed 424242: the shadow-map draws are inside the bound (0 of 0)
- ok — map "point_hope" seed 424242: the lights drawn at low are inside the budget (9 of 17)
- ok — map "point_hope" seed 424242: the lights drawn at medium are inside the budget (12 of 20)
- ok — map "point_hope" seed 424242: the lights drawn at high are inside the budget (17 of 25)
- ok — map "point_hope" seed 424242: the lights drawn at ultra are inside the budget (21 of 32)
- ok — map "point_hope" seed 424242: the culling switches off the point lights that are far away (3 dropped, the nearest at 28.8 m)
- ok — map "point_hope" seed 424242: the culling switches off the spot lights that are far away (1 dropped, the nearest at 30.2 m)
- ok — map "point_hope" seed 424242: the nearest practical keeps its slot at low (points 3 of 3, nearest practical lit)
- ok — the culling switches the far lights off on the maps that have them (at least one map has lights beyond the rule)
- ok — the candle pool size and the budget reserve agree (8 pooled lights, 8 reserved)
- ok — no candle pool lights sit in the scene before the first candle (13 point lights in the scene)
- ok — the candle prop factory exists
- ok — the first lit candle attaches the whole pool at once (8 pool lights, 21 point lights in the scene)
- ok — a second lit candle adds no lights (21 point lights, 2 pool lights lit)
- ok — with lit candles, the lights drawn at low are inside the pool-aware budget (17 of 17)
- ok — with lit candles, the lights drawn at medium are inside the pool-aware budget (20 of 20)
- ok — with lit candles, the lights drawn at high are inside the pool-aware budget (25 of 25)
- ok — with lit candles, the lights drawn at ultra are inside the pool-aware budget (28 of 32)
- ok — candles past the pool burn flame-only and add no lights (8 lit of 8 pooled, 21 point lights in the scene)
- ok — releasing a candle removes no lights and darkens its light (21 point lights, 1 pool lights lit)
- ok — dousing the last candle keeps the count and leaves every pool light dark (21 point lights, 0 pool lights lit)
- ok — the post-processing chain at low is the one the budget expects (render -> grade -> output (3 of 5 passes))
- ok — the post-processing chain at medium is the one the budget expects (render -> bloom -> grade -> output (4 of 5 passes))
- ok — the post-processing chain at high is the one the budget expects (render -> ssao -> bloom -> grade -> output (5 of 5 passes))
- ok — the post-processing chain at ultra is the one the budget expects (render -> ssao -> bloom -> grade -> output (5 of 5 passes))
- ok — the beam does not contain the camera (the beam reaches from z=-7.60 to z=-0.60, the camera is at z=0)
- ok — every part of the beam is in front of the lens (42 vertices, the nearest is 0.60 m from the camera)
- ok — the visible cone is as wide as the torch that lights it (17.0 degrees either side, the torch is 34 degrees wide)
- ok — the beam takes up a part of the frame and not all of it (15.7 degrees either side of the middle of the frame)
- ok — the alpha at the camera is zero (the beam draws nothing at the lens, whatever else it is doing)
- ok — the beam shader draws the same alpha the arithmetic does (the near fade is 1.2 m and the peak opacity is 0.1)
- ok — the beam starts in front of the lens (the cone starts 0.6 m ahead of the lens and the alpha is fully up at 1.2 m)
- ok — the ghost is drawn as one body, one hollow and one pair of eyes (3 meshes: MeshStandardMaterial, MeshStandardMaterial, MeshBasicMaterial)
- ok — the body is one surface and it is a real one (1213 vertices in a single geometry)
- ok — the body is dark enough to be a ghost and light enough to be lit (the body reflects 0.0094 of the light, a body in black reflects 0.0030)
- ok — the figure is as tall as a person and its hem reaches below the floor (the peak of the cowl is at 1.989 m and the hem at -0.030 m, 2.02 m tall)
- ok — the hem is wide enough to read as a robe standing on the floor (0.67 m across)
- ok — the waist is narrower than the hem and the shoulders (0.67 m across the hem, 0.42 at the waist and 0.63 at the shoulders)
- ok — the eyes sit in the hollow where a face is, one either side of the middle (y 1.538..1.582, z -0.152..-0.108, x -0.072..0.072)
- ok — the figure is painted first, then the hollow, then the eyes (render order 0, 1, 2)
- ok — a ghost that is hunting and close to the player is a solid body (opacity 1.00, depthWrite true)
- ok — a ghost that is far away is a shape and not a body (opacity 0.32, depthWrite false)
- ok — the hollow and the eyes never write depth, near or far (hollow false, eyes false)
- ok — the adaptive quality gives the resolution up first (scale 1 -> 0.85)
- ok — the adaptive quality drops a level when the frame is over the budget (quality medium, scale 0.4)
- ok — the adaptive quality gives the level back when the frame is under the budget (quality high)
- ok — the adaptive quality gives the resolution back when the frame is under the budget (scale 1 of 1)
- ok — governor quality flips are rate-limited under an oscillating trace (2 flips in 18 oscillating evaluations, min gap 6000 ms of 5000 ms)
- ok — manual setQuality bypasses the governor flip interval (manual choice applied 0 ms after a governor flip)
- ok — direct render excludes shadow draws from the scene count and reports no passes (10 scene calls of 13 frame calls, 0 passes)
- ok — the governor still steps the scale while no composer chain is built (built chain 0 passes, scale 0.85)
- ok — a match load after a composer timeout adopts the chunk that landed late (chain render -> grade -> output, composer built 1 time(s))
- ok — a further match load does not rebuild an already built chain (composer built 1 time(s))
- ok — disposing during the optional-pass load leaves no late rebuild behind (chain render,grade,output at dispose, composer built 1 time(s) after)
- ok — direct mode at scale 1 keeps the base pixel ratio and the full logical size (pixel ratio 1, logical 1280x720)
- ok — direct mode at scale 0.5 halves the backing store through the pixel ratio only (pixel ratio 0.5, logical 1280x720 (backing 640x360))
- ok — with a composer the renderer ratio is untouched and the composer takes the scaled dims (pixel ratio 1, composer 640x360 at scale 0.5)
- ok — scaling back to 1 restores the full size on both paths (pixel ratio 1, composer 1280x720)
- ok — no sizing call in any mode touches the canvas CSS size (6 renderer.setSize calls, all with updateStyle=false)
- ok — late adoption sizes the composer immediately, out of scaled direct mode (constructor saw ratio 0.5, composer 640x360 with no resize since adoption, renderer ratio 1)
- ok — a build followed by a resize ends at the same dims, not double-scaled (composer 640x360 after 2 setSize calls at scale 0.5, renderer ratio 1)
- ok — alternating slow/fast readings do not pump the render scale faster than the flip interval (3 scale reversals in 40 alternating readings, min gap 18000 ms of 5000 ms)
- ok — after alternating readings, sustained fast readings fully recover (back at high and full scale after 1 fast readings)
- ok — sustained 1 fps frames reach the floor and stop there (quality low, scale 0.4, 6 actions in 30 readings)
- ok — a fast ramp recovers from the floor within a bounded count (back at high and full scale after 8 fast readings)
- ok — a lone JS spike among cheap frames costs no quality level and no lasting scale (2 actions, quality high, scale 1)
- ok — sustained JS pressure under cheap frames steps down without fighting itself (quality low, scale 0.4 after 20 readings)
- ok — readings inside the dead band change nothing (0 actions in 30 readings at 1.15x the frame budget)
- ok — meter level: alternating 8/33ms raw frames never flap the scale (1 actions (partial-window step at stream start), 0 reversals in 600 frames)
- ok — meter level: sustained 1fps reaches the floor fast (at low + minimum scale from frame 16, 6 actions in 150 frames)
- ok — meter level: recovery from the floor completes within bounded frames (back at high + full scale 755 fast frames after the ramp)
- ok — meter level: spike transits through the averaged window do not pump the scale (0 scale reversals and 5 actions in 720 frames with a 600ms spike every 120)
- ok — preload starts the precompile before the composer import resolves (compileAsync was already called while the import was still pending)
- ok — preload worst case is the import budget, not the sum of both budgets (resolved after 5005 ms with the epoch bumped 0 -> 1 (discards the late rebuild), chain still 0 passes)
- ok — the precompile budget still bounds its front (resolved after 2000 ms against a compile that never finished)
- ok — disposing mid-preload settles quietly with no rebuild (preload resolved, 0 warnings after dispose)
- ok — enterMatch starts the physics load overlapped with the build, checks it after (ensurePhysics() is created before buildLevel runs and awaited only after it returns)
- ok — buildLevel awaits physics after generation, before any physics or scene mutation (data import and generation run physics-free; the await guards clearLevel, the scene add, and collider registration)
- ok — a burst of quality flips coalesces into one debounced precompile (1 precompile(s) after a 4-flip burst, 1 after a same-profile re-issue)
- ok — a spaced flip starts its precompile no sooner than the debounce (second precompile started 319 ms after the first (debounce 150 ms), first still pending)
- ok — direct mode counts survive the read (no reset after the draw) (autoReset at draw false, scene 10 of 13 frame calls)
- ok — composer mode snapshot is taken in the render pass, immune to later passes (scene 10 calls vs frame 28 (render pass + SSAO redraw + quads), autoReset at draw false)
- ok — the flashlight casts with a per-frame auto-updating shadow (camera-parented spotlight: its shadow POV changes on any look input)
- ok — the ghost casts no shadow (no ghost mesh has castShadow set, so its motion never forces a map update)
- ok — the renderer keeps three per-frame shadow updates (no needsUpdate gating) (enabled/type come from the profile; autoUpdate and needsUpdate are never touched)
- ok — the bot loop reuses one context and one snapshot per frame (1 collectPlayerStates() call(s) in the bot loop, scratch context reused)
- ok — the sanity light read reuses its list and the ghost reuses the host snapshot (no per-frame lights spread; ghostContext receives the already-collected players)
- ok — bot behaviour reads a reused, in-place-mutated context synchronously (mode went to flee when the reused ctx ghostPos moved adjacent; still updating after in-place teammate push)
- ok — objectives and director contexts are reused scratch, not per-frame literals (objectives/director updates take the reused scratch contexts; events drained into the reused list)
- ok — equipmentContextAt returns the reused scratch, filled per call (one scratch context serves every bot tick/use; lineOfSight reads the current position field)
- ok — equipment reads a reused context synchronously, field mutations visible next tick (EMF level 0 at zero signal, 5 after the same ctx signals map was mutated in place)
- ok — the ghost controller retains no full context (only the five getter fields are kept between frames; helpers take ctx as a parameter)
- ok — main builds the ghost context into reused scratch (carrying map, salt/protected/smudge lists and speaking set are refilled in place)
- ok — local equipmentContext returns the reused scratch with spend before restore (restoreSanity closure spends the pill before writing sanity, exactly as the literal did)
- ok — a reused equipment ctx spends per pill use and a refused spend restores nothing (sanity 50 -> 80 -> 100 (capped), spends 2, refused third use left sanity 100)
- ok — the overlay reports the frame rate, the frame time and the units (60 fps · 16.7 ms/frame (target 16.7 ms) | JS 2.5 ms (budget 8 ms) | scene 71 calls · 85.1k tris (budget 200 · 300.0k) | frame 156 calls · 170.2k tris · 5 passes | 17 lights · 2 shadow casters (budget 25 · 2) | quality high · scale 1.00)
- ok — the overlay says so when the measurement is not there (60 fps · 16.7 ms/frame (target 16.7 ms) | JS 2.5 ms (budget 8 ms) | scene: not measured | frame: not measured | lights: not measured | quality high · scale 1.00)
- ok — the overlay says it is measuring before it has a reading (measuring…)
- ok — the meter refuses to report a frame rate from a single frame (one frame is not a frame rate)
- ok — the meter refuses to report a frame rate from one period (one period is not a frame rate)
- ok — the meter reports once it has two periods (16.70 ms)
- ok — init kicks the composer load so the menu upgrades to graded rendering

**What this inspector proves:** 358 assertions about its subsystem in a node environment. **What it cannot prove:** anything a player sees, hears or touches. This is the proof machine at full strength — and it is the reason the team can be genuinely surprised by a screenshot.

### inspect-placement.ts — 4 ok, 0 FAIL, exit 0

Log lines: 17. Assertions in this inspector: 4.

- ok — the contract publishes an object that lies in the room it names — all eight buildings
- ok — the object the game places is at the published position, out of the truck's reach, and can be carried out — all eight buildings
- ok — every machine that builds the contract puts the object in the same place — all eight buildings
- ok — the contracts with no object in the world publish no object — the board, the camera and the smoke

**What this inspector proves:** 4 assertions about its subsystem in a node environment. **What it cannot prove:** anything a player sees, hears or touches. This is the proof machine at full strength — and it is the reason the team can be genuinely surprised by a screenshot.

### inspect-player.ts — 30 ok, 0 FAIL, exit 0

Log lines: 47. Assertions in this inspector: 30.

- ok — a falling investigator lands on a thin floor and rests there — rest centre y 1.020 (floor rest 1.01), lowest 1.020
- ok — a dead investigator neither sinks nor teleports for five seconds — drifted 0.0000m from the death position in 5s
- ok — crouching shrinks the collider half-height — half-height 0.69 standing, 0.37 crouched
- ok — the eye eases down when crouching, with no snap frame — eye fell 0.65m, largest frame 0.099m, largest rise 0.000m at frame 49 (eye head 1.670,1.616,1.517,1.434; centre head 0.695,0.695,0.695,0.695,0.695)
- ok — the feet stay planted through the crouch resize — centre y 0.695 against crouched rest 0.69
- ok — standing up under a low ceiling holds the crouched height — half-height 0.365 crouched, 0.365 after release under the slab
- ok — the eye stays below the obstruction while held — eye y 1.020 against slab underside 1.5
- ok — clear of the obstruction the stand-up completes on its own — half-height 0.690 back at standing, centre y 1.019
- ok — placeAt mid-jump does not launch from the destination — rose to 1.020 after teleport (rest 1.01), settled 1.019
- ok — placeAt mid-fall restarts the fall from zero velocity — dropped 0.057m in first 0.1s (gravity-only 0.057), lowest 1.020, settled 1.020 (rest 1.01)
- ok — placeAt clear of the obstruction releases a held stand-up — held 0.365 under the slab, 0.690 after teleport
- ok — stand-up holds where the slope is low — half-height 0.365 held under slope underside 1.60m
- ok — walking up-slope lets the stand-up complete under the eye line — half-height 0.690, stood at x=1.0 (slab edge 4.0), worst eye-minus-slope -0.501m
- ok — placeAt snaps the camera to the destination eye height immediately — eye -19.77 falling, 1.660 right after placeAt (expected 1.66)
- ok — the permadeath kill setup clears ghost stun before forcing the hunt — e2e/contract.spec.ts challenge kill step
- ok — the remote torch lens is lit by default
- ok — the remote torch lens goes dark when their torch is off
- ok — a crouching remote investigator sinks and compresses — y=-0.42 scaleY=0.72
- ok — standing back up restores the remote investigator — y=-0.00 scaleY=1.00
- ok — a dead remote investigator is not left standing in the room
- ok — a revived remote investigator is visible again
- ok — a remote investigator aiming up pitches head and torch up — head=0.60 torch=0.48
- ok — aiming down pitches the other way — head=-0.60 torch=-0.72
- ok — an out-of-range pitch claim is clamped at the setter — head=1.57
- ok — crouch and pitch compose — scaleY=0.72 head=0.40
- ok — the constructor colour is the default before identity arrives — color=8fa3b8
- ok — limbs and hips share the one body material with the torso
- ok — identity applies the roster colour to the jacket — color=6ea8fe
- ok — identity recolours the limbs with the torso (one suit, not a grey mismatch)
- ok — identity leaves the head skin at its fixed colour — skin=b9a48c

**What this inspector proves:** 30 assertions about its subsystem in a node environment. **What it cannot prove:** anything a player sees, hears or touches. This is the proof machine at full strength — and it is the reason the team can be genuinely surprised by a screenshot.

### inspect-relay.ts — 102 ok, 0 FAIL, exit 0

Log lines: 138. Assertions in this inspector: 102.

- ok — the hand only takes a tool the investigator carries - the hand holds flashlight
- ok — the truck hands out a crucifix, so an investigator can raise one - the hand holds crucifix
- ok — raising it is an event the world can hear - crucifix
- ok — the room has one owner and it is the host - the owner is r1
- ok — a crucifix raised by a client reaches the host - the host holds 1 raised crucifix(es)
- ok — the host holds it where the client raised it - {"x":1,"y":0,"z":2}
- ok — the client hears its own act echoed back - crucifix:r2
- ok — the host can make the contract
- ok — the client makes the same contract
- ok — the contract says where the item goes - {"x":16.200000000000003,"y":0.02,"z":22.200000000000003}
- ok — the client is told the same place - the host says {"x":16.200000000000003,"y":0.02,"z":22.200000000000003}, the client says {"x":16.200000000000003,"y":0.02,"z":22.200000000000003}
- ok — the host has an objective item - objective-bone-1oo0i5b
- ok — the client has an objective item - objective-bone-1oo0i5b
- ok — the item stands in the same place on both machines - the host says {"x":16.200000000000003,"y":0.02,"z":22.200000000000003}, the client says {"x":16.200000000000003,"y":0.02,"z":22.200000000000003}
- ok — the client is told the night
- ok — the client is told the kind of contract - bone
- ok — the client is told the building and the seed - mansion / 1398763392
- ok — the client is not told the ghost until post_game - null
- ok — the client is told the roster - 2 investigators
- ok — the host can make the contract
- ok — the contract reaches the client
- ok — the client is told where the item goes - the host says {"x":16.200000000000003,"y":0.02,"z":8.2}, the client says {"x":16.200000000000003,"y":0.02,"z":8.2}
- ok — the client has the objective item - objective-bone-11ykbnz
- ok — the item stands in the same place on both machines - the host says {"x":16.200000000000003,"y":0.02,"z":8.2}, the client says {"x":16.200000000000003,"y":0.02,"z":8.2}
- ok — the overlay names the frame rate
- ok — the overlay names the frame time
- ok — the overlay names the JavaScript time
- ok — the overlay names the scene calls
- ok — the overlay names the triangles
- ok — the overlay names the frame calls
- ok — the overlay names the passes
- ok — the overlay names the lights
- ok — the overlay names the shadow casters
- ok — the overlay names the budget
- ok — the overlay names the quality
- ok — the overlay names the render scale
- ok — the scene drew something - 23
- ok — the frame carried a light - 5
- ok — the room publishes the easy tier the lobby chose - easy
- ok — the owner's own state does not reset the tier it chose - easy
- ok — the client plays the easy tier - easy
- ok — the easy tier reaches the equipment: the pill works - the pill restored 40 nerve, the tier forbids medicine: false
- ok — the room publishes the medium tier the lobby chose - medium
- ok — the owner's own state does not reset the tier it chose - medium
- ok — the client plays the medium tier - medium
- ok — the medium tier reaches the equipment: the pill works - the pill restored 30 nerve, the tier forbids medicine: false
- ok — the room publishes the insane tier the lobby chose - insane
- ok — the owner's own state does not reset the tier it chose - insane
- ok — the client plays the insane tier - insane
- ok — the insane tier reaches the equipment: the pill works - the pill restored 21 nerve, the tier forbids medicine: false
- ok — the room publishes the challenge tier the lobby chose - challenge
- ok — the owner's own state does not reset the tier it chose - challenge
- ok — the client plays the challenge tier - challenge
- ok — the challenge tier reaches the equipment: the pill does nothing - the pill restored 0 nerve, the tier forbids medicine: true
- ok — the crucifix is raised - it is held at {"x":1,"y":0,"z":2}
- ok — the crucifix burns down near the ghost - after 386 ticks, 12.9 s of game time
- ok — the host holds the crucifix the client raised - 1 raised crucifix(es)
- ok — the host stops listing a crucifix that burned down - 0 raised crucifix(es) left
- ok — the ghost is no longer held off by it - the protected spots the ghost is given are empty
- ok — the night is paid - 120
- ok — the wallet writes down the nights it has paid for - mansion:medium:bone:wraith:20251216
- ok — the same night is not paid twice after a reload - the second payout was 0
- ok — the wallet comes back with the rest of it - 370 against 370
- ok — the building says which night it was - seed 20251216, map grafton
- ok — the menu building is not the night building - the menu is built from seed 20251214
- ok — the menu names the seed the level layer names - 20251214
- ok — the contract is proved against the building the game builds - the room is Living Room
- ok — the bell is a spatial sound in the world - {"sounds":[{"id":"bellStrike","space":"spatial","gain":0.6,"rate":1,"source":"procedural","duration":1.8,"bus":"sfx"}]}
- ok — the bell is in the school tower, over the entrance - {"x":31,"y":6,"z":14}
- ok — the relay hands out a signature with the id - 78fa736b4d69ffca803d1e89066fb00425e39f74b5cd0242e5bd6b75d185daf0
- ok — two machines, two places - 1b898fb51981 / 1b1a932c07aa
- ok — a machine that presents the signature keeps its place - 1b898fb51981
- ok — the place it holds is the place it held, in the same order - ["1b898fb51981","1b1a932c07aa"]
- ok — the room is not told a machine came back - ["joined"]
- ok — the socket it replaced is closed - readyState 3
- ok — a same-socket re-join still answers joined (session refreshed) - 2 joined replies
- ok — a same-socket re-join does not re-announce the peer - "joined:1b1a932c07aa"
- ok — a chat flood is rate-limited at the relay (<=4 forwarded) - 4 of 10 chats forwarded
- ok — an evidence flood is rate-limited at the relay (<=8 forwarded) - 8 of 12 evidence forwarded
- ok — an act flood is rate-limited at the relay (<=8 forwarded) - 8 of 16 acts forwarded
- ok — a paced act after refill is forwarded by the relay - 1 forwarded after refill
- ok — a machine that cannot sign a place does not get it - c122629e7c38
- ok — a signature is for one room and not another - 5594c97c01c9
- ok — a machine that leaves is announced to the room - "joined:1b1a932c07aa | relay:undefined | relay:undefined | relay:undefined | relay:undefined | relay:undefined | relay:undefined | relay:undefined | relay:undefined | relay:undefined | relay:undefined | relay:undefined | relay:undefined | relay:undefined | relay:undefined | relay:undefined | relay:undefined | relay:undefined | relay:undefined | relay:undefined | relay:undefined | relay:undefined | peer-join:c122629e7c38 | peer-leave:1b898fb51981"
- ok — a socket that never joined holds no place - []
- ok — a masked frame the parser accepts joins the room - ~ {"t":"joined","id":"046567b42f4b","token":"58e059b225373dd8e83aa663acc8657e5e04f6bd4743d994b269e4eb7180f825","room":
- ok — a frame that declares more than 64 KiB closes the socket - closed: true, close frame: true
- ok — an unmasked client frame closes the socket - closed: true, close frame: true
- ok — a fragmented data frame closes the socket - closed: true, close frame: true
- ok — slow consumer joined and was named - id=e44fd2a630f6
- ok — paced under-bound traffic forwards and evicts nobody - smallSeen=20 evicted=false
- ok — relay evicts the slow consumer once its backlog passes the bound - flooded=60 healthyId=62e250c19eb8 log=[relay] dropping e44fd2a630f6: its backlog is full
- ok — the flooder is still connected after the eviction - readyState=1
- ok — the evicted socket is closed by the relay - closed=true
- ok — the healthy peer keeps receiving after the eviction - relay frames 80 -> 81
- ok — the healthy peer was never evicted itself
- ok — pong drive: healthy peer joined - id=a29a3f7177e2
- ok — pong drive: flooder joined and was named - id=60d95776a419
- ok — room flows normally before the ping flood
- ok — pong flood evicts the flooder (room told) - pings=2740000 bytesOfPongQueue>262144 after kernel absorption
- ok — the pong-branch eviction log line is present - [relay] dropping 60d95776a419: its backlog is full
- ok — the healthy peer was never evicted by the ping flood - readyState=1

**What this inspector proves:** 102 assertions about its subsystem in a node environment. **What it cannot prove:** anything a player sees, hears or touches. This is the proof machine at full strength — and it is the reason the team can be genuinely surprised by a screenshot.

### inspect-rules.ts — 53 ok, 0 FAIL, exit 0

Log lines: 61. Assertions in this inspector: 53.

- ok — the Poltergeist always throws
- ok — the Poltergeist throws several objects at once — 3 at a time
- ok — the Poltergeist drains sanity with every throw
- ok — the Twins do not always throw
- ok — the Twins alternate between a slow and a fast attack
- ok — the Spirit resists smudging — 30x
- ok — the Wraith walks over salt
- ok — the Revenant changes speed when it detects a player
- ok — the Deogen slows right down on top of its victim
- ok — the Poltergeist throws through the hunt — 3 throws
- ok — the Poltergeist throws several objects at once — 3 different objects
- ok — the Poltergeist throws more often than the others — 3 against 1
- ok — the ghost makes footsteps — 59 steps
- ok — the Spirit resists smudging longer than the others — 180.0s against 3.3s
- ok — the Spirit is held off by incense for 180 seconds — 180.0s
- ok — the Aswang tops out at 2.53 m/s after 8.7 seconds of being watched
- ok — the Aswang hunts with no grace period
- ok — the Dayan keeps 2.25 m/s and drops to 1.2 when its victim stands still
- ok — the Deildegast slows by a tenth for every prop the team moves
- ok — the Demon can rarely start a hunt at any sanity
- ok — the Gallu rages with the tools and walks over salt while it does
- ok — the Goryo is only seen through a camera, and only when its room is empty
- ok — the Hantu is slow in a warm room and quick below freezing
- ok — the Hantu never lights a fire
- ok — the Jinn takes a quarter of a player nerve at a time
- ok — the Kormos hunts at 70 percent while somebody is sprinting
- ok — the Mare never lights a light and works the lights more often
- ok — the Moroi curses the investigator who asked it a question
- ok — the Myling is heard within twelve metres and makes its noises more often
- ok — the Obake wipes the prints and leaves a pattern of its own
- ok — the Obambo hunts shorter while it is aggressive
- ok — the Oni never performs the airball and is more active nearby
- ok — the Onryo never lights a fire
- ok — the Phantom vanishes when filmed and is hard to see in a hunt
- ok — the Raiju hunts at 65 percent with the gear out and never turns the power off
- ok — the Revenant is slow until it finds somebody
- ok — the Shade will not hunt or work the world over with somebody in its room
- ok — the Mimic copies other ghosts and shows ghost orbs that are not there
- ok — the Wraith is silent and steps over salt
- ok — the Yokai comes for a room that is being talked in
- ok — the Yurei slams the doors
- ok — the Banshee sings more often than the rest
- ok — a salt pile holds a ghost down — 31.4m against 38.8m
- ok — the Wraith walks over salt — 40.4m against 40.4m
- ok — every ghost is possible before a reading — 30 of 30
- ok — one reading narrows the field — 13 of 30 remain
- ok — two readings leave some ghosts possible — 4 of 30 remain
- ok — every ghost is still possible with its own readings — 30 of 30
- ok — a ghost is named by its own readings unless another shares them — 27 named, 3 sharing their readings with another ghost
- ok — a reading the ghost does not have rules it out — 1 of 30 remain
- ok — the board can say what to look for next — dots, emf5, freezing
- ok — a reading taken twice is counted and is not greyed out — reliable: [uv] unreliable: []
- ok — a reading that only ever lied is left out of the ruling

**What this inspector proves:** 53 assertions about its subsystem in a node environment. **What it cannot prove:** anything a player sees, hears or touches. This is the proof machine at full strength — and it is the reason the team can be genuinely surprised by a screenshot.

### inspect-sanity.ts — 0 ok, 0 FAIL, exit 0

Log lines: 42. Assertions in this inspector: 0.

**What this inspector proves:** 0 assertions about its subsystem in a node environment. **What it cannot prove:** anything a player sees, hears or touches. This is the proof machine at full strength — and it is the reason the team can be genuinely surprised by a screenshot.

### inspect-sounds.ts — 0 ok, 0 FAIL, exit 0

Log lines: 101. Assertions in this inspector: 0.

**What this inspector proves:** 0 assertions about its subsystem in a node environment. **What it cannot prove:** anything a player sees, hears or touches. This is the proof machine at full strength — and it is the reason the team can be genuinely surprised by a screenshot.

### inspect-text.ts — 56 ok, 0 FAIL, exit 0

Log lines: 677. Assertions in this inspector: 56.

- ok — every ghost in the roster has a line of lore
- ok — there is no lore for a ghost that is not in the roster
- ok — the lore and the roster are the same set of ghosts - 30 lines for 30 ghosts
- ok — no line of lore is empty
- ok — no line of lore is a placeholder
- ok — no line of lore claims a mechanic the code does not have
- ok — every ghost the lore describes plays by a rule the engine knows
- ok — no description states a percent-sanity hunt without the patience clause
- ok — the thermometer copy states the real freezing threshold - Reads the ambient room temperature. A reading of 8.5 C / 47 F or lower is Freezing Temperatures evidence.
- ok — the smudge copy states the easy-tier burn and blindness - The real game Incense. One stick, one burn: it burns for 80 s on an easy contract and less on a harder tier, blinds a hunting ghost for 8 s and stops the ghost hunting for the burn duration.
- ok — the spirit box copy claims no darkness gate - Ask yes/no questions of the ghost. A spoken reply is identifying evidence.
- ok — no line of lore states a percent-sanity hunt without the patience clause
- ok — the text layer has keys - 468 keys
- ok — every key reads as a path
- ok — every key belongs to an area the table knows - common, loading, menu, pause, map, howto, lobby, hud, journal, shop, results, evidence, tools, toast, career, reward, objective, tier
- ok — the text layer has no duplicate keys
- ok — every key in the table was read out of a source file - 468 keys in the sources, 468 in the table
- ok — the interface source is there to be read
- ok — every key the interface asks for is in the text layer
- ok — no English is left lying around in the interface
- ok — every key the game asks for is in the text layer
- ok — the page shell is there to be read
- ok — the page shell spells out no sentence the text layer owns
- ok — every word the page shell keeps is one the interface never writes
- ok — the interface overwrites every element it owns, and the shell is empty there
- ok — every word the interface writes is in the text layer
- ok — every element the interface writes to is in the page shell
- ok — the how-to panel is drawn from the text layer, so the shell keeps no words in it
- ok — the career asks the text layer for its sentences - 23 keys
- ok — every key the career asks for is in the text layer
- ok — the payout statement comes from the text layer - reward.statement.abandoned, reward.statement.lost, reward.statement.paid
- ok — every key the payout asks for is in the text layer
- ok — the text layer is a leaf: it imports nothing from the game
- ok — the career headline is the text layer's sentence - 1 contract. 1 night ended with the team walking back to the truck, and you have 1 ghost named.
- ok — the career headline carries the numbers of the record - 1 contract. 1 night ended with the team walking back to the truck, and you have 1 ghost named.
- ok — the career journal is one line per contract - 1 lines
- ok — the career journal carries the numbers of the night - At Brownstone High School, You named the Aswang. You got out with 2 of 3. $312. It took 4m 12s.
- ok — the payout statement is the text layer's sentence and the total - Each survivor was paid $300.
- ok — a night that was lost says so in the text layer - The contract was lost. It paid nothing.
- ok — a night that was abandoned says so in the text layer - The contract was abandoned. It paid nothing.
- ok — no results/reward string speaks pot-split
- ok — the total label says whose total it is - A survivor’s total
- ok — the paid statement says the amount belongs to a survivor - Each survivor was paid ${amount}.
- ok — no shop/lobby/menu string promises refill or a split payout
- ok — only the host reads the lore - D:\Sarthak\Coding\My Codes\Vibe-coding\umbra\umbra-codebase\src\main.ts
- ok — the host reads the lore - at character 189003
- ok — the lore is read only in the function that ends the contract - finishMatch
- ok — the contract is over before the lore is read - the phase changes at 186776, the lore is read at 189003
- ok — the report is shown once, at the end of the contract - 1 calls
- ok — the board and the journal never read the lore
- ok — the room never publishes the lore
- ok — the ghost id is published only in post_game - gated on post_game
- ok — snapshot frames never carry the roster id - the id is stripped at the wire boundary
- ok — a card is greyed out exactly when the ruling will not count it - 24 combinations checked, 0 disagreements
- ok — a reading that one investigator got and another did not is still a reading - the board counts it and the ruling counts it
- ok — a reading every investigator got wrong is not a reading - the board greys it out and the ruling leaves it out

**What this inspector proves:** 56 assertions about its subsystem in a node environment. **What it cannot prove:** anything a player sees, hears or touches. This is the proof machine at full strength — and it is the reason the team can be genuinely surprised by a screenshot.

### inspect-tier.ts — 133 ok, 0 FAIL, exit 0

Log lines: 182. Assertions in this inspector: 133.

- ok — the easy tier carries the numbers the table promises - events 0.6, drain 0.7, mislead 0, decay 0.75
- ok — the medium tier carries the numbers the table promises - events 1, drain 1, mislead 0.05, decay 1
- ok — the insane tier carries the numbers the table promises - events 1.4, drain 1.35, mislead 0.2, decay 1.4
- ok — the challenge tier carries the numbers the table promises - events 1.8, drain 1.7, mislead 0.3, decay 1.8
- ok — the easy tier is the forgiving one - decay 0.75
- ok — the insane tier lies and burns the gear - mislead 0.2, decay 1.4
- ok — the challenge tier forbids the medicine and never stops hunting
- ok — the medium tier is the reference the others are measured against
- ok — every tier that hunts sooner says so in its description
- ok — every mechanical claim in the tier descriptions matches the profile
- ok — the easy tier cannot lie
- ok — the medium tier cannot lie
- ok — the insane tier cannot lie
- ok — the challenge tier cannot lie
- ok — every tier field is read by the layer that owns it
- ok — the wiring table covers every field of the tier
- ok — the ghost works the world over faster on a harder tier - 5.56 s between events
- ok — the ghost bleeds nerve faster on a harder tier - 2.70 a second
- ok — a reading lies on the tiers that lie and on no other
- ok — a consumable lasts shorter on a harder tier - 100 s for a candle
- ok — the ghost bleeds the team faster on a harder tier - 0.80 a second on medium, 1.08 on insane and 1.36 on challenge
- ok — challenge is written down as six changes - full-kit, no-medicine, permadeath, permanent-hunt, harsher-night, the-payout
- ok — challenge changes full-kit - startLoadout, fullLoadout
- ok — challenge changes no-medicine - noMedication
- ok — challenge changes permadeath - permadeath
- ok — challenge changes permanent-hunt - permanentHunt, huntFrequency
- ok — challenge changes harsher-night - aggression, ghostSpeed, huntFrequency, huntThresholdBonus, sanityDrain, eventFrequency, evidenceMislead, itemDecay
- ok — challenge changes the-payout - reward, survivalBonus
- ok — the challenge kit is the whole roster minus the sanity pills - 12 tools
- ok — the full loadout flag is computed from the kit that is handed out
- ok — a tier that forbids the medicine does not hand out a pill
- ok — the challenge ghost never rests and comes as often as it can
- ok — challenge pays more than every other tier - $674 against $482
- ok — a harder tier burns the candle down faster - 180 s against 100 s
- ok — a harder tier burns the smudge down faster - 60 s against 33 s
- ok — a harder tier wears the salt down faster - 3 passes of the ghost against 2
- ok — the medicine does less on a harder tier - 30 against 21
- ok — a tier that forbids the medicine restores nothing and says so - The medication does nothing on this tier
- ok — without a tier the base game is unchanged - candle 180 s, smudge 60 s, pill 30
- ok — a tier that lies produces an unreliable reading - The temperature dropped to -2°C
- ok — the roll comes from the context, not from chance - Temperature 18°C
- ok — without a tier no reading lies
- ok — every lie is a reading the same tool could really give
- ok — an unreliable reading never rules the true ghost out - Demon is still one of 1 candidates
- ok — the reliable readings still narrow the field - 1 of 30 remain
- ok — an unreliable reading does not narrow the field at all - 13 candidates before and after the lie
- ok — the same reading would have ruled the ghost out if it were reliable - the lie points at emf5
- ok — no unreliable reading rules any ghost out of the roster - 174 ghost and reading pairs checked, 0 ruled out
- ok — a lie does not move the progress bar - 1.000 with and without the lie
- ok — a lie does not change the hints - smudge
- ok — a board with nothing but a lie is still empty of rulings
- ok — the board never names a ghost the readings rule out - 174 contradictory boards checked, 0 named wrongly
- ok — the board names a ghost as soon as one is left - 27 of 30 ghosts named by their own readings
- ok — the board always has something to look for next - 3 boards still open, 0 of them with nothing to suggest
- ok — the first reading it suggests is one that narrows the field - 0 boards suggested a reading that rules nobody out
- ok — the hint rules out the most ghosts of anything on offer - dots rules out 3 of 4
- ok — the challenge kit is the whole roster minus the sanity pills - 12 tools
- ok — granting the kit puts the tools in the wallet
- ok — granting the kit costs nothing - 250 dollars left
- ok — granting the kit refuses nothing
- ok — the wallet owns the whole roster minus the pills - 12 tools in the wallet
- ok — the wallet owns the kit and nothing else - 12 tools in the wallet
- ok — the kit survives a reload - 12 tools come back with the counts they had
- ok — the wallet after a reload owns the roster minus the pills and nothing else - 12 tools in the restored wallet
- ok — the wallet takes the kit from the tier table itself - 12 tools
- ok — the tier table and the wallet agree about the kit
- ok — every tool a tier hands out survives a reload - 12 tools
- ok — a thing that is not a tool is refused, and the refusal is said out loud - not-a-tool
- ok — granting a tool already at its carry limit refuses nothing and adds nothing - salt owned 3, refused:
- ok — enterMatch surfaces starter-kit refusals instead of discarding them - enterMatch grant sites in main.ts
- ok — enterMatch surfaces tier-kit refusals instead of discarding them - enterMatch tier grant in main.ts
- ok — enterMatch toasts kit refusals where the player can see them - toast.kitRefused at both grant sites in main.ts
- ok — grantTierKit is deleted: grantKit is the single grant path - grantTierKit symbol in economy/main sources
- ok — a refusal inside a tier kit propagates through the single path - not-a-tool
- ok — buy and upgrade refuse on insufficient cash, wallet unchanged - buy false, upgrade false
- ok — buy refuses at the carry limit - salt owned 3
- ok — upgrade refuses at max rank - salt rank 5
- ok — shop callbacks toast the refusal reason on a failed buy/upgrade - showShop callbacks in main.ts
- ok — the published total is the sum of the shares - 3900 paid out over the party
- ok — a living investigator takes the whole award, whatever the party - 1000 each
- ok — a dead investigator loses only the survival component - 900 against 1000
- ok — an investigator outside the split is paid nothing
- ok — the wallet takes its own share and nobody else is - 1000 dollars
- ok — the same contract cannot be paid twice - 1000 after a second payout of the same night
- ok — the next contract is paid - 2000 after the second night
- ok — a wallet that has bought nothing has nothing to throw - 0 salt and 0 smudge
- ok — buying salt raises the salt the player has - 2 uses for $15
- ok — buying smudge raises the smudge the player has - 1 uses for $15
- ok — the purchase costs the price on the shelf - $220 left
- ok — what the player has is what they can throw - 2 pours out of 2 uses
- ok — a throw the player has not paid for is refused
- ok — the uses come back with the wallet - 1 uses of smudge after the reload
- ok — the truck hands the kit out and refuses nothing
- ok — the truck hands the kit to the wallet and not only to the hand - 10 tools in the wallet
- ok — the salt the truck hands out comes with the uses its container promises - 2 uses of salt
- ok — salt the truck handed out can be thrown away - 0 uses left
- ok — a second truck grant does not refill thrown salt - 0 uses, salt 1, crucifix 1
- ok — the uses the truck handed out survive a reload - 0 uses of salt
- ok — the challenge kit hands the salt over with its uses as well - 2 salt and 1 smudge
- ok — the relic pays the bone multiplier (1.45x), not the 1.2x group - relic $419, bone $419, photo $353
- ok — the easy tier pays for the night it took, per investigator - $209 gross, $47.50 consumables, net $161.50 - catalogue in 31 such nights (expected 31)
- ok — the medium tier pays for the night it took, per investigator - $300 gross, $47.50 consumables, net $252.50 - catalogue in 20 such nights (expected 20)
- ok — the insane tier pays for the night it took, per investigator - $482 gross, $47.50 consumables, net $434.50 - catalogue in 12 such nights (expected 12)
- ok — the challenge tier pays for the night it took, per investigator - $674 gross, $37.50 consumables, net $636.50 - catalogue in 8 such nights (expected 8)
- ok — a night that was won pays what the model says - $300
- ok — a night that was lost pays nothing at all - The contract was lost. It paid nothing.
- ok — a night that was abandoned pays nothing at all - The contract was abandoned. It paid nothing.
- ok — the breakdown of a night that paid nothing is all zeros
- ok — the challenge survival bonus is half the base award per investigator - $120 of a $240 base award
- ok — the challenge survival bonus is paid by the same model as the rest - $674 in all
- ok — the breakdown survival component does not scale with survivors standing - $120 at 4 standing against $120 at 2
- ok — the host builds its payout from the outcome model
- ok — the host publishes nothing for a night that was not won
- ok — the survival bonus is paid by the rules layer and nowhere else
- ok — the shop and the equipment agree about the upgrades
- ok — buying a level changes a number the tool reads
- ok — a better EMF reader reaches level five from further away - level 4 against level 5 at 3 m
- ok — a better spirit box answers from further away - at 5.5 m the level 0 box is silent and the level 3 box answers
- ok — a better thermometer freezes from further away - at 4 m the level 0 thermometer is warm and the level 3 one is not
- ok — a better UV light finds the ghost from further away - at 1.1 m the level 0 light finds nothing and the level 3 one does
- ok — a better projector resolves a weaker silhouette - the level 3 projector sees a silhouette the level 0 one misses
- ok — a better camera frames the ghost from further away - at 12 m the level 0 camera misses and the level 3 one does not
- ok — more salt covers more floor - 1.20 m against 1.56 m
- ok — a better crucifix protects further - 4.0 m against 5.5 m
- ok — more medicine restores more nerve - 30 against 45
- ok — a better book picks the writing up more easily - the level 3 book reads a faint scratch the level 0 one misses
- ok — a better smudge burns longer and drives the ghost further out - 60 s / 3.00 m against 96 s / 3.75 m
- ok — a better candle burns longer - 180 s against 240 s
- ok — a camera that cannot film reports nothing - Nothing in frame
- ok — the camera never puts the projector evidence on the board
- ok — the camera reports the ghost orb when the orb is on the feed - A ghost orb on the camera feed
- ok — a level 3 spirit box answers from further away than a level 0 one - at 5.5 m the level 0 box is silent and the level 3 box answers
- ok — a level 3 thermometer freezes from further away than a level 0 one - at 4 m the level 0 thermometer is warm and the level 3 one is not

**What this inspector proves:** 133 assertions about its subsystem in a node environment. **What it cannot prove:** anything a player sees, hears or touches. This is the proof machine at full strength — and it is the reason the team can be genuinely surprised by a screenshot.

### inspect-ui.ts — 15 ok, 0 FAIL, exit 0

Log lines: 28. Assertions in this inspector: 15.

- ok — every button in the page has an id - 27 buttons
- ok — every id the interface reads is in the page - 38 ids
- ok — every id the interface binds is in the page - 27 ids
- ok — every button in the page is bound by the interface - 27 buttons
- ok — every screen the interface shows is in the page - 13 screens
- ok — points are assigned to the floor they stand on - y=1 -> 0, y=2.5 -> 0, y=3.4 -> 1
- ok — the ghost mark freezes at the last seen spot inside the window - mark pos is the sighting pos
- ok — the ghost mark goes stale after the recency window - past the window, and with no sighting at all
- ok — every multi-floor building carries its stairs for the plan - tanglewood: 2f/1s; grafton: 3f/2s; brownstone: 2f/1s; prison: 2f/1s; bleasdale: 3f/2s; maple_lodge: 3f/2s; sunny_meadows: 2f/1s; point_hope: 3f/2s
- ok — the results body lays out in two columns with full-width lead and verdict - index.html #results-body
- ok — short screens compact the report rows - index.html max-height media block
- ok — panels are height-bounded by the viewport - index.html .panel
- ok — a panel with no scroll body scrolls as a whole - index.html panel fallback
- ok — the journal body is height-bounded and scrolls inside it - index.html #journal-body
- ok — the map canvas is sized from the viewport height - index.html #map-canvas

**What this inspector proves:** 15 assertions about its subsystem in a node environment. **What it cannot prove:** anything a player sees, hears or touches. This is the proof machine at full strength — and it is the reason the team can be genuinely surprised by a screenshot.

### inspect-voice.ts — 35 ok, 0 FAIL, exit 0

Log lines: 47. Assertions in this inspector: 35.

- ok — voice chat reports itself supported
- ok — enable() asks for the microphone
- ok — enable() is still waiting on the prompt
- ok — disable() leaves voice disabled
- ok — the microphone is handed straight back - stop() x1
- ok — the late track is never installed
- ok — the late track is left as the browser gave it
- ok — nothing was published
- ok — a second enable() while the first is pending asks for no second microphone - getUserMedia x1
- ok — both callers resolve
- ok — the microphone is published once
- ok — enable() on an active channel asks for nothing
- ok — disable() withdraws the published stream
- ok — the mesh opened one peer connection
- ok — the local track was added to it
- ok — the first offer went out - offers=1
- ok — a retry is armed
- ok — re-offers stop at MAX_OFFER_RETRIES - offers=11 (1 offer + 10 retries)
- ok — the retry chain did not run away - fired=10
- ok — no retry timer is left armed
- ok — the offer was built once and re-sent
- ok — every offer went to the peer
- ok — dispose() closes the peer connection
- ok — a peer that signals it is talking is reported talking
- ok — the peer is on the roster
- ok — onPeerLeave fires with the peer id - talking:peer-x:true talking:peer-x:false leave:peer-x
- ok — the entry is still readable inside onPeerLeave
- ok — the talking state is cleared before the leave - talking:peer-x:true talking:peer-x:false leave:peer-x
- ok — the peer is gone afterwards
- ok — link-fail: one peer connection was opened - pcs=1
- ok — a connected link surfaces nothing
- ok — connectionstate failed surfaces once with the peer id - bbb:connection-failed
- ok — the failed link is closed on leave
- ok — a re-joined peer that fails again surfaces again - bbb:connection-failed bbb:connection-failed
- ok — exhausted offers surface once as offer-unanswered - bbb:connection-failed bbb:connection-failed ccc:offer-unanswered

**What this inspector proves:** 35 assertions about its subsystem in a node environment. **What it cannot prove:** anything a player sees, hears or touches. This is the proof machine at full strength — and it is the reason the team can be genuinely surprised by a screenshot.

Total across the 31 inspectors: 1917 ok, 0 FAIL. All green. The
same tree that passes all of this ships a storefront where the ghost is a grey
slug (or absent entirely), the torch is a disc, the darkness is lit, the payout
is zero, the sound catalogue is unplayed, and the floor plan is rectangles on
graph paper. The proof machine is not lying; it is answering a different
question than the one the goal asks.

— End of Volume 5.

# VOLUME 6 — THE REFERENCE AUDIT (MECHANICS.MD AGAINST THE PRODUCT)

docs/reference/mechanics.md is the project's research: 618 lines, 28 numbered
sources (wiki pages fetched through the MediaWiki API, IGN, Steam guides), the
30-ghost roster, 14 evidence types, 13 tools with prices, tier tables, reward
math, room vocabulary, the frame budget — and a section 15 called "Unverified
and deliberate deviations". This volume audits the reference against the
product, and the product against its own reference.

## What the reference is, and how good it is

The mechanics reference is genuinely excellent research: it cites 28 sources,
transcribes the wiki's per-ghost evidence matrices, lists which items are real
game behaviour and which are project-specific ("flagged here as
project-specific rather than real"), and separates "real" from "Umbra's own".
It is the best-produced document in the repository, and nobody who plays the
game will ever read a word of it. The tragedy of the project in one sentence:
its research is more finished than its game.

## Deliberate deviations — the reference's own confessions

Section 15 lists 10 places where Umbra's rules deliberately differ from the
reference game. The design spec (Volume 5) promised "Mechanics are replicated
faithfully". Read the ten deviations and notice: several are not design
choices, they are features the engine could not support, retro-fitted as
"project-specific".

### 1. Roster size

**The reference says:** The brief said 22 ghosts and listed two that do not exist (Raksha, Gul) while omitting five real ones. The live game has 30; Umbra implements all 30.

**And what it means:** The roster is data-accurate and its rendering is 30 names on one slug. Fixing the roster to match the wiki was the easy half; making thirty ghosts distinct in the frame was the half nobody staffed.

### 2. Hantu stealing salt

**The reference says:** The real game: no ghost relocates salt piles. "stealsSalt is set on the Hantu because the project brief asks for it, and it is flagged here as project-specific rather than real."

**And what it means:** A rule that exists because a brief said so, against the reference — and the player cannot see salt be stolen anyway (no salt scene in any capture). Fidelity was traded to satisfy a prompt.

### 3. Myling mimicking voices

**The reference says:** The wiki documents the Myling as very vocal and quiet while hunting; "voice imitation is community lore. mimicsVoice is set on the Myling per the brief."

**And what it means:** Another brief-driven deviation. The Myling also had the real bug last CI run (VAL-044): the voice range broke host-side on the stripped id. Its flavour was kept; its sound was not.

### 4. Invisible to camera

**The reference says:** The brief attributed it to the Wraith; the real rule belongs to the Phantom (vanishes five seconds after being filmed). The Wraith gets the real teleports flag; no "invisibleToCamera" flag exists.

**And what it means:** Paperwork corrected in a table. In the game, the ghost's whole manifestation is simpler than the live game's (HANDOFF.md Known gaps) — the Phantom would vanish from a picture nobody can take.

### 5. Demon flickering lights

**The reference says:** Light flicker is generic in the real game; the Demon is documented for incense, crucifix range and hunting at any sanity. "light evidence is therefore on the Mare, the Jinn and the Raiju."

**And what it means:** The table was corrected. Whether the Demon's other identities — incense short, crucifix 1.5× range — are visible in play is not shown in any capture.

### 6. Deogen and crucifixes

**The reference says:** The real game: crucifixes never stop a hunt once started, even for the Demon (S27). "Umbra is not the real game here: a raised crucifix holds a hunting ghost off inside its radius and burns down."

**And what it means:** Here the reference was knowingly overruled: the clone's central defensive mechanic does not exist in the reference game. Then the clone's own remote crucifix failed its CI for five runs (AC-008). A deliberate deviation from the real rules that does not reliably work in the clone is not a design decision; it is a second source of bugs.

### 7. The Twins as two entities

**The reference says:** The wiki: modelled as one ghost that mimics the other; no decoy twin. "Umbra models one entity with the slow/fast alternation."

**And what it means:** Faithful to the wiki. The Twin concept survives as data; as a shape it is the same slug at two speeds.

### 8. Yokai draining sanity at range

**The reference says:** Not real; the Yokai hears players within a short radius and hunts at 80% while they talk. Listed as a deviation.

**And what it means:** The doc knows better than its own code (or the code was later fixed — STATE.md shows a Yokai fix wave for the 8 m self-abort). Either way, the reference was written knowing code would not match.

### 9. Extra evidence rows

**The reference says:** Fingerprints, footprints, flame, salt, light flicker, smudge burn, voodoo doll are real observations; the real game does not use them to identify ghosts. "Umbra records them as optional tells, except where the Mimic's fake orb makes a tell load-bearing."

**And what it means:** Seven non-identifying evidence rows (shot 10 shows all 14 cells) dilute the deduction the reference makes sharp. The board asks the player to tick 14 boxes to do a 7-box job — and three of the 14 are needed only to separate a Mimic the reference game lets you spot another way.

### 10. Batteries

**The reference says:** Only flashlight and video camera run on batteries in the real game; Umbra keeps that split.

**And what it means:** One line that is faithfully implemented. The torch battery is in the HUD ("99 s left"); the camera battery (300 s) is not visible in any shot; the camera shutter sound is the one the last run did not hear.

## Reference vs shop (shot 03, run 50683559856)

The mechanics doc lists 13 tools with prices: flashlight $30, EMF $45, spirit
box $50, thermometer $30, salt $15, UV $35, camera $50, DOTS $65, candle
$15, crucifix $30, smudge $15, pills $20, book $40. The shop screenshot shows
on its first screen: flashlight $30, EMF $45, spirit box $50, thermometer $30,
salt $15, UV $35, camera $50, DOTS $65, candle $15 — nine cards, three of
them cut off by the panel. The four not visible: crucifix, smudge, pills, book.
The reference says crucifix $30; the HANDOFF says "the truck hands out a
crucifix" (granted, not bought). Which is it? The doc prices a tool the product
gives away; the shop's 9-card grid hides the other four behind a scroll that
the screenshot does not show. A player looking at shot 03 cannot buy a
crucifix, a smudge, pills or a book — the only four tools the first screen does
not show.

## The standard kit — doc vs pause screen (shots 05, 04)

- mechanics.md: "An investigator starts a contract with nine tools in hand: the torch, the EMF reader, the spirit box, the thermometer, the salt, the UV light, the camera, the D.O.T.S. projector and the ghost writing book (DEFAULT_LOADOUT)." The truck hands out a crucifix as well.
- The pause screen (shot 05) lists ten entries: 1 FL Flashlight, 2 EM EMF Reader, 3 SB Spirit Box, 4 TC Thermometer, 5 SA Salt, 6 UV UV Light, 7 VC Video Camera, 8 DT D.O.T.S. Projector, 9 GB Ghost Writing Book, 0 CR Crucifix.
- The HUD (shot 04): ten tiles in a 5×2 bottom grid, the second row holding only the CR tile. The toolbelt is a 9+1 layout: nine named, one afterthought.
- core-systems.spec:89 failed at 27473ff because the selection would not leave "crucifix" — the granted tool, the one the reference doc prices at $30, the one that holds the ghost. The tool the doc and the HUD can't agree on is the one the test could not unselect.

The reference is accurate; the product is not the reference's product. The
documents are the best thing this project makes: the research cites 28
sources, the handoff confesses its gaps, the state file keeps its scars. None
of that is in the frame. Volumes 1–6 are the same verdict six ways: the
library is real, the horror is missing.

## The final scoreboard

| Volume | Subject                                    | Verdict                                                                                                     |
| ------ | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| 1      | The twelve pictures, first CI set          | Face below bar on every dimension that matters to a player                                                  |
| 2      | CI run 50683559856 + twelve fresh pictures | 4 validators red; 22 ACs unfresh; ghost shot empty; payout $0; some surface progress (textures, Identify)   |
| 3      | Code census + audio truth                  | 54,300 lines disciplined code; 81 recordings on disk, 0 heard; main.ts 5,754 lines                          |
| 4      | 51 rooms, 468 text keys, scars, CI ledger  | 3 room types photographed; write-up competent and bloodless; 8 recorded runs, 0 green                       |
| 5      | Design spec + 1,917 inspector proofs       | All spec promises unmet where a player feels them; proof machine green on a game that fails its screenshots |
| 6      | Reference audit                            | Research excellent, fidelity knowingly deviated, docs disagree with their own shop                          |

Final standing against the goal in AGENTS.md (the #1 browser horror game,
AAA quality, roughly $1,000/month, $0 spend, Intel HD 4000 laptops): the
project is a very well-engineered machine for making a horror game, pointed
slightly away from making one. The fastest route is not another validator. It
is: show the ghost, darken the dark, play the recordings, pay the player,
dress the rooms, get two humans into one house, and take the photograph that
makes a stranger want to be there. Seven things, each a picture. Until one of
them appears in the CI gallery, every volume of this critique ends the same
way: the machine is real, the game is not there yet, and the queue does not
end here.

— End of Volume 6.

## Standing method (for Volume 7 onward)

- Every volume cites the run id, the artifact, or the file and line it read. No claim without an observation.
- Judge the pushed tip, not the working tree; note the tree only as forecast.
- Credit paid where a picture improves (Volume 2 credited the textures, the Identify button, the visible avatars).
- Re-read the screenshots first: if the picture changes, rewrite the verdict; do not carry an old sentence forward.
- A finding is closed only by a new capture or a green gate at the tip — never by a comment, a commit message, or a plan.

# VOLUME 7 — THE ASSET LEDGER (WHAT SHIPS, WHAT IS PROMISED, WHAT IS "MODELS/ EMPTY")

docs/reference/assets.md and public/assets/CREDITS.md are the asset
catalogue and the licence ledger. Read together they tell a cleaner story than
any game in the genre needs and a sadder one than the goal asks for.

## The ledger in numbers

- 16 texture sets catalogued, 4 HDRIs, 81 recorded sounds, 10 named missing (all audio).
- The repository holds 20 built texture sets — 19 procedural (gen-textures.mjs) plus the ambientCG wood floor (the only downloaded texture in the tree).
- The full pull (about 120 MB) runs in CI only; "a missing file is a silent no-op".
- public/assets/models/ — "empty - no third-party models are used".
- public/assets/CREDITS.md lists exactly one texture (Wood Floor 040) and two audio files (footsteps_grass, footsteps_gravel) as actually shipped with provenance; everything else shipped is procedural.

"models/ empty - no third-party models are used" is the single most
informative line in the asset docs. A horror game with a monster in it has no
models: no ghost (the slug is built from primitives in code, 1,213 vertices),
no investigator body (the blue capsule with a ball head is a placeholder made
of shapes), no hands, no equipment viewmodels, no furniture models (props.ts
builds 3,764 lines of primitives), no van. Every object the player can see is
either a generated rectangle or a procedural primitive. The asset pipeline is
real; the assets are mostly absent from the screen.

## The 10 missing sounds, and the substitutes that will never be heard

CREDITS.md lists each missing sound with a substitute and a procedural
fallback. Because the engine is procedural-first (recordedFilesPlayedByTheGame:
false), the procedural fallback is what a player would hear — if a capture had
sound. The substitutes are an alternative universe of audio that exists only in
the ledger.

### footsteps_wood

**Why missing:** "mixkit publishes no wood-floor footstep recording (all 35 footstep-tagged assets inspected)"

**The ledger's answer:** substitute: footsteps_carpet (a mattress loop) pitched down + floorboard_creak_haunted. fallback: bandpass noise 180 Hz Q1.4 + 90 Hz body. **What the player hears:** the procedural fallback, because no recorded file is played, and this document has never been able to hear the capture.

### footsteps_tile

**Why missing:** "No ceramic-tile footstep recording available on mixkit."

**The ledger's answer:** substitute: footsteps_concrete (tunnel) shifted ~1.5 semitones. fallback: bright noise transient with 2.5 kHz click. **What the player hears:** the procedural fallback, because no recorded file is played, and this document has never been able to hear the capture.

### footsteps_carpet_exact

**Why missing:** "No carpet footstep recording; mixkit only has a mattress loop."

**The ledger's answer:** substitute: footsteps_carpet. fallback: heavily low-passed noise scuff. **What the player hears:** the procedural fallback, because no recorded file is played, and this document has never been able to hear the capture.

### footsteps_gravel_exact

**Why missing:** "No gravel footstep recording; mixkit only has a stones loop."

**The ledger's answer:** substitute: footsteps_gravel. fallback: dense granular noise, 8 grains per step. **What the player hears:** the procedural fallback, because no recorded file is played, and this document has never been able to hear the capture.

### whisper

**Why missing:** "mixkit has no whisper asset (searched whisper, murmur, mutter, spoken, talking)."

**The ledger's answer:** substitute: radio_broken heavily band-passed and gated. fallback: narrow bandpass noise 1.2–2.6 kHz with formant envelopes. **What the player hears:** the procedural fallback, because no recorded file is played, and this document has never been able to hear the capture.

### chair_scrape

**Why missing:** "No chair, seat or furniture-drag asset exists in the mixkit catalogue."

**The ledger's answer:** substitute: wood_hit time-reversed. fallback: band-passed noise with a 0.35 s ramp plus a creak oscillator. **What the player hears:** the procedural fallback, because no recorded file is played, and this document has never been able to hear the capture.

### object_throw

**Why missing:** no matching mixkit asset

**The ledger's answer:** fallback: procedurally synthesised whoosh/thud. **What the player hears:** the procedural fallback, because no recorded file is played, and this document has never been able to hear the capture.

### ball_rolling

**Why missing:** no matching mixkit asset

**The ledger's answer:** fallback: synthesised rolling. **What the player hears:** the procedural fallback, because no recorded file is played, and this document has never been able to hear the capture.

### house_settling

**Why missing:** no matching mixkit asset

**The ledger's answer:** fallback: synthesised ambience. **What the player hears:** the procedural fallback, because no recorded file is played, and this document has never been able to hear the capture.

### body_fall

**Why missing:** no matching mixkit asset

**The ledger's answer:** fallback: synthesised impact. **What the player hears:** the procedural fallback, because no recorded file is played, and this document has never been able to hear the capture.

The ledger is honest, meticulous and useless to the player: ten sounds the
project knows it cannot source, substituted by sounds the engine will not
play, for a game whose capture set has no audio. The asset pipeline is the
best-documented part of the product and the least present in it.

## The licence ledger reads clean

- ambientCG: CC0 1.0 Universal; Poly Haven: CC0 1.0 Universal; mixkit: Mixkit Sound Effects Free License.
- Every texture, sound and HDRI has source URL, page and licence recorded; no asset from the commercial game is used.
- gen-textures.mjs is deterministic ("same seed, same bytes") — the 19 procedural sets are reproducible.
- fetch-assets.mjs retries 3× with backoff, 60 s timeout, skips existing files, always exits 0 — robust for a CI pull.

This is the one bar the project clears without a caveat: nothing is stolen,
everything is attributed, the pipeline is deterministic. It is also the bar
that matters least to a player who is looking at a beige corridor. The ledger
is the best part of the product; the product is not the ledger.

— End of Volume 7. The queue does not end here.

# VOLUME 8 — THE EXPORT LEDGER AND THE FIRST TEN MINUTES

Volume 8 closes the machine-side tour with the complete export surface —
every public name the codebase offers itself, parsed from 124 files — then
shows the other direction: what a new player meets in the first ten minutes,
reconstructed strictly from the evidence (screenshots, test output, docs).

## The export ledger — 896 exported names

Every `export` in src/, by file. This is the vocabulary the 54,300 lines built. Read it as a design document: the verbs the project can say out loud.

### src/audio/ambience.ts — 11 exports

`AMBIENCE_LAYERS`, `AmbienceLayerId`, `AmbienceLayerState`, `BedTone`, `BedTail`, `MAP_BEDS`, `STATE_BEDS`, `BedMaterial`, `bedMaterial`, `bedSignature`, `AmbienceMix`

**System judgement:** the synthesis vocabulary — oscillators and envelopes standing in for 81 unplayed recordings.

### src/audio/engine.ts — 1 export

`AudioEngineImpl`

**System judgement:** the synthesis vocabulary — oscillators and envelopes standing in for 81 unplayed recordings.

### src/audio/footsteps.ts — 5 exports

`FOOTSTEP_SURFACES`, `FOOTSTEP_VARIATION`, `FootstepOptions`, `FootstepMachine`, `parseFootstepSurface`

**System judgement:** the synthesis vocabulary — oscillators and envelopes standing in for 81 unplayed recordings.

### src/audio/ghost-voices.ts — 12 exports

`GHOST_MOMENTS`, `GhostMoment`, `GhostTimbre`, `GHOST_TIMBRES`, `GhostVoiceProfile`, `GHOST_VOICE_PROFILES`, `profileFor`, `GhostVoiceParams`, `encodeGhostVoiceCue`, `ghostVoiceParams`, `ghostAudioView`, `parseGhostVoiceId`

**System judgement:** the synthesis vocabulary — oscillators and envelopes standing in for 81 unplayed recordings.

### src/audio/index.ts — 7 exports

`AudioBus`, `AudioSubBus`, `OcclusionProbe`, `AudioEngine`, `AudioHandle`, `createAudioEngine`, `FOOTSTEP_SURFACES`

**System judgement:** the synthesis vocabulary — oscillators and envelopes standing in for 81 unplayed recordings.

### src/audio/rng.ts — 5 exports

`SYNTH_SEED`, `hashSeed`, `mulberry32`, `randomFor`, `contextRandom`

**System judgement:** the synthesis vocabulary — oscillators and envelopes standing in for 81 unplayed recordings.

### src/audio/spatial.ts — 16 exports

`OCCLUSION_CUTOFF_HZ`, `OCCLUSION_ATTENUATION_DB`, `OCCLUSION_OPEN_HZ`, `REF_DISTANCE`, `ROLLOFF_FACTOR`, `USUAL_REACH`, `OcclusionProvider`, `SpatialChain`, `SpatialOptions`, `setListenerPose`, `setPannerPosition`, `applyOcclusion`, `reachGain`, `spatialGain`, `applyReachGain`, `PannerPool`

**System judgement:** the synthesis vocabulary — oscillators and envelopes standing in for 81 unplayed recordings.

### src/audio/synthesis.ts — 57 exports

`NoiseKind`, `GHOST_NOISES`, `ProceduralVoice`, `SynthOptions`, `FootstepSurface`, `clamp`, `envelope`, `getNoiseBuffer`, `VoiceBuilder`, `retargetVoice`, `emfBuzz`, `spiritBox`, `spiritBoxResponse`, `heartbeat`, `breathing`, `sanityDrone`, `staticBurst`, `cameraShutter`, `uvHum`, `dotsProjector`, `crucifixBurn`, `doorCreak`, `chairScrape`, `humanScream`, `glassBreak`, `ghostCry`, `ghostStep`, `toyDrop`, `switchClick`, `doorSlam`, `FOOTSTEP_SURFACE_SPEC`, `footstep`, `ghostVoice`, `throwWhoosh`, `debrisScatter`, `flickerHum`, `frostCrack`, `smudgeStick`, `saltShatter`, `bodyFall`, `saltPour`, `thermometerClick`, `sanityWhisper`, `ballRoll`, `candleOut`, `dollAppear`, `bellStrike`, `vanDoor`, `truckRadio`, `contractStart`, `contractEnd`, `radioStatic`, `pillBottle`, `lighterClick`, `VoiceKind`, `GeneratorEntry`, `getGenerator`

**System judgement:** the synthesis vocabulary — oscillators and envelopes standing in for 81 unplayed recordings.

### src/bot/behaviour.ts — 5 exports

`BotMode`, `BotContext`, `BotBehaviour`, `BotBehaviourEngine`, `createBotBehaviour`

**System judgement:** the core vocabulary — types, config, maths, the seeded RNG; the quiet foundation with a byte-identical copy in audio.

### src/bot/bot.ts — 4 exports

`BotController`, `BotOptions`, `createBot`, `botName`

**System judgement:** the core vocabulary — types, config, maths, the seeded RNG; the quiet foundation with a byte-identical copy in audio.

### src/bot/index.ts — 2 exports

`createBot`, `botName`

**System judgement:** the core vocabulary — types, config, maths, the seeded RNG; the quiet foundation with a byte-identical copy in audio.

### src/core/config.ts — 2 exports

`CONFIG`, `Config`

**System judgement:** the core vocabulary — types, config, maths, the seeded RNG; the quiet foundation with a byte-identical copy in audio.

### src/core/math.ts — 5 exports

`clamp`, `lerp`, `damp`, `smoothstep`, `angleDelta`

**System judgement:** the core vocabulary — types, config, maths, the seeded RNG; the quiet foundation with a byte-identical copy in audio.

### src/core/rng.ts — 2 exports

`Rng`, `hashSeed`

**System judgement:** the core vocabulary — types, config, maths, the seeded RNG; the quiet foundation with a byte-identical copy in audio.

### src/core/types.ts — 24 exports

`Vec3`, `Vec2`, `PlayerId`, `Phase`, `Difficulty`, `ToolId`, `GhostId`, `EvidenceId`, `PlayerInfo`, `PlayerState`, `JournalEntry`, `GhostMode`, `GhostVoiceMoment`, `GhostVoiceNoise`, `GhostVoiceTimbre`, `GhostAudioCue`, `GhostAudioView`, `GhostSnapshot`, `WorldEventKind`, `WorldEvent`, `PlayerInput`, `MatchResult`, `QualityLevel`, `PostFxParams`

**System judgement:** the core vocabulary — types, config, maths, the seeded RNG; the quiet foundation with a byte-identical copy in audio.

### src/game/audio-director/director.ts — 5 exports

`DirectorEvents`, `DirectorContext`, `AudioDirector`, `PRESENCE_RANGE`, `createAudioDirector`

**System judgement:** the synthesis vocabulary — oscillators and envelopes standing in for 81 unplayed recordings.

### src/game/audio-director/events.ts — 11 exports

`SoundSpace`, `SoundSource`, `EventSound`, `EventRule`, `EVENT_TABLE`, `LOCAL_TABLE`, `TOOL_TABLE`, `normalizeSurface`, `resolveEventSounds`, `resolveLocalSounds`, `eventPosition`

**System judgement:** the synthesis vocabulary — oscillators and envelopes standing in for 81 unplayed recordings.

### src/game/audio-director/index.ts — 10 exports

`createAudioDirector`, `LAYER_CEILINGS`, `MIX_LAYERS`, `HUNT_DUCK`, `PRESENCE_DUCK`, `PRESENCE_DISTANCE`, `StateBed`, `momentForEvent`, `voiceFor`, `voicesFor`

**System judgement:** the synthesis vocabulary — oscillators and envelopes standing in for 81 unplayed recordings.

### src/game/audio-director/loops.ts — 9 exports

`LoopId`, `LOOP_IDS`, `GHOST_NEAR_DISTANCE`, `SANITY_HEARTBEAT_URGENT`, `SANITY_BREATHING_ON`, `SANITY_DRONE_ON`, `normalizeToolId`, `emfLevelFor`, `LoopManager`

**System judgement:** the synthesis vocabulary — oscillators and envelopes standing in for 81 unplayed recordings.

### src/game/audio-director/mix.ts — 10 exports

`MixLayerId`, `MixLayer`, `MIX_LAYERS`, `LAYER_CEILINGS`, `PRESENCE_DUCK`, `HUNT_DUCK`, `PRESENCE_DISTANCE`, `TENSION_SANITY_ON`, `MixState`, `StateBed`

**System judgement:** the synthesis vocabulary — oscillators and envelopes standing in for 81 unplayed recordings.

### src/game/audio-director/voices.ts — 5 exports

`GhostMoment`, `GhostVoices`, `voicesFor`, `voiceFor`, `momentForEvent`

**System judgement:** the synthesis vocabulary — oscillators and envelopes standing in for 81 unplayed recordings.

### src/game/contracts/finishing.ts — 7 exports

`FinishInput`, `FinishResult`, `proveFinishable`, `roomAtHeight`, `entranceRoom`, `canWalkTo`, `reachFailure`

**System judgement:** the rules vocabulary — money, tiers, proofs; the most-tested surface of a game that did not pay its first winner.

### src/game/contracts/generator.ts — 4 exports

`ContractRequest`, `ContractOptions`, `clearContractLevels`, `generateContract`

**System judgement:** the generator vocabulary — 51 room types, 43 furniture archetypes, a floor plan of rectangles.

### src/game/contracts/index.ts — 13 exports

`clearContractLevels`, `generateContract`, `canWalkTo`, `entranceRoom`, `proveFinishable`, `reachFailure`, `roomAtHeight`, `identifyingReadings`, `obtainableReadings`, `readingObstacle`, `readingObstacles`, `toolForReading`, `toolsForReadings`

**System judgement:** the rules vocabulary — money, tiers, proofs; the most-tested surface of a game that did not pay its first winner.

### src/game/contracts/readings.ts — 7 exports

`identifyingReadings`, `needsExtraReading`, `toolForReading`, `toolsForReadings`, `readingObstacle`, `obtainableReadings`, `readingObstacles`

**System judgement:** the rules vocabulary — money, tiers, proofs; the most-tested surface of a game that did not pay its first winner.

### src/game/contracts/types.ts — 7 exports

`ProofId`, `ContractProof`, `ContractItem`, `Contract`, `RefusalCode`, `ContractRefusal`, `ContractResult`

**System judgement:** the rules vocabulary — money, tiers, proofs; the most-tested surface of a game that did not pay its first winner.

### src/game/data/equipment.ts — 3 exports

`TOOL_DEFS`, `ToolId`, `getTool`

**System judgement:** the presentation vocabulary — 468 words and the screens that dominate every photograph.

### src/game/data/evidence.ts — 3 exports

`EVIDENCE_DEFS`, `EvidenceId`, `getEvidence`

**System judgement:** the core vocabulary — types, config, maths, the seeded RNG; the quiet foundation with a byte-identical copy in audio.

### src/game/data/ghosts.ts — 4 exports

`GHOST_ROSTER`, `GhostId`, `getGhost`, `getGhostByName`

**System judgement:** the monster vocabulary — behaviours, tells, rules, one shared slug.

### src/game/data/index.ts — 0 exports

`(no exports)`

**System judgement:** the core vocabulary — types, config, maths, the seeded RNG; the quiet foundation with a byte-identical copy in audio.

### src/game/data/lore.ts — 2 exports

`GHOST_LORE`, `loreFor`

**System judgement:** the core vocabulary — types, config, maths, the seeded RNG; the quiet foundation with a byte-identical copy in audio.

### src/game/data/maps.ts — 4 exports

`ROOM_TYPES`, `RoomType`, `MAP_SPECS`, `getMap`

**System judgement:** the core vocabulary — types, config, maths, the seeded RNG; the quiet foundation with a byte-identical copy in audio.

### src/game/data/schema.ts — 12 exports

`EvidenceDef`, `ToolDef`, `GhostAbilities`, `GhostDef`, `RoomRecipe`, `MapPalette`, `MapSpec`, `BoxCollider`, `NavGrid`, `PropInstance`, `DoorDef`, `LightInstance`

**System judgement:** the core vocabulary — types, config, maths, the seeded RNG; the quiet foundation with a byte-identical copy in audio.

### src/game/deduction.ts — 12 exports

`DeductionEntry`, `DeductionEvidence`, `DeducibleGhost`, `IDENTIFYING_EVIDENCE_COUNT`, `identifyingEvidence`, `reliableEvidence`, `unreliableEvidence`, `consistentGhosts`, `narrowGhosts`, `identifyGhost`, `deductionProgress`, `usefulEvidence`

**System judgement:** the core vocabulary — types, config, maths, the seeded RNG; the quiet foundation with a byte-identical copy in audio.

### src/game/economy/career.ts — 19 exports

`CareerOutcome`, `CareerEntry`, `CareerSummary`, `CareerLifetime`, `CareerSnapshot`, `Career`, `CAREER_STORAGE_KEY`, `CAREER_VERSION`, `CAREER_MAX_ENTRIES`, `CareerStorage`, `createCareer`, `loadCareer`, `saveCareer`, `trimCareerSnapshot`, `careerHeadline`, `careerJournal`, `careerJournalHtml`, `careerGhostsHtml`, `careerTotal`

**System judgement:** the rules vocabulary — money, tiers, proofs; the most-tested surface of a game that did not pay its first winner.

### src/game/economy/economy.ts — 16 exports

`USES_PER_CONTAINER`, `usesPerContainer`, `ShopItem`, `SHOP_CATALOGUE`, `TRUCK_KIT`, `EconomySnapshot`, `Economy`, `PayoutShare`, `PublishedPayout`, `sharePayout`, `publishPayout`, `payoutShare`, `createEconomy`, `toSnapshot`, `fromSnapshot`, `UPGRADE_CATALOGUE`

**System judgement:** the rules vocabulary — money, tiers, proofs; the most-tested surface of a game that did not pay its first winner.

### src/game/economy/index.ts — 26 exports

`createEconomy`, `publishPayout`, `payoutShare`, `sharePayout`, `TRUCK_KIT`, `USES_PER_CONTAINER`, `usesPerContainer`, `UPGRADE_CATALOGUE`, `STARTING_MONEY`, `WALLET_STORAGE_KEY`, `freshWalletSnapshot`, `readStoredWallet`, `walletRecordFrom`, `writeStoredWallet`, `CAREER_MAX_ENTRIES`, `CAREER_STORAGE_KEY`, `CAREER_VERSION`, `careerGhostsHtml`, `careerHeadline`, `careerJournal`, `careerJournalHtml`, `careerTotal`, `createCareer`, `loadCareer`, `saveCareer`, `trimCareerSnapshot`

**System judgement:** the rules vocabulary — money, tiers, proofs; the most-tested surface of a game that did not pay its first winner.

### src/game/economy/upgrades.ts — 9 exports

`UpgradeEffectKind`, `UPGRADE_EFFECT_KINDS`, `UpgradeEffect`, `UpgradeDef`, `UPGRADE_CATALOGUE`, `upgradesFor`, `maxUpgradeLevel`, `nextUpgrade`, `effectTotals`

**System judgement:** the rules vocabulary — money, tiers, proofs; the most-tested surface of a game that did not pay its first winner.

### src/game/economy/wallet-storage.ts — 8 exports

`WALLET_STORAGE_KEY`, `STARTING_MONEY`, `WalletStorage`, `WalletRecord`, `freshWalletSnapshot`, `readStoredWallet`, `walletRecordFrom`, `writeStoredWallet`

**System judgement:** the rules vocabulary — money, tiers, proofs; the most-tested surface of a game that did not pay its first winner.

### src/game/equipment/index.ts — 8 exports

`createEquipmentSystem`, `DEFAULT_LOADOUT`, `applyUpgrades`, `catalogueMismatches`, `upgradeValues`, `BASE_RANGE`, `PUBLISHED_RANGE`, `TOOL_STATS`

**System judgement:** the presentation vocabulary — 468 words and the screens that dominate every photograph.

### src/game/equipment/system.ts — 2 exports

`DEFAULT_LOADOUT`, `createEquipmentSystem`

**System judgement:** the presentation vocabulary — 468 words and the screens that dominate every photograph.

### src/game/equipment/types.ts — 4 exports

`EquipmentReading`, `EvidenceReading`, `EquipmentContext`, `EquipmentSystem`

**System judgement:** the presentation vocabulary — 468 words and the screens that dominate every photograph.

### src/game/equipment/upgrades.ts — 20 exports

`UpgradeLevels`, `ToolStats`, `ToolStatName`, `TOOL_STATS`, `ToolWithStats`, `ToolStatOf`, `BASE_RANGE`, `PUBLISHED_RANGE`, `SALT_BASE_AMOUNT`, `CAMERA_BASE_CAPACITY`, `CANDLE_BASE_BURN`, `CRUCIFIX_BASE_RADIUS`, `SMUDGE_BASE_BURN`, `SMUDGE_BASE_AREA`, `PILLS_BASE_RESTORE`, `levelOf`, `upgradeValues`, `applyUpgrades`, `CatalogueMismatch`, `catalogueMismatches`

**System judgement:** the presentation vocabulary — 468 words and the screens that dominate every photograph.

### src/game/ghosts/behaviours.ts — 19 exports

`GhostEnvironment`, `FreezeReason`, `evaluateEnvironment`, `inViewCone`, `inFlashlightCone`, `movementBlock`, `ROOM_PREFERENCES`, `ownRoomTypes`, `preferredRoomTypes`, `isPreferredRoom`, `GhostEventKind`, `GHOST_EVENT_POOL`, `fillEventPool`, `performEvent`, `setLightBrightness`, `drainSanity`, `teleport`, `floorDistance`, `hasSilhouette`

**System judgement:** the monster vocabulary — behaviours, tells, rules, one shared slug.

### src/game/ghosts/building.ts — 3 exports

`BuildingRooms`, `mapForLevel`, `buildingActivityRooms`

**System judgement:** the monster vocabulary — behaviours, tells, rules, one shared slug.

### src/game/ghosts/controller.ts — 4 exports

`createGhostController`, `isVisibleToCamera`, `smudgeStunSeconds`, `applySmudge`

**System judgement:** the monster vocabulary — behaviours, tells, rules, one shared slug.

### src/game/ghosts/evidence.ts — 9 exports

`IDENTIFYING_EVIDENCE_COUNT`, `identifyingEvidence`, `EVIDENCE_SIGNAL_IDS`, `EvidenceRuntime`, `createEvidenceRuntime`, `hasEvidence`, `updateEvidence`, `pulseEvidence`, `eraseFingerprints`

**System judgement:** the monster vocabulary — behaviours, tells, rules, one shared slug.

### src/game/ghosts/index.ts — 20 exports

`createGhostController`, `applySmudge`, `isVisibleToCamera`, `EVIDENCE_SIGNAL_IDS`, `IDENTIFYING_EVIDENCE_COUNT`, `identifyingEvidence`, `dist2D`, `dist3D`, `hasLineOfSight`, `roomAt`, `buildingActivityRooms`, `mapForLevel`, `type BuildingRooms`, `isPreferredRoom`, `ownRoomTypes`, `preferredRoomTypes`, `NEAR_SIGHT`, `beamStrength`, `resolveVisibility`, `visibleFlag`

**System judgement:** the monster vocabulary — behaviours, tells, rules, one shared slug.

### src/game/ghosts/presence.ts — 7 exports

`NEAR_SIGHT`, `VISIBLE_ON`, `VISIBLE_OFF`, `beamStrength`, `VisibilityInput`, `resolveVisibility`, `visibleFlag`

**System judgement:** the monster vocabulary — behaviours, tells, rules, one shared slug.

### src/game/ghosts/rules.ts — 11 exports

`Sense`, `HuntSpeed`, `GhostRule`, `GHOST_RULES`, `ruleFor`, `senseRangeFor`, `agedSpeed`, `agedThreshold`, `ageStepsToOldest`, `temperatureSpeed`, `propPenaltySpeed`

**System judgement:** the monster vocabulary — behaviours, tells, rules, one shared slug.

### src/game/ghosts/tells.ts — 4 exports

`TellRuntime`, `createTellRuntime`, `TellOutcome`, `tickTells`

**System judgement:** the monster vocabulary — behaviours, tells, rules, one shared slug.

### src/game/ghosts/types.ts — 2 exports

`GhostContext`, `GhostController`

**System judgement:** the monster vocabulary — behaviours, tells, rules, one shared slug.

### src/game/ghosts/util.ts — 13 exports

`dist2D`, `dist2DSq`, `dist3D`, `hasLineOfSight`, `roomAt`, `roomCentre`, `nearestProp`, `nearestLight`, `nearestDoor`, `advancePath`, `steerTo`, `temperatureAt`, `normaliseRoomType`

**System judgement:** the monster vocabulary — behaviours, tells, rules, one shared slug.

### src/game/input.ts — 2 exports

`InputState`, `InputManager`

**System judgement:** the core vocabulary — types, config, maths, the seeded RNG; the quiet foundation with a byte-identical copy in audio.

### src/game/level/doors.ts — 21 exports

`OpeningPlacement`, `DOOR_SWING_SECONDS`, `DOOR_SLAM_SECONDS`, `BuiltDoor`, `buildDoor`, `PROXIMITY_RANGE`, `PROXIMITY_HYSTERESIS`, `attachDoorLeaf`, `swingDoor`, `snapDoor`, `DOOR_INTERACT_RANGE`, `doorTargetOpen`, `nearestDoorAt`, `toggleDoor`, `updateDoors`, `ViewStyle`, `buildWindow`, `StairGeometry`, `buildStaircase`, `openingCentre`, `toPlacement`

**System judgement:** the generator vocabulary — 51 room types, 43 furniture archetypes, a floor plan of rectangles.

### src/game/level/generator.ts — 3 exports

`MENU_LEVEL_SEED`, `generateLevel`, `applyLevelAtmosphere`

**System judgement:** the generator vocabulary — 51 room types, 43 furniture archetypes, a floor plan of rectangles.

### src/game/level/index.ts — 9 exports

`generateLevel`, `applyLevelAtmosphere`, `MENU_LEVEL_SEED`, `buildNavGrid`, `findPath`, `getFloorNavGrid`, `cellToWorld`, `isWalkable`, `NAV_CELL`

**System judgement:** the generator vocabulary — 51 room types, 43 furniture archetypes, a floor plan of rectangles.

### src/game/level/materials.ts — 8 exports

`MatSlot`, `SlotSpec`, `SLOT_SPECS`, `ManifestTexture`, `AssetManifest`, `MaterialLibrary`, `createMaterialLibrary`, `ensureUv1`

**System judgement:** the generator vocabulary — 51 room types, 43 furniture archetypes, a floor plan of rectangles.

### src/game/level/navgrid.ts — 10 exports

`NAV_CELL`, `NavBlocker`, `NavBuildInput`, `NavFloorLink`, `NavGridIndex`, `cellToWorld`, `isWalkable`, `buildNavGrid`, `getFloorNavGrid`, `findPath`

**System judgement:** the generator vocabulary — 51 room types, 43 furniture archetypes, a floor plan of rectangles.

### src/game/level/props.ts — 35 exports

`BuildingStyle`, `CEIL_HEIGHT`, `PropPart`, `part`, `boxGeometry`, `boxPart`, `rboxPart`, `taperPart`, `cylPart`, `spherePart`, `lathePart`, `wavyPanel`, `PropModel`, `PROP_KINDS`, `buildProp`, `isPropKind`, `PropBlueprint`, `RoomLayoutCtx`, `RoomArchetype`, `WallSide`, `WallItem`, `WallRun`, `ClutterItem`, `CentreItem`, `GridSpec`, `Furnishing`, `PlaceFurnishing`, `FURNISHINGS`, `FALLBACK_ARCHETYPE`, `getArchetype`, `GeoItem`, `applyWorldUV`, `mergeWorldGeometries`, `LooseObject`, `GeoBuilder`

**System judgement:** the generator vocabulary — 51 room types, 43 furniture archetypes, a floor plan of rectangles.

### src/game/level/rooms.ts — 16 exports

`CELL`, `FLOOR_HEIGHT`, `WALL_HEIGHT`, `WALL_THICKNESS`, `FLOOR_THICKNESS`, `CEIL_THICKNESS`, `DOOR_WIDTH`, `DOOR_HEIGHT`, `WINDOW_SILL`, `WINDOW_HEIGHT`, `STAIR_CELLS_X`, `STAIR_CELLS_Z`, `STAIR_STEPS`, `roomAdjacency`, `planBuilding`, `rectContains`

**System judgement:** the generator vocabulary — 51 room types, 43 furniture archetypes, a floor plan of rectangles.

### src/game/level/types.ts — 14 exports

`SurfaceKind`, `Rect`, `PlacedRoom`, `LevelAtmosphere`, `PropDropReason`, `LevelData`, `OpeningSpec`, `WallRun`, `enum`, `FloorPlan`, `PlanStair`, `StairPlan`, `BuildingPlan`, `DoorwayEdge`

**System judgement:** the generator vocabulary — 51 room types, 43 furniture archetypes, a floor plan of rectangles.

### src/game/match.ts — 7 exports

`Objective`, `PublishedContract`, `MatchState`, `emptyMatch`, `Journal`, `objectivePool`, `OBJECTIVE_LABELS`

**System judgement:** the core vocabulary — types, config, maths, the seeded RNG; the quiet foundation with a byte-identical copy in audio.

### src/game/objectives/index.ts — 10 exports

`createObjectiveSystem`, `hintRange`, `ITEM_FLOOR_CLEARANCE`, `OBJECTIVE_KINDS`, `OBJECTIVE_RULES`, `PHYSICAL_OBJECTIVE_KINDS`, `isPhysicalObjective`, `objectiveIsOffered`, `objectiveRule`, `objectiveRulesAudit`

**System judgement:** the rules vocabulary — money, tiers, proofs; the most-tested surface of a game that did not pay its first winner.

### src/game/objectives/item.ts — 9 exports

`ObjectiveItem`, `ITEM_FLOOR_CLEARANCE`, `mixObjectiveSeed`, `isInsideRect`, `chooseRoom`, `pointInsideRoom`, `floorHeightAt`, `createObjectiveItem`, `animateObjectiveItem`

**System judgement:** the rules vocabulary — money, tiers, proofs; the most-tested surface of a game that did not pay its first winner.

### src/game/objectives/meshes.ts — 6 exports

`ObjectiveItemKind`, `createObjectiveMesh`, `createBoneMesh`, `createUrnMesh`, `createRelicMesh`, `createEscapeMesh`

**System judgement:** the rules vocabulary — money, tiers, proofs; the most-tested surface of a game that did not pay its first winner.

### src/game/objectives/rules.ts — 11 exports

`ObjectiveKind`, `ObjectiveRoute`, `ObjectiveRule`, `PhysicalObjectiveKind`, `PHYSICAL_OBJECTIVE_KINDS`, `isPhysicalObjective`, `OBJECTIVE_KINDS`, `OBJECTIVE_RULES`, `objectiveRule`, `objectiveIsOffered`, `objectiveRulesAudit`

**System judgement:** the rules vocabulary — money, tiers, proofs; the most-tested surface of a game that did not pay its first winner.

### src/game/objectives/system.ts — 5 exports

`ObjectiveContext`, `ObjectiveSystem`, `DESTROYABLE_KINDS`, `hintRange`, `createObjectiveSystem`

**System judgement:** the rules vocabulary — money, tiers, proofs; the most-tested surface of a game that did not pay its first winner.

### src/game/player/avatar.ts — 1 export

`RemoteAvatar`

**System judgement:** the core vocabulary — types, config, maths, the seeded RNG; the quiet foundation with a byte-identical copy in audio.

### src/game/player/controller.ts — 3 exports

`PLAYER_FOOT_OFFSET`, `PlayerFrame`, `PlayerController`

**System judgement:** the core vocabulary — types, config, maths, the seeded RNG; the quiet foundation with a byte-identical copy in audio.

### src/game/player/ghost-avatar.ts — 1 export

`GhostAvatar`

**System judgement:** the core vocabulary — types, config, maths, the seeded RNG; the quiet foundation with a byte-identical copy in audio.

### src/game/props/ball.ts — 2 exports

`createBallMesh`, `createBall`

**System judgement:** the generator vocabulary — 51 room types, 43 furniture archetypes, a floor plan of rectangles.

### src/game/props/candle.ts — 5 exports

`CANDLE_HEIGHT`, `CANDLE_POOL_SIZE`, `createCandleMesh`, `CandleProp`, `createCandle`

**System judgement:** the generator vocabulary — 51 room types, 43 furniture archetypes, a floor plan of rectangles.

### src/game/props/common.ts — 3 exports

`Presence`, `trackMaterials`, `disposeTree`

**System judgement:** the generator vocabulary — 51 room types, 43 furniture archetypes, a floor plan of rectangles.

### src/game/props/doll.ts — 3 exports

`DOLL_HEIGHT`, `createDollMesh`, `createDoll`

**System judgement:** the generator vocabulary — 51 room types, 43 furniture archetypes, a floor plan of rectangles.

### src/game/props/index.ts — 4 exports

`createDoll`, `createCandle`, `createBall`, `PROP_FACTORIES`

**System judgement:** the generator vocabulary — 51 room types, 43 furniture archetypes, a floor plan of rectangles.

### src/game/props/manifest.ts — 2 exports

`SpawnableProp`, `PROP_FACTORIES`

**System judgement:** the generator vocabulary — 51 room types, 43 furniture archetypes, a floor plan of rectangles.

### src/game/props/thrown.ts — 3 exports

`FlightSnapshot`, `LandedTransform`, `ThrownProps`

**System judgement:** the generator vocabulary — 51 room types, 43 furniture archetypes, a floor plan of rectangles.

### src/game/rules/challenge.ts — 6 exports

`ChallengeRules`, `CHALLENGE_FORBIDDEN_TOOLS`, `CHALLENGE_RULES`, `ChallengeChange`, `CHALLENGE_CHANGES`, `isChallenge`

**System judgement:** the rules vocabulary — money, tiers, proofs; the most-tested surface of a game that did not pay its first winner.

### src/game/rules/difficulty.ts — 16 exports

`DifficultyProfile`, `CHALLENGE_KIT`, `coversRoster`, `DIFFICULTY_PROFILES`, `DIFFICULTY_ORDER`, `getDifficultyProfile`, `startLoadoutFor`, `tierTools`, `tierAudit`, `tierLobbyText`, `tierOptions`, `tierFor`, `ghostEventInterval`, `sanityDrainRate`, `readingMisleads`, `consumableLifetime`

**System judgement:** the rules vocabulary — money, tiers, proofs; the most-tested surface of a game that did not pay its first winner.

### src/game/rules/index.ts — 24 exports

`CHALLENGE_KIT`, `DIFFICULTY_ORDER`, `DIFFICULTY_PROFILES`, `consumableLifetime`, `coversRoster`, `getDifficultyProfile`, `ghostEventInterval`, `readingMisleads`, `sanityDrainRate`, `startLoadoutFor`, `tierAudit`, `tierFor`, `tierLobbyText`, `tierOptions`, `tierTools`, `CHALLENGE_CHANGES`, `CHALLENGE_FORBIDDEN_TOOLS`, `CHALLENGE_RULES`, `isChallenge`, `contractOutcomeReward`, `contractReward`, `tierProfileOf`, `TIER_WIRING`, `wiringOf`

**System judgement:** the rules vocabulary — money, tiers, proofs; the most-tested surface of a game that did not pay its first winner.

### src/game/rules/reward.ts — 8 exports

`RewardObjective`, `RewardBreakdown`, `BASE_REWARD`, `TEAM_SIZE`, `contractReward`, `ContractOutcome`, `OutcomeReward`, `contractOutcomeReward`

**System judgement:** the rules vocabulary — money, tiers, proofs; the most-tested surface of a game that did not pay its first winner.

### src/game/rules/tier.ts — 3 exports

`TierProfile`, `TierSource`, `tierProfileOf`

**System judgement:** the rules vocabulary — money, tiers, proofs; the most-tested surface of a game that did not pay its first winner.

### src/game/rules/wiring.ts — 5 exports

`WiringStatus`, `WiringHop`, `TierWiring`, `TIER_WIRING`, `wiringOf`

**System judgement:** the rules vocabulary — money, tiers, proofs; the most-tested surface of a game that did not pay its first winner.

### src/game/sanity.ts — 5 exports

`SanityInputs`, `LightSource`, `GHOST_PROXIMITY_DRAIN_PER_SEC`, `sanityRatePerSecond`, `lightLevelAt`

**System judgement:** the core vocabulary — types, config, maths, the seeded RNG; the quiet foundation with a byte-identical copy in audio.

### src/game/session.ts — 6 exports

`PayoutPayload`, `NetStatus`, `RemotePose`, `SessionIdentity`, `SessionCallbacks`, `GameSession`

**System judgement:** the co-op vocabulary — transports that once delivered nothing and a relay that trusted anything.

### src/game/text/career.ts — 1 export

`CAREER`

**System judgement:** the presentation vocabulary — 468 words and the screens that dominate every photograph.

### src/game/text/common.ts — 1 export

`COMMON`

**System judgement:** the presentation vocabulary — 468 words and the screens that dominate every photograph.

### src/game/text/evidence.ts — 1 export

`EVIDENCE`

**System judgement:** the presentation vocabulary — 468 words and the screens that dominate every photograph.

### src/game/text/howto.ts — 1 export

`HOWTO`

**System judgement:** the presentation vocabulary — 468 words and the screens that dominate every photograph.

### src/game/text/hud.ts — 1 export

`HUD`

**System judgement:** the presentation vocabulary — 468 words and the screens that dominate every photograph.

### src/game/text/index.ts — 7 exports

`TEXT`, `TextKey`, `TextVars`, `TEXT_KEYS`, `TEXT_AREAS`, `t`, `joinNames`

**System judgement:** the presentation vocabulary — 468 words and the screens that dominate every photograph.

### src/game/text/journal.ts — 1 export

`JOURNAL`

**System judgement:** the presentation vocabulary — 468 words and the screens that dominate every photograph.

### src/game/text/loading.ts — 1 export

`LOADING`

**System judgement:** the presentation vocabulary — 468 words and the screens that dominate every photograph.

### src/game/text/lobby.ts — 1 export

`LOBBY`

**System judgement:** the presentation vocabulary — 468 words and the screens that dominate every photograph.

### src/game/text/map.ts — 1 export

`MAP`

**System judgement:** the presentation vocabulary — 468 words and the screens that dominate every photograph.

### src/game/text/menu.ts — 1 export

`MENU`

**System judgement:** the presentation vocabulary — 468 words and the screens that dominate every photograph.

### src/game/text/objectives.ts — 1 export

`OBJECTIVES`

**System judgement:** the presentation vocabulary — 468 words and the screens that dominate every photograph.

### src/game/text/pause.ts — 1 export

`PAUSE`

**System judgement:** the presentation vocabulary — 468 words and the screens that dominate every photograph.

### src/game/text/results.ts — 1 export

`RESULTS`

**System judgement:** the presentation vocabulary — 468 words and the screens that dominate every photograph.

### src/game/text/reward.ts — 1 export

`REWARD`

**System judgement:** the presentation vocabulary — 468 words and the screens that dominate every photograph.

### src/game/text/shop.ts — 1 export

`SHOP`

**System judgement:** the presentation vocabulary — 468 words and the screens that dominate every photograph.

### src/game/text/toasts.ts — 1 export

`TOASTS`

**System judgement:** the presentation vocabulary — 468 words and the screens that dominate every photograph.

### src/game/text/tools.ts — 1 export

`TOOLS`

**System judgement:** the presentation vocabulary — 468 words and the screens that dominate every photograph.

### src/game/voice/controller.ts — 3 exports

`VoicePeer`, `VoiceController`, `createVoiceController`

**System judgement:** the co-op vocabulary — transports that once delivered nothing and a relay that trusted anything.

### src/game/voice/index.ts — 1 export

`createVoiceController`

**System judgement:** the co-op vocabulary — transports that once delivered nothing and a relay that trusted anything.

### src/main.ts — 0 exports

`(no exports)`

**System judgement:** the core vocabulary — types, config, maths, the seeded RNG; the quiet foundation with a byte-identical copy in audio.

### src/net/protocol.ts — 15 exports

`ActKind`, `NetMessage`, `PeerInfo`, `VoiceStreamMeta`, `VoiceSignal`, `TransportEventMap`, `TransportEvent`, `Transport`, `makeRoomCode`, `normaliseRoomId`, `isRoomCode`, `namesNoRoom`, `isHostRoomId`, `baseRoomId`, `hostUserId`

**System judgement:** the co-op vocabulary — transports that once delivered nothing and a relay that trusted anything.

### src/net/room.ts — 1 export

`RoomLedger`

**System judgement:** the co-op vocabulary — transports that once delivered nothing and a relay that trusted anything.

### src/net/trystero-transport.ts — 7 exports

`AUTH_ACTION`, `authChannel`, `AuthPayload`, `TrysteroRoomLike`, `TrysteroDeps`, `TrysteroTransportOptions`, `TrysteroTransport`

**System judgement:** the co-op vocabulary — transports that once delivered nothing and a relay that trusted anything.

### src/net/voice.ts — 2 exports

`VoiceChat`, `createVoiceChat`

**System judgement:** the co-op vocabulary — transports that once delivered nothing and a relay that trusted anything.

### src/net/ws-transport.ts — 2 exports

`WsTransportOptions`, `WsTransport`

**System judgement:** the co-op vocabulary — transports that once delivered nothing and a relay that trusted anything.

### src/physics/world.ts — 6 exports

`SurfaceKind`, `Aabb`, `PropBody`, `PhysicsWorld`, `segmentAabbSpan`, `segmentAabbT`

**System judgement:** the core vocabulary — types, config, maths, the seeded RNG; the quiet foundation with a byte-identical copy in audio.

### src/render/perf/adapt.ts — 5 exports

`QualityTarget`, `QualityAction`, `ADAPT_COOLDOWN_MS`, `applyAction`, `AdaptiveQuality`

**System judgement:** the core vocabulary — types, config, maths, the seeded RNG; the quiet foundation with a byte-identical copy in audio.

### src/render/perf/budget.ts — 11 exports

`FrameBudget`, `LightBudget`, `LIGHT_BUDGET`, `CANDLE_POOL_POINTS`, `lightsAllowed`, `FRAME_BUDGET`, `MIN_RENDER_SCALE`, `RENDER_SCALE_STEP`, `GOVERNOR_QUALITY_FLIP_INTERVAL_MS`, `QUALITY_ORDER`, `describeBudget`

**System judgement:** the core vocabulary — types, config, maths, the seeded RNG; the quiet foundation with a byte-identical copy in audio.

### src/render/perf/index.ts — 13 exports

`FRAME_BUDGET`, `LIGHT_BUDGET`, `QUALITY_ORDER`, `describeBudget`, `lightsAllowed`, `FrameMeter`, `AdaptiveQuality`, `applyAction`, `collectLevelLights`, `cullLevelLights`, `ruleFor`, `measureScene`, `formatPerf`

**System judgement:** the core vocabulary — types, config, maths, the seeded RNG; the quiet foundation with a byte-identical copy in audio.

### src/render/perf/lights.ts — 7 exports

`LevelLightKind`, `LevelLight`, `LightCullRule`, `ruleFor`, `collectLevelLights`, `LightCullResult`, `cullLevelLights`

**System judgement:** the core vocabulary — types, config, maths, the seeded RNG; the quiet foundation with a byte-identical copy in audio.

### src/render/perf/measure.ts — 4 exports

`RenderReport`, `RenderProbe`, `PerfReading`, `FrameMeter`

**System judgement:** the core vocabulary — types, config, maths, the seeded RNG; the quiet foundation with a byte-identical copy in audio.

### src/render/perf/overlay.ts — 1 export

`formatPerf`

**System judgement:** the core vocabulary — types, config, maths, the seeded RNG; the quiet foundation with a byte-identical copy in audio.

### src/render/perf/scene.ts — 3 exports

`SceneCost`, `cameraFrustum`, `measureScene`

**System judgement:** the core vocabulary — types, config, maths, the seeded RNG; the quiet foundation with a byte-identical copy in audio.

### src/render/postfx.ts — 3 exports

`GradeShader`, `createGradePass`, `applyPostFxParams`

**System judgement:** the core vocabulary — types, config, maths, the seeded RNG; the quiet foundation with a byte-identical copy in audio.

### src/render/renderer.ts — 12 exports

`QualityProfile`, `PassName`, `passesFor`, `BEAM_REACH`, `BEAM_NEAR`, `BEAM_NEAR_FADE`, `BEAM_OPACITY`, `BEAM_ALPHA_GLSL`, `beamAlpha`, `PROFILES`, `detectQuality`, `RenderSystem`

**System judgement:** the core vocabulary — types, config, maths, the seeded RNG; the quiet foundation with a byte-identical copy in audio.

### src/ui/map.ts — 12 exports

`PlanRoom`, `PlanDoor`, `PlanNav`, `PlanLevel`, `MarkerKind`, `MapMarker`, `MapState`, `GhostSighting`, `GHOST_MARKER_RECENCY_MS`, `ghostSightingMarker`, `floorName`, `FloorPlanMap`

**System judgement:** the presentation vocabulary — 468 words and the screens that dominate every photograph.

### src/ui/ui.ts — 8 exports

`HudModel`, `Settings`, `ReportModel`, `CareerModel`, `UiHandlers`, `Quality`, `Outcome`, `UIController`

**System judgement:** the presentation vocabulary — 468 words and the screens that dominate every photograph.

896 exports. The vocabulary is large, coherent and typed. A player cannot
name a single one of them: they see a beige corridor and a torch disc. The
export ledger is the clearest measure of the project's ratio — a language of
enormous reach used to say a very small sentence on screen.

## The first ten minutes — an experiential walkthrough from the evidence

No claim below is invented; each step cites where it was observed. This is
what the evidence says a new player meets.

### 0:00 — Boot

The game opens on the menu (shots 01) with the toast "Resolution lowered to keep the game smooth" over the UMBRA wordmark. The first words are an apology for the frame rate. Behind it, a dark room.

### 0:05 — The menu

Six buttons: CREATE ROOM, JOIN ROOM, PLAY ALONE (dim), HOW TO PLAY, CAREER RECORD, SETTINGS, CREDITS. The only button with amber is CREATE ROOM. A solo newcomer must notice PLAY ALONE is available and darker than the room-creation form they probably do not need. The footer says "host-authoritative netcode · no server required" — engineering copy.

### 0:10 — The lobby (if CREATE ROOM)

A form: invite code 3EP5JX, three native dropdowns (Location: 6 Tanglewood Drive; Difficulty: Medium; Objective: Identify the ghost), one investigator row "Investigator HOST", COPY CODE, COPY LINK, EQUIPMENT SHOP, BEGIN THE INVESTIGATION, LEAVE ROOM. Above it, a paragraph about tiers: "one reading in twenty lies". No photograph of the place, no avatar, no voice test, no ready state.

### 0:20 — The shop

TRUCK SHOP, $250, nine tool cards visible (three cut off at the panel edge), each a price + a paragraph + BUY + UPGRADE $n + "Upgrade level 0/5". No pictures. A crucifix is not on the visible screen (the doc prices it $30, the HANDOFF says the truck grants it). Nothing to hold, nothing to look at — a catalogue.

### 0:40 — Begin

The scene loads; the contract starts. The first in-game frame (shots 04/07) is a textured corridor with dark windows, skirting boards and a pale circle of torchlight on a wall. The HUD arrives all at once: SANITY/STAMINA/TORCH bars, the objective banner "BRING THE BONE TO THE VAN", a 14-item evidence checklist top-right, a "NEXT — FLAME · VOODOO DOLL · FOOTPRINTS" line, a ten-tile toolbelt (FL EM SB TC SA UV VC DT GB CR) with "F put the torch away" printed across it, and bottom-right "FLASHLIGHT In hand / Torch — 99 s left".

### 0:50 — Looking around

Walking the house: a corridor, a doorway, a room with a sofa and a TV (shot 07), a plant (shot 09), windows looking into flat green. A blue capsule teammate with a ball head (CASEY) stands in a room, a black cube on the chest, a beige hand. The chat at bottom-left prints "Casey It is here. Run!" — the first sentence a teammate says.

### 1:30 — The first tool

The shop said nine tools in hand; the pause screen lists ten. Pressing a number key should select one; the last CI run shows the selection failing to leave "crucifix" within 90 s (core-systems.spec:89). Whatever the player presses, the evidence to date shows no tool viewmodel in hand and no camera shutter heard (features.spec:128).

### 2:00 — Turning the torch off (shot 08)

The prompt flips to "F turn on the torch". The room stays readable: textured wall, windows, TV, the blue teammate — all still lit. The one state the horror rules depend on (darkness) does not exist on screen. The nerve bars start moving according to inspect-sanity numbers against this lit room.

### 3:00 — The evidence board (Tab, shot 10)

WHAT THE TEAM HAS FOUND — fourteen tiles; once four or five have ticked (the bots file readings quickly), an amber bar fills and a toast appears: "You have identified the ghost: Demon", and a primary button IDENTIFY DEMON appears next to CLOSE. The board itself is a spreadsheet with names in the cells.

### 4:00 — The floor plan (M, shot 11)

WHERE YOU ARE. A grid with floating rectangles labelled HALLWAY, GARAGE, KITCHEN, LIVING ROOM, BASEMENT, FOYER; a purple ladder glyph; a gold TRUCK sticky note; a purple BONE arrow; the team dots; no ghost dot. The rectangles are connected by corridor strips that do not all join.

### 5:00 — The hunt

Four bot chat lines announce "It is here. Run!" over an empty sofa (shot 09 from run 50683559856); the capture tool refuses the picture because the ghost is not visible ("mode frozen"). In the earlier run, the ghost was a grey-blue hooded smear with "^ ^" eyes (run 50506603562 shot 09). A heartbeat may be sounding, synthesised; no capture carries sound.

### 7:00 — The results

The contract completes (or fails). Shot 12: CONTRACT COMPLETE, GHOST Onryo, TIME 0m 26s, SURVIVORS 4/4, WALLET $250. Five payout lines total $454, YOU WERE PAID $454 — and the wallet tile still reads $250. Evidence listed per finder. The button says RETURN TO THE TRUCK.

### 8:00 — The second look

Afterwards the player is left with the memory of: one corridor, one sofa-and-TV room, one blue capsule teammate, one spreadsheet, one receipt that contradicts itself, and whichever ghost image the current build can or cannot produce. The "haunted house" they were sold is a rendered test map with a cockpit HUD.

Ten minutes, reconstructed only from observed evidence. The aunt's summary: it
is a game about filling in forms in a lit house with a spreadsheet for a
journal. Every form is well-typed. Not one of them is frightening.

## The one-sentence version

Umbra is a 54,300-line, 896-export, 1,917-assertion, 44-validator, 31-inspector,
52-browser-test machine for producing a horror game that has not yet produced a
horror game: the ghost is a slug or missing, the dark is lit, the sound is
unplayed, the payout is zero, and the rooms are rectangles — and the next
volume will check whether the next CI run and the next twelve pictures change
that. The queue does not end here.

— End of Volume 8.

# VOLUME 9 — THE PICTURES THAT SHOULD EXIST

A horror game is proven by its photographs. This volume lists the pictures a
Phasmophobia-class product must be able to show a stranger to make them want
to be in the house — and records what the current evidence set has in that
slot. Every missing picture is a job, not a complaint. None has been photographed
in 12 CI shots across two runs.

### The ghost, distinct and terrifying

**The picture:** Screenshot 09 should be the one picture that sells the game: a silhouette you feel in your stomach. What exists: in run 50506603562, one grey hooded slug with two "^ ^" eyes shared by thirty ghosts; in run 50683559856, an empty room where the ghost refused to manifest ("mode frozen") and four bots shouting "It is here. Run!" at a sofa. There is no picture of a monster in the monster game's evidence set.

### The ghost room, dressed

**The picture:** A bedroom with a bed, a wardrobe, a mirror, a bedside lamp and something wrong in the corner. What exists: a corridor with windows and skirting (04), a living room with a sofa, TV and plant (07/09). 51 room archetypes, 3 photographed. No room that a player would name out loud.

### The dark

**The picture:** Torch off: a black frame with two eyes in it and a floorboard creak for company. What exists: shot 08, a fully readable room with the torch off in both runs. The darkness the entire sanity rule depends on has never been photographed dark.

### The torch beam

**The picture:** A cone of light with falloff, dust and a horizon of shadow. What exists: a pale circle with a hard edge stuck on a wall or a sofa (04/07/08/09). The single most-used visual of the genre is a decal.

### Two humans in one room

**The picture:** One player sees the other's torch sweep a wall, hears them whisper, watches them flinch. What exists: one visible bot — a blue capsule with a ball head and a black cube on its chest (07/08) — and the chat line "Casey It is here. Run!". No screenshot shows two human investigators. No CI run has proven a human co-op flow green.

### The van / the truck

**The picture:** The home base: monitors, a board, the shop in-world, the door you walk out of into the house. What exists: the shop is a full-screen DOM table (03); the truck on the floor plan is a gold sticky note (11); the results screen says RETURN TO THE TRUCK, which returns to a form (02). The van interior has never appeared in a picture.

### The evidence as a visible thing

**The picture:** Writing in the book, a handprint glowing under UV, breath fogging in the cold, a silhouette in the DOTS grid. What exists: fourteen spreadsheet tiles (10), a chat filing, and the "Look for: Smudge Burn" line. The evidence is read; it is never seen.

### The held tool

**The picture:** A hand, a torch, an EMF meter pointing at a wall, a spirit box blinking. What exists: the HUD says "FLASHLIGHT In hand"; no first-person hand or device appears in any frame; the camera shutter was the sound the last run did not hear.

### A map that reads as a place

**The picture:** The floor plan a player sketches to learn the building. What exists: floating labelled rectangles on graph paper, a basement on the same plane as the living room, a ladder glyph, a gold TRUCK sticky note (11).

### The scare

**The picture:** A jump-scare frame, a photo of the ghost in the truck feed, a hunt in the corridor with the screen grading. What exists: a grade pass with no photograph that shows its effect; a hunt whose best image is the empty sofa and the bot screams (09, run 50683559856).

### The results moment

**The picture:** The reveal: the ghost named, the payout, the team's night remembered. What exists: a receipt that says "YOU WERE PAID $454" above a WALLET tile of $250 (12), with the evidence listed once per finder. The first number a player checks after a win contradicts the number they were promised.

### A store-page hero image

**The picture:** One picture that could sit on itch.io, CrazyGames or a Steam page. What exists: the menu (01) — a resolution toast over a wordmark over a dark room. The store page would be the menu's apology.

Twelve slots, twelve absences. This is the shortest possible statement of the
gap: the game's evidence set does not contain a single picture of a monster, a
dark room, two humans, a held tool, a van, or a place a player would recognise
as a room in a haunted house. Until that set changes, no volume of critique
needs to be written — this one has been, nine times.

## What would make Volume 10 a short volume

- One screenshot where the ghost is visible, distinct and different from the last ghost shown.
- One screenshot where torch-off is actually dark.
- One CI run at the tip with all 44 validators green — including the payouts (solo + guest), the Challenge tier, the loadout selection, the camera sound and the upgraded tool.
- One picture of two humans (or players) in the same room with the second one's torch or name visible.
- One picture of a van interior or the shop with an object in it.
- One recorded sound actually played by the engine (recordedFilesPlayedByTheGame: true) and heard in a capture — or a decision, recorded, that synthesis is the sound of Umbra and the catalogue is retired.
- One floor plan a stranger can read as a building.

Seven items. Each one is a picture or a green log. The project has produced
hundreds of commits, dozens of lanes, 31 inspectors and 44 validators in this
window, and none of them is a substitute for the seven. When they exist,
Volume 10 writes itself in a paragraph: "the pictures are there now." Until
then, this document stands.

## The last word (for now)

The aggressive aunt does not dislike this project. She has read every file,
counted every export, run every inspector, opened every screenshot, paid the
credit where the textures and the Identify button and the wallet-storage
module earned it. She is unimpressed because the goal is unlimited height and
the game is a well-built ladder in a lit beige room. The ladder is real. Put a
ghost at the top of it, turn the light off, and she will say so.

— End of Volume 9. The queue does not end here.

# VOLUME 10 — THE 52 BROWSER TESTS, READ ONE BY ONE

The 52 titles from e2e/*.spec.ts are the product team's own definition of
working. Volume 10 reads each as a player experience and marks what the test
cannot see. This is where the last hundreds of lines go: not new accusations,
but the same accusation made small, 52 times, in the project's own words.

## contract.spec.ts

### 1. boots clean, makes a room and starts a contract

**What the test title asks for:** boots clean, makes a room and starts a contract.

**What it proves and cannot see:** A smoke test walking the happy path. It proves the buttons work; it cannot see that the place is a beige box with a HUD.

### 2. the investigator walks, stays on the floor and cannot fall out of the world

**What the test title asks for:** the investigator walks, stays on the floor and cannot fall out of the world.

**What it proves and cannot see:** A physics floor check. Real, important, and about the least visible property of the product — the evidence shows a lit corridor, not a body anyway.

### 3. evidence can be gathered, narrows the roster and wins the contract

**What the test title asks for:** evidence can be gathered, narrows the roster and wins the contract.

**What it proves and cannot see:** The deduction loop end to end. Passing means the spreadsheet logic agrees with itself; the evidence tiles are rows, not things seen.

### 4. the contract can be won by naming the ghost on the board

**What the test title asks for:** the contract can be won by naming the ghost on the board.

**What it proves and cannot see:** The new IDENTIFY DEMON path (seen in shot 10). A real, good addition; the reveal is still a data row.

### 5. a photo contract can be won by photographing the ghost

**What the test title asks for:** a photo contract can be won by photographing the ghost.

**What it proves and cannot see:** Needs a ghost in the frame. The shots job at the same tip photographed an empty room for the ghost portrait.

### 6. the ghost can kill the investigator, and they come back

**What the test title asks for:** the ghost can kill the investigator, and they come back.

**What it proves and cannot see:** Death as state and a return. No picture of the corpse, the spectator or the scare exists.

### 7. on the challenge tier the medicine does nothing and the dead stay dead

**What the test title asks for:** on the challenge tier the medicine does nothing and the dead stay dead.

**What it proves and cannot see:** RED at 27473ff (contract.spec:439). HANDOFF's "Challenge is real" contradicted by its own acceptance test.

### 8. a won contract pays exactly what the report says, and the night is not paid twice

**What the test title asks for:** a won contract pays exactly what the report says, and the night is not paid twice.

**What it proves and cannot see:** RED at 27473ff (contract.spec:593): expected 353, received 0. The wallet did not take the money; the results screen said it did.

### 9. the witnessed tells put real objects in the world

**What the test title asks for:** the witnessed tells put real objects in the world.

**What it proves and cannot see:** Tells as props. The props are crates, a ball, a rug; the world still lacks a story.

### 10. the pause menu opens on Escape and can leave the contract

**What the test title asks for:** the pause menu opens on Escape and can leave the contract.

**What it proves and cannot see:** A menu that once had its exit click intercepted (STATE.md). The fix wave is still moving the mouse-return into onResume.

### 11. the shop takes money and the bought tool reaches the loadout

**What the test title asks for:** the shop takes money and the bought tool reaches the loadout.

**What it proves and cannot see:** The shop is a DOM table; the loadout is a belt of abbreviation tiles.

### 12. join one room, see each other and enter the contract together

**What the test title asks for:** join one room, see each other and enter the contract together.

**What it proves and cannot see:** A co-op path proof. The current engine had the default transport delivering no P2P messages at all for a wave; two humans in one house is still unphotographed.

## coop-menu.spec.ts

### 13. create, join by code, guest cannot start, host starts for both

**What the test title asks for:** create, join by code, guest cannot start, host starts for both.

**What it proves and cannot see:** Host authority as a lobby rule. Sound engineering for a lobby that is a form.

### 14. a code padded with whitespace still joins

**What the test title asks for:** a code padded with whitespace still joins.

**What it proves and cannot see:** Edge-case correctness. The project is excellent at the edges of a form.

### 15. a lowercase code joins the same room

**What the test title asks for:** a lowercase code joins the same room.

**What it proves and cannot see:** Case folding in a room code. Again: correct, and about the form.

### 16. a wrong code is refused with a join error, still on the menu

**What the test title asks for:** a wrong code is refused with a join error, still on the menu.

**What it proves and cannot see:** Error handling on the co-op entrance. Good; the game beyond the entrance is the question.

## core-systems.spec.ts

### 17. the host sees the AI investigators that share its room

**What the test title asks for:** the host sees the AI investigators that share its room.

**What it proves and cannot see:** Bots exist in the roster. In the picture they are blue capsules named CASEY/MORGAN/RILEY.

### 18. every tool in the loadout can be selected

**What the test title asks for:** every tool in the loadout can be selected.

**What it proves and cannot see:** RED at 27473ff (core-systems:89): stuck on "crucifix" for 90 s. The simplest player input fails.

### 19. what the shop sold survives a reload

**What the test title asks for:** what the shop sold survives a reload.

**What it proves and cannot see:** Persistence of purchases. The wallet itself could not pay a first win in the same run.

### 20. the challenge tier hands the team the whole kit

**What the test title asks for:** the challenge tier hands the team the whole kit.

**What it proves and cannot see:** The kit grant. In run 49894438081 the wallet owned=0 while the inventory had tools — inventory and wallet disagreed.

### 21. the kit the challenge tier hands out survives a reload

**What the test title asks for:** the kit the challenge tier hands out survives a reload.

**What it proves and cannot see:** Grant-once gating. Proven, while the tier's medicine rule was red.

## deep.spec.ts

### 22. a witnessed tell reaches the journal and puts a prop in the scene

**What the test title asks for:** a witnessed tell reaches the journal and puts a prop in the scene.

**What it proves and cannot see:** Historical 300 s timeout failure (STATE.md). The prop is a crate or ball; the journal is a row.

### 23. a burned smudge breaks the hunt and stops the ghost closing in

**What the test title asks for:** a burned smudge breaks the hunt and stops the ghost closing in.

**What it proves and cannot see:** Smudge worked — and in another run froze a forced hunt for ~162 s. The panic button is also a pause button.

### 24. a bought upgrade changes the tool in a live contract

**What the test title asks for:** a bought upgrade changes the tool in a live contract.

**What it proves and cannot see:** RED at 27473ff (deep.spec:606): the upgraded tool read null in a live contract. The shop sells a tick-box.

### 25. two investigators share a voice channel

**What the test title asks for:** two investigators share a voice channel.

**What it proves and cannot see:** Voice over both transports, pinned. No capture carries sound; the catalogue plays nothing recorded.

### 26. a photograph puts the ghost orb on the board, and the camera puts nothing else there

**What the test title asks for:** a photograph puts the ghost orb on the board, and the camera puts nothing else there.

**What it proves and cannot see:** The camera was fixed so it no longer fabricates evidence. In the next run the camera shutter was the sound that went missing.

## features.spec.ts

### 27. the item is placed in the world, and in the same place on every client

**What the test title asks for:** the item is placed in the world, and in the same place on every client.

**What it proves and cannot see:** Host-published placement, once a race (y 1.21 vs 1.09). Now placed — as white specks on a rug (shot 06).

### 28. a tool in the hand makes a sound

**What the test title asks for:** a tool in the hand makes a sound.

**What it proves and cannot see:** RED at 27473ff (features.spec:128): cameraShutter not in the received array of thermometer clicks.

### 29. a line can be typed and sent to the room

**What the test title asks for:** a line can be typed and sent to the room.

**What it proves and cannot see:** Chat works. In the frames the chat is the bots repeating one line.

### 30. the microphone is acquired and push-to-talk engages

**What the test title asks for:** the microphone is acquired and push-to-talk engages.

**What it proves and cannot see:** The mic path. Its failure toasts are the wave in this tree; what it sounds like is not photographed.

## ghost-rules.spec.ts

### 31. a raised crucifix holds a hunting ghost off

**What the test title asks for:** a raised crucifix holds a hunting ghost off.

**What it proves and cannot see:** The crucifix against the ghost — the clone's deliberate deviation from the reference (which never stops a hunt once started). Remote form: red across five runs.

### 32. the Demon

**What the test title asks for:** the Demon.

**What it proves and cannot see:** A test title with one word. The Demon is a row in a table and a slug in the frame.

### 33. Goryo can only be seen through a camera

**What the test title asks for:** Goryo can only be seen through a camera.

**What it proves and cannot see:** A silhouette rule; the silhouette is the shared slug, and the ghost shot at the tip has no ghost in it.

### 34. a crucifix raised by one investigator reaches the host

**What the test title asks for:** a crucifix raised by one investigator reaches the host.

**What it proves and cannot see:** AC-008, the longest-running red in the history. Co-op's poster child for "works for the host only".

### 35. the Myling is only heard within twelve metres

**What the test title asks for:** the Myling is only heard within twelve metres.

**What it proves and cannot see:** The 12 m voice rule broke host-side (VAL-044, run 50506603562) when the snapshot stripped the id.

### 36. the object the ghost throws flies across the room

**What the test title asks for:** the object the ghost throws flies across the room.

**What it proves and cannot see:** Slapstick physics at toy fidelity. The thrown ball appears in shot 06 like a stray planet.

### 37. a reading the tier made lie reaches the board marked unreliable, and the board does not narrow on it

**What the test title asks for:** a reading the tier made lie reaches the board marked unreliable, and the board does not narrow on it.

**What it proves and cannot see:** The board had to be taught to distrust lies; the display still lists the same reading three times as finder history.

## look.spec.ts

### 38. the colour grade moves and answers the fear

**What the test title asks for:** the colour grade moves and answers the fear.

**What it proves and cannot see:** The grade pass exists. The visible signature is a flat lit room and a pale torch disc.

### 39. the prompt tells the truth about the torch

**What the test title asks for:** the prompt tells the truth about the torch.

**What it proves and cannot see:** Copy accuracy for a prompt that is printed across the toolbelt in every frame.

## map.spec.ts

### 40. the plan opens, draws the building and closes again

**What the test title asks for:** the plan opens, draws the building and closes again.

**What it proves and cannot see:** The floor plan is rectangles on graph paper with a basement on the same plane and a ghost marker leak.

### 41. the plan does not open outside a contract

**What the test title asks for:** the plan does not open outside a contract.

**What it proves and cannot see:** A guard for a modal that should not open in a menu. Correct, and about a spreadsheet.

## multiplayer.spec.ts

### 42. two clients join one room and both see each other

**What the test title asks for:** two clients join one room and both see each other.

**What it proves and cannot see:** The most important co-op test title in the file — and its subject is the lobby list, not the house.

### 43. the host can start a match and the client follows into the level

**What the test title asks for:** the host can start a match and the client follows into the level.

**What it proves and cannot see:** Two clients in the level. The evidence set has no picture of two human investigators; the bot capsule is the only teammate photographed.

### 44. a leaving peer is dropped from the room

**What the test title asks for:** a leaving peer is dropped from the room.

**What it proves and cannot see:** Lifecycle cleanup. The relay kept same-id ghosts for 110 s until lanes fixed it.

### 45. the contract pays out once, and each machine takes only its own share

**What the test title asks for:** the contract pays out once, and each machine takes only its own share.

**What it proves and cannot see:** RED at 27473ff (multiplayer.spec:221): expected 353, received 0. The guest was paid nothing while the host report said paid.

### 46. the contract carries on when the host leaves it

**What the test title asks for:** the contract carries on when the host leaves it.

**What it proves and cannot see:** Host handover — a real engineering feat whose proof is a state transfer, not a player experience.

## opening.spec.ts

### 47. the investigator starts in a room with the view open

**What the test title asks for:** the investigator starts in a room with the view open.

**What it proves and cannot see:** The spawn algorithm made a test. The opening frame is a textured corridor (04).

### 48. the torch beam points away from the lens

**What the test title asks for:** the torch beam points away from the lens.

**What it proves and cannot see:** The beam cone is measured to the vertex; the visible result is the pale disc.

### 49. the walls stop a line of sight and a sound

**What the test title asks for:** the walls stop a line of sight and a sound.

**What it proves and cannot see:** Occlusion. The blocked sound is a low-pass on a synthesised beep.

### 50. a second contract is built on fresh geometry

**What the test title asks for:** a second contract is built on fresh geometry.

**What it proves and cannot see:** Determinism of generation. Fresh geometry of the same beige corridor.

### 51. an investigator who falls out of the world is put back on their feet

**What the test title asks for:** an investigator who falls out of the world is put back on their feet.

**What it proves and cannot see:** A rescue teleport — once the destination of collapsing corpses "forever on permadeath".

## perf.spec.ts

### 52. it reports what the frame costs on this machine

**What the test title asks for:** it reports what the frame costs on this machine.

**What it proves and cannot see:** The perf overlay string. Software renderer on a hosted runner: the number it reports is not the player's.

Fifty-two titles, read. The list is the product team's whole definition of
"working", and it is a good engineering list: every important state machine
has a witness, every persistence path a reload test. It is not a list of
experiences. Not one title contains the words "sees", "hears", "looks" or
"feels" in a way a player would mean them; the two that come closest — the
ghost portrait and the camera sound — are the two that failed at 27473ff.

## The coverage that is not there

- No test asserts that a torch-off frame is actually dark.
- No test asserts that the ghost mesh differs between two ghosts, or that the ghost is visible in a captured frame (the shots job is the only watcher, and it caught the empty portrait).
- No test asserts that a recorded sound from the manifest is played; the manifest itself says it never is.
- No test walks two human clients through the in-world co-op path (voice, crucifix relay, death spectating, payout split) as a single flow; the pieces are tested, the experience is not.
- No test looks at a screenshot and asks whether the room reads as a room.
- No test measures a real GPU; the only real-GPU datum is stale.
- No test would fail if the game shipped with the 30 ghosts sharing one model — because that is what ships.

The gaps in the test list are exactly the gaps in the product. This is not
a coincidence — it is the mechanism. What the machine can prove it builds
towards; what it cannot prove it never schedules. Volume 10 ends with the same
sentence as every volume before it, now backed by the project's own 52 titles:
the machine is real, the game is not there yet, and the queue does not end
here.

— End of Volume 10.

# VOLUME 11 — THE SAME CODE, A DIFFERENT NIGHT (CI 51222979075)

The critique was committed at e379bad and pushed. The only difference between
27473ff and e379bad is CRITIQUE.md and five lines of STATE.md — documentation,
zero source lines. CI run 51222979075 on e379bad produced the third set of
twelve pictures this critique has been able to read. If the code did not
change, the pictures should not have changed. They did, entirely. This volume
is about that.

## The run

- CI 51222979075, head e379bad (27473ff + CRITIQUE.md + STATE.md only). assets ✓, lint ✓, build ✓, shots ✓ (passes this time), verify ✗ — judged in Volume 12.
- Same source as run 50683559856, whose shots job failed on 09-ghost with "the ghost, manifested and in sight was not there (mode frozen)". This run's shots job passed with no missing subject.
- Different room: the floor plan shows HALLWAY top-left, BASEMENT top-centre with the BONE arrow and the red GHOST dot, FOYER right, LIVING ROOM bottom-left, GARAGE and KITCHEN bottom — a different layout, a different ghost room, a different ghost.
- Where the ghost comes from: src/game/session.ts:330 — this.rng = new Rng(Date.now() & 0xffffffff); this.match.seed = this.rng.int(1, 0x7fffffff). Every capture script run is a fresh night. The 12 shots are a random sample, not a fixed regression baseline.

That is the finding, and it is bigger than a flaky screenshot. The project's
only evidence pipeline photographs a different game each time it runs. A
passing shots job means "this seed looked fine", not "the pictures are right".
The same code that produced an empty room at 50683559856 produced a visible
ghost at 51222979075. Neither result says anything about the other; the gate
has no regression floor for the thing the game looks like.

## The twelve fresh pictures (run 51222979075) — judged, credit paid where earned

### Shot 01 — menu

Unchanged: UMBRA, six buttons, the resolution toast apologising first. Still an admin panel for a game that has not been art-directed.

### Shot 02 — lobby

Unchanged: invite code DUSWGH, three native dropdowns, one investigator row, rules prose. A form, as before.

### Shot 03 — shop

Unchanged: $250, nine cards (three cut off at the panel edge), paragraphs instead of object images.

### Shot 04 — HUD, first room

A bare beige corner with one door, a hard pale torch disc on the door, the ten-tile toolbelt with "F put the torch away" across it, the fourteen-item evidence audit. The walls are less textural than the previous run — a different seed, a different wall. Nothing in the frame says horror.

### Shot 05 — pause

Unchanged: breathing title, keybinding table, nerve prose.

### Shot 06 — objective: THE BONE

Real improvement: the bone is now a bone-shaped white object (a long shaft with two knobs) lying on a dark rug under the torch disc, and the ball sits top-left. The toast "Something is close" sits over the objective subtitle. The quest object finally reads as an object — at primitive fidelity, still a pale shape on a black rectangle. Credit: this is the first shot in three runs where an objective item is recognisable without a caption.

### Shot 07 — across the building

A bare room with a ceiling pendant that blows out a large white lamp-shape and scorches the ceiling around it — a highlight so over-exposed it reads as a bug, not as light. A large empty shelf-left frame and a doorway. Bots: Casey and Riley chat only ("It is here. Run!"). The room is emptier than the previous run's living room: a different seed.

### Shot 08 — torch off

The pendant is even brighter relative to the room: the ceiling is white-gold around the bulb, and the rest of the room remains readable with the torch off (prompt: "turn on the torch"). The darkness defect persists, unchanged, on new geometry.

### Shot 09 — the ghost (THE SHOT PASSES NOW)

The ghost is in frame: a translucent blue-grey hooded figure with a peak/cowl, a dark brow, two small round white eyes burning in a black hollow, a robe that thins at the centre and whitens at the hem (the fresnel), arms hanging as narrow tubes, standing in a dark doorway next to an empty shelf, lit by the torch disc. Three bots chat "It is here. Run!" over the bottom-left. This is a real improvement over the "^ ^" chevron slug of run 50506603562: it now reads as a hooded robe with eyes. It is still: one shared model for all thirty ghosts, a lathe-and-sphere figure with no hands, feet or cloth, a glow edge (fresnel) instead of shading, and the ghost stands in a plain doorway beside a bare shelf. The reference bar is a monster that makes you stop breathing. This makes you note that the eyes are round now.

### Shot 10 — journal

Six readings: ULTRAVIOLET found by investigator; GHOST WRITING found by investigator; SPIRIT BOX unreliable found by Casey; D.O.T.S. PROJECTOR unreliable found by Casey and Riley; FINGERPRINTS unreliable found by Casey. The header says "Look for: D.O.T.S. Projector · EMF Level 5 · Freezing Temperatures" — the board tells the player to look for an already-found-unreliable reading, and the bar is ~75% full. No IDENTIFY button this time (the run ended before naming). Still a spreadsheet; the unreliable markers are at least honest.

### Shot 11 — floor plan

A different building: HALLWAY, BASEMENT, FOYER, LIVING ROOM, GARAGE, KITCHEN; ladder glyph; gold TRUCK sticky note; purple BONE arrow in the basement; the red GHOST dot is in the basement with the bone. The plan again tells the player where the ghost is (omniscient leak), and the rectangles still float. The ghost dot makes the plan a cheat sheet.

### Shot 12 — results

GHOST Jinn, objective the bone, Medium, TIME 0m 15s, SURVIVORS 4 of 4, WALLET $250. Payout table: $240 + $0 + $108 + $70 + $36 = $454, "YOU WERE PAID $454". The wallet tile still says $250. The same self-contradiction as run 50683559856 — the screen says paid, the wallet did not take it (and the e2e test "expected 353 received 0" at the previous tip says the same). This is the single most reproduced defect in the evidence: three runs, three captures, the number the player checks disagrees with the number the game promised.

## What Volume 11 changes in the standing assessment

- Credit: the ghost in shot 09 is visibly better than the chevron-eyed slug; the objective bone in shot 06 is a recognisable object; shots job passed.
- The randomness finding outranks both: the evidence pipeline has no fixed seed, so every run photographs a different night (session.ts:330, Date.now() seed). The screenshot set is not a regression test — it is a raffle. A run that fails its shots and a run that passes cannot be compared.
- Still no: a dark torch-off frame (08), a second human in frame, a held tool, a van interior, a ghost distinguishable per roster entry, a resolved darkness/hunt free of the torch disc, a payout that reaches the wallet (12).
- Verify concluded FAIL: 4 validators, 7 red tests — and the failing set differs from run 50683559856 on the same source. Full verdict in Volume 12.

Same code. Different night. The volume of this critique that matters most is
now the one about how the project looks at itself: a screenshots job whose
subject changes every run cannot be the bar. Fix the seed first; then the
twelve pictures mean something; then the next volume can say whether they are
still ugly.

— End of Volume 11.

# VOLUME 12 — THE VERDICT OF 51222979075 (THE SAME CODE, DIFFERENT FAILURES)

Volume 11 was written while CI 51222979075 was still in flight and left its
verify verdict open, promising a Volume 12. The run has concluded: **FAIL**.
This volume closes the loop with the run's own artifacts — e2e-artifacts JSON
reports and the gate log — and the most important thing in it is not the count
of reds. It is that the reds are a _different set_ from the run before, on the
exact same source.

## What the run said, exactly

- CI 51222979075, head e379bad (27473ff + CRITIQUE.md + STATE.md only — zero source lines). assets ✓, lint ✓, build ✓, shots ✓, verify ✗, deploy skipped.
- Gate: "VERDICT: FAIL -- 4 validator(s) failed" — VAL-005, VAL-006, VAL-042, VAL-044.
- Per-validator test counts (e2e-artifacts JSON): VAL-005 20 tests / 2 failed; VAL-006 5 / 1; VAL-042 5 / 1; VAL-044 12 / 2; VAL-007 5 / 0; VAL-008 1 / 0; VAL-011 2 / 0; VAL-012 2 / 0. Seven red tests in total.
- Timings: VAL-006 274 s, VAL-042 457 s, VAL-044 517 s, VAL-005 1022 s. Total verify ~45 minutes — roughly half the 50683559856 run.

## The seven red tests of 51222979075, one by one

### contract.spec.ts:439 — "on the challenge tier the medicine does nothing and the dead stay dead"

**What the log says:** Expected: true. Received: false. Poll timed out at 90 s.

The same test that was red at 50683559856, still red at e379bad. The Challenge tier promise (no medication, permadeath) is the project's boldest sentence in HANDOFF and fails its own acceptance test in two consecutive runs. This is no longer a regression; it is a standing lie the docs tell.

### contract.spec.ts:593 — "a won contract pays exactly what the report says, and the night is not paid twice"

**What the log says:** Expected: 353. Received: 0.

The same zero-payout red as 50683559856, still red. The wallet does not take the money the report says was paid. The untracked wallet-storage.ts in the shared dark tree was written for exactly this; it is not in e379bad. The fresh results shot (Volume 11, shot 12) shows the same contradiction in the product: YOU WERE PAID $454 above WALLET $250.

### core-systems.spec.ts:232 — "the challenge tier hands the team the whole kit"

**What the log says:** expect(locator).toHaveClass(/active/) on locator("#hud") failed: received string "" after 150000 ms.

NEW red, not in 50683559856. The test that passed at 27473ff now fails at e379bad: after reload on the challenge kit path, #hud never becomes active within 150 s. Either the boot/reload flow became slower under the runner's load (the whole verify job ran in 45 min, half the previous run — more contention per leg) or the block is a real regression in the reload path. Triage rule from STATE.md applies: package it as tool-timing vs product, do not assume.

### multiplayer.spec.ts:221 — "the contract pays out once, and each machine takes only its own share"

**What the log says:** Expected: 353. Received: 0. Poll timeout 90 s.

The same guest-payout red as 50683559856. Two players, one machine paid nothing. The co-op product's money path is red two runs in a row.

### deep.spec.ts:955 — "a photograph puts the ghost orb on the board, and the camera puts nothing else there"

**What the log says:** Expected: false. Received: true.

NEW red, not in 50683559856. The camera put something on the board that it should not have — the orb-photography proof fails the negative half (camera puts nothing else there). HANDOFF.md boasts that the D.O.T.S. projector used to fabricate evidence and was fixed; the camera now fails its own "nothing else" pin.

### ghost-rules.spec.ts:378 — "the Demon's crucifix reaches further than the indicator"

**What the log says:** expect(received).toBeGreaterThan(4.8): received 0.11135276755527804.

NEW red, not in 50683559856. The Demon's rule says its crucifix reaches half again the indicator (4.8 m). Measured 0.111 — the ghost was nowhere near the crucifix radius, or the crucifix was not where the rule reads. Either the Demon rule is broken or the test scene went wrong under this seed. A 0.11 m reading against a 4.8 m expectation is not a margin miss; it is the feature not being there.

## The finding that outranks the seven reds: the failing set is not stable

Run 50683559856 failed: contract.spec:439, contract.spec:593, features.spec:128
(camera shutter), core-systems.spec:89 (tool selection stuck on crucifix),
multiplayer.spec:221, deep.spec:606 (upgraded tool null), plus shots (empty
ghost frame). Run 51222979075 fails: contract.spec:439, contract.spec:593,
core-systems.spec:232 (challenge kit hud), multiplayer.spec:221, deep.spec:955
(camera puts nothing else), ghost-rules.spec:378 (Demon crucifix 0.11 vs 4.8)
— and shots passed.

Exactly three of the reds are shared — contract.spec:439 (Challenge medicine),
contract.spec:593 (payout 0) and multiplayer.spec:221 (guest payout 0). Three
reds from the first run are green in the second without any source change —
features.spec:128 (camera shutter), core-systems.spec:89 (tool selection stuck
on crucifix) and deep.spec:606 (upgraded tool null) — and the empty ghost
portrait in shots is gone. Three tests that were green in the first run are
red in the second — core-systems.spec:232 (challenge kit hud), deep.spec:955
(camera puts nothing else on the board) and ghost-rules.spec:378 (the Demon's
crucifix measured 0.11 m against a 4.8 m rule). The source is identical
between the runs.

Two mechanisms explain the churn, and both are in the code already cited:

- **The seed.** session.ts:330 seeds every session from Date.now(). Every browser
  test that opens a contract gets a different building, ghost room, ghost and
  item placement. The Demon crucifix test measures a distance in a room the
  seed built; the camera test photographs a ghost the seed chose; "hud active"
  waits on a boot path whose load varies with the map it generated.
- **The runner.** Software rendering at ~1 fps with a 90–150 s poll ceiling; the
  same test can time out on one run and pass the next. The repo already has
  retries: 0 and a flake history (STATE.md).

This is the same disease as Volume 11's "same code, different night",
now confirmed at the gate level. The project's red/green signal is not a
function of the commit; it is a function of the run. A green verify on the
next push would prove only that the dice fell well, and a red would prove only
that they did not. The gate can report that _something_ is wrong; it cannot
report what, cannot confirm a fix, and cannot serve as a release condition for
a 60-minute loop. Before any claim about AAA, the proof machine needs a fixed
seed and a deterministic baseline: then red means bug and green means fixed.

## What Volume 12 changes in the standing assessment

- Run 51222979075: FAIL, 4 validators, 7 red tests — and the same two payout/medicine reds as 50683559856, plus three brand-new reds, with six previous reds turning green without a code change.
- The fresh shots job passed and the ghost appears in shot 09 (Volume 11) — but shots pass/fail is a raffle of the same seed; it is not evidence the ghost is fixed.
- The payout contradiction is now four-for-four across artifacts: e2e 50683559856, e2e 51222979075, results shot 50683559856, results shot 51222979075 ("paid $454" vs wallet $250). It is the single most reproduced defect in the repository.
- The Challenge-tier medicine red is three-for-three (49894438081, 50683559856, 51222979075).
- No source line has changed between the two most recent runs. Everything that moved between them moved because of Date.now() and the runner.
- Standing recommendation, sharpened by this run: fix the seed (session.ts:330) for capture and test boots; then stabilise the gate; then believe its verdicts. Until then every "green" is a coin landing.

The critique now has twelve volumes and three CI runs read end to end. They
tell one story: a machine that can prove its own consistency and cannot yet
prove its own product, losing its own verdicts to a clock seed. The next
volume writes itself when the seed is pinned and a run is green for the right
reason.

— End of Volume 12.

# APPENDIX — THE WHOLE DOCUMENT, HEADING BY HEADING

Every heading in this file, for the next reader who wants to jump straight
to a system. Generated from the document itself.

- **UMBRA — CRITIQUE**
- **The goal, restated so nobody drifts**
- **Verdict in one page**
- **The bar, dimension by dimension (unlimited height, no charity)**
  - Visual identity of the monster
  - Maps as authored places
  - Light as the product
  - Sound as evidence
  - Evidence you can see
  - Two humans, one room
  - Performance on the player's machine
  - Writing and voice
- **The twelve pictures (CI shots job, run 50506603562)**
  - Shot 01 — the menu
  - Shot 02 — the lobby
  - Shot 03 — the truck shop
  - Shot 04 — the HUD, first room
  - Shot 05 — the pause screen
  - Shot 06 — the objective item
  - Shot 07 — across the building
  - Shot 08 — torch off
  - Shot 09 — the ghost
  - Shot 10 — the evidence board
  - Shot 11 — the floor plan
  - Shot 12 — the results screen
- **The core loop, stage by stage, as a player lives it**
  - Boot and first frame
  - Menu
  - Lobby
  - Truck and shop
  - Entering the site
  - The investigation walk
  - Gathering evidence
  - Deduction
  - The hunt
  - Death
  - Naming and voting
  - Payout and results
  - Return to the truck / debrief
- **The thirteen tools, against their reference selves**
  - Flashlight (torch) — shop $30
  - EMF reader — shop $45
  - Spirit box — shop $50
  - Thermometer — shop $30
  - Salt — shop $15
  - UV light — shop $35
  - Video camera — shop $50
  - D.O.T.S. projector — shop $65
  - Candle / firelight — shop $15
  - Smudge sticks — shop shop
  - Crucifix — shop granted
  - Sanity pills — shop shop
  - Ghost writing book — shop shop
- **The thirty ghosts**
  - Aswang (aswang)
  - Banshee (banshee)
  - Dayan (dayan)
  - Deildegast (deildegast)
  - Demon (demon)
  - Deogen (deogen)
  - Gallu (gallu)
  - Goryo (goryo)
  - Hantu (hantu)
  - Jinn (jinn)
  - Kormos (kormos)
  - Mare (mare)
  - Moroi (moroi)
  - Myling (myling)
  - Obake (obake)
  - Obambo (obambo)
  - Oni (oni)
  - Onryo (onryo)
  - Phantom (phantom)
  - Poltergeist (poltergeist)
  - Raiju (raiju)
  - Revenant (revenant)
  - Shade (shade)
  - Spirit (spirit)
  - Thaye (thaye)
  - The Mimic (the_mimic)
  - The Twins (the_twins)
  - Wraith (wraith)
  - Yokai (yokai)
  - Yurei (yurei)
- **The eight locations**
  - 6 Tanglewood Drive (tanglewood)
  - Grafton Farmhouse (grafton)
  - Brownstone High School (brownstone)
  - Prison (prison)
  - Bleasdale Farmhouse (bleasdale)
  - Maple Lodge Campsite (maple_lodge)
  - Sunny Meadows Mental Institution (sunny_meadows)
  - Point Hope (point_hope)
- **The fourteen evidence types**
  - Evidence 1/14 — EMF Level 5 (via EMF reader)
  - Evidence 2/14 — Spirit Box (via spirit box)
  - Evidence 3/14 — Ultraviolet (via UV light)
  - Evidence 4/14 — D.O.T.S. Projector (via projector)
  - Evidence 5/14 — Ghost Writing (via writing book)
  - Evidence 6/14 — Freezing Temperatures (via thermometer)
  - Evidence 7/14 — Fingerprints (via UV light)
  - Evidence 8/14 — Ghost Orb (via video camera)
  - Evidence 9/14 — Flame (via candle)
  - Evidence 10/14 — Salt Disturbed (via salt)
  - Evidence 11/14 — Voodoo Doll (via the doll prop)
  - Evidence 12/14 — Footprints (via UV light)
  - Evidence 13/14 — Light Flicker (via house lights)
  - Evidence 14/14 — Smudge Burn (via smudge)
- **The 81-sound catalogue (on paper)**
  - Sound — door
  - Sound — doors
  - Sound — footsteps_carpet
  - Sound — footsteps
  - Sound — footstep
  - Sound — footsteps_concrete
  - Sound — footsteps_water
  - Sound — footsteps_mud
  - Sound — footsteps_snow
  - Sound — footsteps_pavement
  - Sound — footsteps_woods
  - Sound — footsteps_frozen
  - Sound — footsteps_hay
  - Sound — ghost_footstep_giant
  - Sound — ghost_footstep
  - Sound — ghost_footstep_golem
  - Sound — door_creak_open_close
  - Sound — door_open_creak
  - Sound — door_open_scary
  - Sound — door_close_creak
  - Sound — door_slam
  - Sound — door_shut
  - Sound — door_knock
  - Sound — door_lock
  - Sound — door_key
  - Sound — thud
  - Sound — thrown
  - Sound — fall_gravel
  - Sound — falling
  - Sound — fall_impact
  - Sound — fall
  - Sound — heartbeat_slow
  - Sound — heartbeat
  - Sound — heartbeat_fast
  - Sound — heartbeat_single
  - Sound — heart
  - Sound — heartbeat_inside
  - Sound — radio_terror
  - Sound — radio
  - Sound — radio_creepy
  - Sound — radio_static
  - Sound — radio_horror
  - Sound — radio_broken
  - Sound — radio_noise
  - Sound — click
  - Sound — click_classic
  - Sound — footsteps_wood
  - Sound — fallback
  - Sound — footsteps_tile
  - Sound — footsteps_carpet_exact
  - Sound — footsteps_gravel_exact
  - Sound — footsteps_gravel
  - Sound — whisper
  - Sound — spirit
  - Sound — whispers
  - Sound — throw
  - Sound — amb_house_settle
  - Sound — human
  - Sound — falls
  - Sound — amb_
- **The interface, element by element**
  - The two-letter toolbelt (FL EM SB TC SA UV VC DT GB CR)
  - The interaction prompt over the belt
  - The permanent evidence checklist (top-right)
  - The "NEXT —" hint line
  - Sanity/stamina/torch bars
  - The objective banner
  - Chat lines
  - The resolution toast
  - Dropdowns as the lobby's core controls
  - The journal spreadsheet
  - The floor-plan poster
  - The results receipt
  - Buttons
  - Type
- **Netcode, co-op and the bots that stand in for friends**
- **Performance: the budget is real, the machine is not**
- **Process: the verification machine and the game it cannot see**
- **The tree, file by file**
  - src/main.ts — 5,966 lines
  - src/game/level/props.ts — 3,900 lines
  - src/audio/synthesis.ts — 2,702 lines
  - src/game/ghosts/controller.ts — 2,474 lines
  - src/ui/ui.ts — 2,075 lines
  - src/game/level/generator.ts — 1,299 lines
  - src/game/level/rooms.ts — 1,268 lines
  - src/render/renderer.ts — 1,266 lines
  - src/game/equipment/system.ts — 1,204 lines
  - src/game/session.ts — 1,166 lines
  - src/audio/ambience.ts — 1,072 lines
  - src/bot/behaviour.ts — 931 lines
  - src/game/level/doors.ts — 906 lines
  - src/net/voice.ts — 871 lines
  - src/net/ws-transport.ts — 809 lines
  - src/net/trystero-transport.ts — 792 lines
  - src/game/contracts/finishing.ts — 767 lines
  - src/game/player/ghost-avatar.ts — 741 lines
  - src/game/ghosts/behaviours.ts — 736 lines
  - src/audio/engine.ts — 730 lines
  - src/game/economy/economy.ts — 729 lines
  - src/game/ghosts/rules.ts — 675 lines
  - src/game/data/maps.ts — 666 lines
  - src/game/level/materials.ts — 637 lines
  - src/game/voice/controller.ts — 620 lines
  - src/game/level/navgrid.ts — 619 lines
  - src/game/data/ghosts.ts — 573 lines
  - src/game/objectives/system.ts — 572 lines
  - src/game/audio-director/events.ts — 560 lines
  - src/ui/map.ts — 530 lines
  - src/game/economy/career.ts — 526 lines
  - src/game/audio-director/director.ts — 514 lines
  - src/audio/ghost-voices.ts — 511 lines
  - src/game/contracts/generator.ts — 496 lines
  - src/game/objectives/meshes.ts — 491 lines
  - src/game/rules/difficulty.ts — 463 lines
  - src/game/ghosts/util.ts — 439 lines
  - src/game/player/controller.ts — 425 lines
  - src/game/economy/upgrades.ts — 377 lines
  - src/net/protocol.ts — 373 lines
  - src/audio/spatial.ts — 369 lines
  - src/game/equipment/upgrades.ts — 364 lines
  - src/game/ghosts/evidence.ts — 350 lines
  - src/physics/world.ts — 350 lines
  - src/game/audio-director/loops.ts — 332 lines
  - src/game/ghosts/tells.ts — 323 lines
  - src/game/props/candle.ts — 307 lines
  - src/game/player/avatar.ts — 299 lines
  - src/game/level/types.ts — 289 lines
  - src/game/objectives/rules.ts — 289 lines
  - src/game/rules/reward.ts — 281 lines
  - src/game/props/doll.ts — 278 lines
  - src/game/deduction.ts — 257 lines
  - src/render/perf/lights.ts — 252 lines
  - src/game/objectives/item.ts — 250 lines
  - src/render/perf/scene.ts — 249 lines
  - src/game/props/thrown.ts — 244 lines
  - src/game/rules/wiring.ts — 224 lines
  - src/game/data/schema.ts — 222 lines
  - src/game/audio-director/mix.ts — 218 lines
  - src/core/types.ts — 213 lines
  - src/game/match.ts — 205 lines
  - src/game/ghosts/types.ts — 204 lines
  - src/game/economy/wallet-storage.ts — 202 lines
  - src/game/input.ts — 199 lines
  - src/render/perf/adapt.ts — 193 lines
  - src/game/ghosts/presence.ts — 192 lines
  - src/render/perf/budget.ts — 184 lines
  - src/game/data/equipment.ts — 170 lines
  - src/game/contracts/readings.ts — 169 lines
  - src/game/props/common.ts — 168 lines
  - src/render/perf/measure.ts — 163 lines
  - src/game/text/tools.ts — 160 lines
  - src/game/equipment/types.ts — 158 lines
  - src/game/text/howto.ts — 150 lines
  - src/game/contracts/types.ts — 135 lines
  - src/game/rules/challenge.ts — 135 lines
  - src/render/postfx.ts — 135 lines
  - src/audio/index.ts — 132 lines
  - src/game/text/hud.ts — 131 lines
  - src/game/data/evidence.ts — 128 lines
  - src/bot/bot.ts — 125 lines
  - src/game/sanity.ts — 124 lines
  - src/game/text/results.ts — 122 lines
  - src/game/props/ball.ts — 111 lines
  - src/game/text/index.ts — 108 lines
  - src/core/config.ts — 106 lines
  - src/game/ghosts/building.ts — 106 lines
  - src/game/text/menu.ts — 106 lines
  - src/audio/footsteps.ts — 104 lines
  - src/net/room.ts — 104 lines
  - src/game/data/lore.ts — 91 lines
  - src/game/text/career.ts — 82 lines
  - src/game/rules/tier.ts — 79 lines
  - src/game/text/toasts.ts — 77 lines
  - src/game/audio-director/voices.ts — 71 lines
  - src/audio/rng.ts — 68 lines
  - src/render/perf/overlay.ts — 67 lines
  - src/game/text/lobby.ts — 64 lines
  - src/game/ghosts/index.ts — 60 lines
  - src/game/economy/index.ts — 55 lines
  - src/game/props/manifest.ts — 53 lines
  - src/core/rng.ts — 52 lines
  - src/game/contracts/index.ts — 50 lines
  - src/game/rules/index.ts — 48 lines
  - src/game/text/shop.ts — 48 lines
  - src/game/text/journal.ts — 45 lines
  - src/game/text/pause.ts — 45 lines
  - src/game/text/evidence.ts — 40 lines
  - src/game/text/objectives.ts — 40 lines
  - src/game/objectives/index.ts — 36 lines
  - src/render/perf/index.ts — 32 lines
  - src/core/math.ts — 27 lines
  - src/game/level/index.ts — 26 lines
  - src/game/text/map.ts — 26 lines
  - src/game/text/common.ts — 25 lines
  - src/game/text/loading.ts — 23 lines
  - src/game/equipment/index.ts — 22 lines
  - src/game/audio-director/index.ts — 21 lines
  - src/game/props/index.ts — 18 lines
  - src/game/text/reward.ts — 18 lines
  - src/game/data/index.ts — 16 lines
  - src/bot/index.ts — 8 lines
  - src/game/voice/index.ts — 7 lines
- **What "done" would have to mean (the ship-blockers)**
- **Appendix — evidence index**
- **VOLUME 2 — THE RUN THAT FAILED ITSELF (CI 50683559856)**
- **What the run actually said**
- **The seven red tests, one by one**
  - contract.spec.ts:439 — "on the challenge tier the medicine does nothing and the dead stay dead"
  - contract.spec.ts:593 — "a won contract pays exactly what the report says, and the night is not paid twice"
  - features.spec.ts:128 — "a tool in the hand makes a sound"
  - core-systems.spec.ts:89 — "every tool in the loadout can be selected"
  - multiplayer.spec.ts:221 — "the contract pays out once, and each machine takes only its own share"
  - deep.spec.ts:606 — "a bought upgrade changes the tool in a live contract"
- **The shots job failed by photographing nothing**
- **The twelve fresh pictures (run 50683559856) — what changed and what did not**
  - Shot 01 — menu
  - Shot 02 — lobby
  - Shot 03 — shop
  - Shot 04 — HUD, first room
  - Shot 05 — pause
  - Shot 06 — objective
  - Shot 07 — across the building
  - Shot 08 — torch off
  - Shot 09 — the ghost (THE FAILED SHOT)
  - Shot 10 — journal
  - Shot 11 — floor plan
  - Shot 12 — results
- **What the failure run says about the project's state**
- **The uncommitted wave — what it claims, and what must be proven**
- **The 50 acceptance criteria — audited against the run**
  - AC-001 — FAIL / NOT FRESH (run 50683559856)
  - AC-002 — FAIL / NOT FRESH (run 50683559856)
  - AC-003 — FAIL / NOT FRESH (run 50683559856)
  - AC-004 — FAIL / NOT FRESH (run 50683559856)
  - AC-005 — FAIL / NOT FRESH (run 50683559856)
  - AC-006 — FAIL / NOT FRESH (run 50683559856)
  - AC-007 — FAIL / NOT FRESH (run 50683559856)
  - AC-008 — FAIL / NOT FRESH (run 50683559856)
  - AC-009 — passing at 27473ff per the gate
  - AC-010 — passing at 27473ff per the gate
  - AC-011 — passing at 27473ff per the gate
  - AC-012 — passing at 27473ff per the gate
  - AC-013 — FAIL / NOT FRESH (run 50683559856)
  - AC-014 — passing at 27473ff per the gate
  - AC-015 — passing at 27473ff per the gate
  - AC-016 — passing at 27473ff per the gate
  - AC-017 — FAIL / NOT FRESH (run 50683559856)
  - AC-018 — passing at 27473ff per the gate
  - AC-019 — passing at 27473ff per the gate
  - AC-020 — passing at 27473ff per the gate
  - AC-021 — passing at 27473ff per the gate
  - AC-022 — FAIL / NOT FRESH (run 50683559856)
  - AC-023 — FAIL / NOT FRESH (run 50683559856)
  - AC-024 — FAIL / NOT FRESH (run 50683559856)
  - AC-025 — FAIL / NOT FRESH (run 50683559856)
  - AC-026 — passing at 27473ff per the gate
  - AC-027 — FAIL / NOT FRESH (run 50683559856)
  - AC-028 — FAIL / NOT FRESH (run 50683559856)
  - AC-029 — passing at 27473ff per the gate
  - AC-030 — passing at 27473ff per the gate
  - AC-031 — passing at 27473ff per the gate
  - AC-032 — passing at 27473ff per the gate
  - AC-033 — FAIL / NOT FRESH (run 50683559856)
  - AC-034 — passing at 27473ff per the gate
  - AC-035 — passing at 27473ff per the gate
  - AC-036 — FAIL / NOT FRESH (run 50683559856)
  - AC-037 — passing at 27473ff per the gate
  - AC-038 — FAIL / NOT FRESH (run 50683559856)
  - AC-039 — FAIL / NOT FRESH (run 50683559856)
  - AC-040 — FAIL / NOT FRESH (run 50683559856)
  - AC-041 — passing at 27473ff per the gate
  - AC-042 — passing at 27473ff per the gate
  - AC-043 — FAIL / NOT FRESH (run 50683559856)
  - AC-044 — passing at 27473ff per the gate
  - AC-045 — passing at 27473ff per the gate
  - AC-046 — passing at 27473ff per the gate
  - AC-047 — passing at 27473ff per the gate
  - AC-048 — passing at 27473ff per the gate
  - AC-049 — passing at 27473ff per the gate
  - AC-050 — passing at 27473ff per the gate
- **The 44 validators — what each one actually proves**
  - VAL-001 — node_modules/typescript/bin/tsc --noEmit
  - VAL-002 — node_modules/eslint/bin/eslint.js .
  - VAL-003 — node_modules/prettier/bin/prettier.cjs --check .
  - VAL-004 — node_modules/vite/bin/vite.js build
  - VAL-005 — tools/gravitas-e2e.mjs e2e/contract.spec.ts e2e/features.spec.ts e2e/coop-menu.spec.ts
  - VAL-006 — tools/gravitas-e2e.mjs e2e/core-systems.spec.ts
  - VAL-007 — tools/gravitas-e2e.mjs e2e/opening.spec.ts
  - VAL-008 — tools/gravitas-e2e.mjs e2e/perf.spec.ts
  - VAL-009 — tools/run-inspect.mjs tools/inspect-audio.ts
  - VAL-010 — tools/run-inspect.mjs tools/inspect-rules.ts
  - VAL-011 — tools/gravitas-e2e.mjs e2e/map.spec.ts
  - VAL-012 — tools/gravitas-e2e.mjs e2e/look.spec.ts
  - VAL-013 — tools/run-inspect.mjs tools/inspect-payout.ts
  - VAL-014 — tools/run-inspect.mjs tools/inspect-tier.ts
  - VAL-015 — tools/run-inspect.mjs tools/inspect-ghosts.ts
  - VAL-016 — tools/run-inspect.mjs tools/inspect-net.ts
  - VAL-017 — tools/run-inspect.mjs tools/inspect-bots.ts
  - VAL-018 — tools/run-inspect.mjs tools/inspect-career.ts
  - VAL-019 — tools/run-inspect.mjs tools/inspect-objectives.ts
  - VAL-020 — tools/run-inspect.mjs tools/inspect-audio-director.ts
  - VAL-021 — tools/run-inspect.mjs tools/inspect-lights.ts
  - VAL-022 — tools/run-inspect.mjs tools/inspect-sounds.ts
  - VAL-023 — tools/check-data.mjs
  - VAL-024 — tools/run-inspect.mjs tools/inspect-identify.ts
  - VAL-025 — tools/run-inspect.mjs tools/inspect-levels.ts
  - VAL-026 — tools/run-inspect.mjs tools/inspect-boot.ts
  - VAL-027 — tools/run-inspect.mjs tools/inspect-ui.ts
  - VAL-028 — tools/run-inspect.mjs tools/inspect-contracts.ts
  - VAL-029 — tools/run-inspect.mjs tools/inspect-perf.ts
  - VAL-030 — tools/run-inspect.mjs tools/inspect-governor.ts
  - VAL-031 — tools/run-inspect.mjs tools/inspect-lore.ts
  - VAL-032 — tools/run-inspect.mjs tools/inspect-text.ts
  - VAL-033 — tools/run-inspect.mjs tools/inspect-equipment.ts
  - VAL-034 — tools/run-inspect.mjs tools/inspect-beds.ts
  - VAL-035 — tools/run-inspect.mjs tools/inspect-relay.ts
  - VAL-036 — tools/run-inspect.mjs tools/inspect-placement.ts
  - VAL-037 — tools/run-inspect.mjs tools/inspect-hunt.ts
  - VAL-038 — tools/run-inspect.mjs tools/inspect-sanity.ts
  - VAL-039 — tools/run-inspect.mjs tools/inspect-level.ts
  - VAL-040 — tools/run-inspect.mjs tools/inspect-ghost-los.ts
  - VAL-041 — tools/run-inspect.mjs tools/inspect-voice.ts
  - VAL-042 — tools/gravitas-e2e.mjs e2e/multiplayer.spec.ts
  - VAL-043 — tools/run-inspect.mjs tools/inspect-player.ts
  - VAL-044 — tools/gravitas-e2e.mjs e2e/ghost-rules.spec.ts e2e/deep.spec.ts
- **The 52 browser tests — every one, read against the player**
  - contract.spec.ts — 12 tests
  - coop-menu.spec.ts — 4 tests
  - core-systems.spec.ts — 5 tests
  - deep.spec.ts — 5 tests
  - features.spec.ts — 4 tests
  - ghost-rules.spec.ts — 7 tests
  - look.spec.ts — 2 tests
  - map.spec.ts — 2 tests
  - multiplayer.spec.ts — 5 tests
  - opening.spec.ts — 5 tests
  - perf.spec.ts — 1 test
- **The 31 inspectors — the floor of proof, and its ceiling**
  - inspect-audio-director.ts — continuous layers and event mapping
  - inspect-audio.ts — how far a sound carries
  - inspect-beds.ts — per-location ambience beds
  - inspect-boot.ts — module graph and boot calls
  - inspect-bots.ts — AI investigators
  - inspect-career.ts — career record and money
  - inspect-contracts.ts — contract generator and proofs
  - inspect-equipment.ts — crucifix, salt, medicine
  - inspect-ghost-los.ts — line of sight against floor boxes
  - inspect-ghosts.ts — each ghost plays its description
  - inspect-governor.ts — adaptive resolution governor
  - inspect-hunt.ts — the hunt and its patience
  - inspect-identify.ts — ghosts the board cannot name
  - inspect-level.ts — spawn and sightlines
  - inspect-levels.ts — eight maps: rooms, lights, doors, reachability
  - inspect-lights.ts — light rig of every map
  - inspect-lore.ts — ghost words vs code
  - inspect-net.ts — room, ledger, handover
  - inspect-objectives.ts — contract kinds and finish rules
  - inspect-payout.ts — split, breakdown, wallet
  - inspect-perf.ts — frame budget on every map
  - inspect-placement.ts — objective item placement
  - inspect-player.ts — landing, crouch, where the dead rest
  - inspect-relay.ts — crucifix reaches host, placement, overlay
  - inspect-rules.ts — roster promises and two ghosts driven
  - inspect-sanity.ts — sanity balance
  - inspect-sounds.ts — every sound the game asks for
  - inspect-text.ts — every word, key, lore
  - inspect-tier.ts — tier reaching gear, readings, kit
  - inspect-ui.ts — the interface and the page
  - inspect-voice.ts — push-to-talk without a browser
- **HANDOFF.md "What is playable right now" — claim by claim**
  - Create or join a room
  - Walk, sprint, crouch
  - Investigate with **13 tools**: torch, EMF reader, spirit box, thermometer, UV
  - A **host-authoritative ghost** — one of **30** — roams, stalks, hunts, throws
  - Deduce the ghost from the **evidence board**. There are **14 evidence types**,
  - Earn money
  - The tools fight back
  - The ghosts play differently
  - The ghost reads on screen
  - One investigator's tools reach the ghost
  - push-to-talk voice chat
  - The **opening** puts the investigator in the room nearest the van, on the grou
  - Walls muffle sound
  - Difficulty tiers plus **Challenge** (permadeath, full loadout, an enraged ghos
  - The tier the lobby chose is the tier the room plays
  - The truck hands out a crucifix
  - One tier table
  - Challenge is real
  - The career record
  - Seven kinds of contract
  - The room changes hands
  - The crucifix burns down
  - The relay keeps the room honest
  - The words come from one place
  - Objective items
  - An **audio director** runs the continuous layers (the EMF buzz climbing with t
  - The night is framed by sound
  - The room reacts to the state of the night
  - The placement is the host's
  - The building is the night its seed names
  - The **ghost has a body**: a hooded dark figure with two cold eyes in the hollo
  - The **building can be read**: the floor plan (M) is drawn from the level's own
  - The **picture answers the fear**: the grain moves, the corners close in, the c
  - The **board says what to look for**: the evidence board narrows the roster wit
  - The nerve is the clock
  - Every room is lit
  - The night is paid for
  - The host owns the outcome
  - The tier reaches the game
  - The ghost rules now cover every ghost whose description promises something the
  - The ghost's throws are heard and cost the investigator their nerve, and the ob
  - The ghost's tells are the world's own events: the ball it pushes, the flame it
  - The ghost's visibility follows the rules its own description gives it - the Go
  - The upgrade catalogue is written twice, once for the shop and once for the too
  - The catalogue names 81 recorded sounds and the full pull publishes them, but t
  - The frame rate on real GPU hardware has been measured once: 40 fps, 25 ms a fr
  - `src/core` — shared types, events, seeded RNG, tuning constants
  - `src/render` — renderer, post-processing chain, night sky
  - `src/physics` — Rapier world, character controller, occlusion tests
  - `src/net` — transport abstraction, Trystero and relay transports, voice chat
  - `src/game` — match state, session authority, deduction
  - `src/game/level` — the building generator, the nav grid and the props
  - `src/game/equipment` — the tools, their upgrades and what they do
  - `src/game/economy` — money, shop, upgrades
  - `src/game/data` — the 30-ghost roster, the evidence matrix, equipment, the 8 m
  - `src/game/text` — the text layer: every word the game shows
  - `src/game/rules` — the tier table, the challenge rules and the payout
  - `src/game/audio-director` — the continuous layers and the world-event sounds
  - `src/game/objectives` — the kinds of contract and the rules that finish them
  - `src/game/contracts` — the contract generator and the four proofs
- **The two honest sentences in the repo**
- **The verdict at 27473ff**
- **VOLUME 3 — THE CODE CENSUS AND THE SOUND THAT IS NOT THERE**
- **The census in numbers**
- **THE AUDIO TRUTH: 81 sounds catalogued, 0 recorded sounds heard**
  - What the recorded catalogue contains (and never plays)
  - The 10 sounds with no recording at all (missing[], verbatim reasons)
- **The largest files — six autopsies**
  - src/main.ts — 5,754 lines
  - src/game/level/props.ts — 3,764 lines
  - src/audio/synthesis.ts — 2,387 lines
  - src/game/ghosts/controller.ts — 2,309 lines
  - src/ui/ui.ts — 1,930 lines
  - src/game/level/generator.ts — 1,221 lines (+ rooms.ts 1,176, doors.ts 846)
- **The code smells that are actually in the tree**
- **What the census says about the goal**
- **VOLUME 4 — THE WORDS, THE ROOMS, THE SCARS**
- **Every room archetype the generator claims (and what only a floor plan has ever shown)**
  - foyer — tanglewood, grafton, brownstone, prison, bleasdale, maple_lodge, sunny_meadows, point_hope · 8 room(s) · 6×5 m/6×6 m/8×7 m/8×6 m/7×6 m/10×8 m · connects: hallway, living_room, kitchen, stairwell, principal_office, guard_office, path, reception, campsite, nurse_station
  - hallway — tanglewood, grafton, brownstone, prison, bleasdale, maple_lodge, sunny_meadows, point_hope · 16 room(s) · 12×3 m/16×3 m/14×3 m/10×3 m · connects: foyer, living_room, kitchen, hobby_room, bedroom, bathroom, utility_room, work_room, library, hallway, classroom, cafeteria, locker_room, science_lab, gym, stairwell, cell_block, visitation_room, infirmary, pantry, laundry_room, attic, reception, cabin, ward, dormitory, day_room, dining_room, study
  - stairwell — grafton, point_hope · 2 room(s) · 5×5 m · connects: foyer, hallway, attic, basement
  - living_room — declared, never placed in any map spec
  - kitchen — grafton, bleasdale · 2 room(s) · 7×6 m · connects: utility_room, hallway, foyer, pantry
  - dining_room — declared, never placed in any map spec
  - bedroom — declared, never placed in any map spec
  - master_bedroom — point_hope · 1 room(s) · 7×6 m · connects: hallway, bathroom
  - bathroom — bleasdale, point_hope · 3 room(s) · 4×3 m/5×4 m · connects: hallway, laundry_room, master_bedroom
  - study — point_hope · 1 room(s) · 6×5 m · connects: hallway, dining_room, attic
  - library — brownstone · 1 room(s) · 10×8 m · connects: hallway, principal_office
  - hobby_room — declared, never placed in any map spec
  - work_room — declared, never placed in any map spec
  - attic — grafton, point_hope · 2 room(s) · 9×7 m/8×7 m · connects: stairwell, work_room, library, hallway, study
  - basement — bleasdale · 1 room(s) · 9×7 m · connects: stable, laundry_room
  - garage — declared, never placed in any map spec
  - utility_room — grafton · 1 room(s) · 5×4 m · connects: kitchen, hallway
  - laundry_room — bleasdale · 1 room(s) · 5×4 m · connects: kitchen, bathroom
  - pantry — declared, never placed in any map spec
  - classroom — brownstone · 8 room(s) · 9×7 m · connects: hallway, locker_room
  - science_lab — brownstone · 1 room(s) · 10×8 m · connects: hallway, classroom
  - gym — declared, never placed in any map spec
  - principal_office — brownstone · 1 room(s) · 7×6 m · connects: foyer, library
  - cafeteria — declared, never placed in any map spec
  - locker_room — brownstone · 1 room(s) · 8×6 m · connects: classroom, gym, hallway
  - cell_block — declared, never placed in any map spec
  - cell — declared, never placed in any map spec
  - guard_office — prison · 1 room(s) · 6×5 m · connects: foyer, security_office
  - warden_office — prison · 1 room(s) · 7×6 m · connects: security_office, visitation_room
  - visitation_room — prison · 1 room(s) · 8×7 m · connects: warden_office, hallway
  - infirmary — prison · 1 room(s) · 8×6 m · connects: hallway, warden_office
  - security_office — prison · 1 room(s) · 6×5 m · connects: guard_office, warden_office
  - yard — declared, never placed in any map spec
  - barn — bleasdale · 1 room(s) · 14×12 m · connects: stable, hayloft, chicken_coop
  - stable — declared, never placed in any map spec
  - greenhouse — bleasdale · 1 room(s) · 10×8 m · connects: chicken_coop, laundry_room
  - chicken_coop — bleasdale · 1 room(s) · 6×5 m · connects: greenhouse, barn
  - hayloft — declared, never placed in any map spec
  - campsite — maple_lodge · 2 room(s) · 14×12 m · connects: campfire, path, foyer
  - campfire — declared, never placed in any map spec
  - cabin — declared, never placed in any map spec
  - tent — declared, never placed in any map spec
  - reception — maple_lodge · 1 room(s) · 8×7 m · connects: foyer, hallway, bathroom
  - path — declared, never placed in any map spec
  - ward — declared, never placed in any map spec
  - dormitory — declared, never placed in any map spec
  - day_room — sunny_meadows · 2 room(s) · 12×10 m · connects: hallway, dormitory, courtyard
  - operating_room — sunny_meadows · 1 room(s) · 12×10 m · connects: nurse_station, morgue
  - morgue — sunny_meadows · 1 room(s) · 8×7 m · connects: operating_room, basement
  - courtyard — declared, never placed in any map spec
  - nurse_station — sunny_meadows · 1 room(s) · 7×6 m · connects: foyer, operating_room, ward
- **The words — every text key the game owns**
  - career.ts — 25 keys
  - common.ts — 5 keys
  - evidence.ts — 14 keys
  - howto.ts — 76 keys
  - hud.ts — 55 keys
  - index.ts — 0 keys
  - journal.ts — 14 keys
  - loading.ts — 6 keys
  - lobby.ts — 24 keys
  - map.ts — 8 keys
  - menu.ts — 40 keys
  - objectives.ts — 12 keys
  - pause.ts — 19 keys
  - results.ts — 50 keys
  - reward.ts — 3 keys
  - shop.ts — 16 keys
  - toasts.ts — 33 keys
  - tools.ts — 68 keys
- **The scars — STATE.md defect chronicle**
  - - **Working tree is dirty**: 73 modified files (+5265/−924) + 9 untracked
  - | VAL-005 | `e2e/contract.spec.ts:433` Challenge medicine | sanity +30.0 on pill, expected ≤1 (AC-033)
  - | VAL-005 | `e2e/features.spec.ts:38` objective item placement | two clients disagree (y 1.21 vs 1.09; retry
  - | VAL-005 | `e2e/contract.spec.ts:725` pause menu | `.panel-foot` intercepts `#btn-leave-contra
  - | VAL-006 | `e2e/core-systems.spec.ts:205` Challenge kit | inventory has flashlight, wallet `owned=0`
  - | VAL-006 | `e2e/deep.spec.ts:187` witnessed tell | Historical: never reaches journal (300s tim
  - | VAL-006 | `e2e/ghost-rules.spec.ts:446` remote crucifix | host never registers it (0 after 90s)
  - | VAL-008 | `e2e/perf.spec.ts:31` perf overlay | text `3 fps 295.8 ms` lacks `/frame` and `J
  - | Loadout/shop persistence | ⚠ broken at HEAD for Challenge kit wallet (VAL-006); fix cla
  - | Enter site / spawn sightline | works (VAL-007/009/010 green at HEAD)
  - | Evidence loop (13 tools, 14 evidence) | mostly works; witnessed-tell journal path broken at HEAD (VA
  - | Hunt / sanity / crucifix-defense | ⚠ solo crucifix works; **remote (other player's) crucifix br
  - | Challenge medicine rule | ⚠ broken at HEAD: pill still restores +30 (VAL-005)
  - | Objective item placement | ⚠ broken at HEAD: per-client nondeterminism (VAL-005)
  - | Pause menu leave | ⚠ click intercepted (VAL-005, flaky)
  - | Perf overlay | ⚠ text format mismatch (VAL-008)
  - - **CORRECTION:** placement lane claimed clients never receive ghostId.
  - - **Trystero P2P messages dead** (exact patch designed): `msgWire()` mirror
  - - **Ghost LOS always false** on generated levels (XZ-only vs floor slabs):
  - - **Ghost engine defects:** Revenant far-speed unreachable (targetId always
  - - Historical: **Timeout budgets:** VAL-005 needs 21000s (declared 2100), VAL-006 18000
  - - **Economy:** grantKit refill `per`→`count*per` (destroys paid uses today);
  - - **Controller:** vertical unswept (desired.y=0) + dead-body sink loop
  - - **Crucifix spent path OK** (burn-down nulls holderPos same tick, host
  - - **Contracts proofs:** hauntable/paid/board/camera/smudge designs ready
  - - **Bots:** lastGhostPos never assigned; pill restore clobbered by bot.ts:87
  - - **Text:** full key-assignment table ready; howto+pause torch sentence
  - - **Docs counts:** 30 inspectors, 456 keys, 81 sounds (was 28 / 317 / 84 in the docs).
  - - **Match pool:** works; duplicated OBJECTIVE_ORDER drift risk only.
  - - **Floor plan:** works; markers not floor-filtered, no stairs drawn,
  - - **Capture-shots:** shots 06/09-12 evaluate-staged; 48.7s blind sleeps;
  - - **Schema guards:** import data ToolId union (not core string) in
  - - **Relay:** identity spoof (msg.id trusted) design queued.
  - - **Scratch:** `tools/_scratch-lie/` = abandoned src copy, gitignored,
  - - **Helpers:** pinGhost constant-value + silent-empty-roster risks;
  - **Tools:** JSON per-test reports wired gate→CI artifacts (`617ee6e`,
  - wired. **Economy:** sell() ruled dead code → deletion briefed;
  - **Art:** urn shards + relic seal eyes wired; every map ambience bed
  - signal chains). **Tools:** capture-shots failures all named+bounded;
- **The CI ledger — every recorded run**
  - Run 49894438081 — 2026-12-16 — HEAD 3829ed6
  - Run 50207788314 — ~2026-12-18 — HEAD 111d2f3
  - Run 50278336228 — 2026-12-18 — 77b6cbf
  - Run 50287288483 — 2026-12-18 — 5eb07a2
  - Run 50353154407 — 2026-12-18 — 75df8ee
  - Run 50451836586/50483784701/50488476920 — 2026-12-19 — feat/studio-round
  - Run 50506603562 — 2026-12-19 — bc12a40
  - Run 50683559856 — 2026-12-20/21 — 27473ff (round 95)
- **The defect-classes that keep returning**
- **Where the goal actually stands**
- **VOLUME 5 — THE SPEC AUDIT, AND THE 1,917 PROOFS**
- **The design spec — promise by promise**
  - "complete, replayable Phasmophobia loop … escape in the van with loss states (death, failed objective, timeout)"
  - "Multiplayer for friends over the web … works from a static host with no game server"
  - "Realism-first rendering and audio. Photogrammetry-derived PBR surfaces, physically-plausible lighting and material response, real recorded sound, spatial audio"
  - "60fps at 1080p on integrated GPU at Medium quality"
  - "Doors are kinematic bodies on a hinge (revolute joint) so they swing with inertia and can be blocked by a body — matching Phasmophobia's door-shove behaviour."
  - "Ghosts have no collider (they pass through walls) but their presence is simulated as a moving audio source + a cold-spot temperature field."
  - "Post chain … film grain (animated), vignette, chromatic aberration that scales with _inverse sanity_, subtle barrel distortion at very low sanity, and a desaturating/warping 'hallucination' mode."
  - "Procedural synthesis (Web Audio nodes, no samples) for the signature Phasmophobia sounds: EMF rising buzz, spirit box carrier … heartbeat, breathing, sanity drone, static burst, camera shutter, UV hum, DOTS projection shimmer, crucifix burn hiss."
  - "Sampled ambience from mixkit: wind, rain, thunder, distant creaks, house settling, glass, impacts, footsteps, screams, whispers."
  - "Per-ghost finite state machine over: roam → stalk → hunt → retreat → event. … killing (damage → death → body on floor)."
  - "Per-ghost modifiers (from data): speed, aggression, hunt sanity threshold, ability flags (hideFromSpiritBox, onlyMovesWhenUnobserved, stealsSalt, mimicsVoice, invisibleToCamera, drainsSanity, onlyMovesInDark, killsFromCamera) and the evidence table that drives what each tool reports."
  - "Difficulty: Easy / Medium / Insane scale ghost aggression, hunt rate, evidence rarity, and item durability. Challenge = permadeath (no respawn, full-ghost loadout) as in the original."
  - "Agents work in parallel; they code against these interfaces, not against each other's files. No module may import from another agent's directory except the published interface file."
  - "src/core/types.ts uses string aliases for these (ToolId, EvidenceId, GhostId) to avoid circular imports"
  - "Not a commercial release: no accounts, no payments, no anti-cheat."
- **The proof ledger — every inspector assertion, as captured**
  - inspect-audio-director.ts — 44 ok, 0 FAIL, exit 0
  - inspect-audio.ts — 58 ok, 0 FAIL, exit 0
  - inspect-beds.ts — 54 ok, 0 FAIL, exit 0
  - inspect-boot.ts — 14 ok, 0 FAIL, exit 0
  - inspect-bots.ts — 44 ok, 0 FAIL, exit 0
  - inspect-career.ts — 59 ok, 0 FAIL, exit 0
  - inspect-contracts.ts — 45 ok, 0 FAIL, exit 0
  - inspect-equipment.ts — 36 ok, 0 FAIL, exit 0
  - inspect-ghost-los.ts — 9 ok, 0 FAIL, exit 0
  - inspect-ghosts.ts — 259 ok, 0 FAIL, exit 0
  - inspect-governor.ts — 12 ok, 0 FAIL, exit 0
  - inspect-hunt.ts — 6 ok, 0 FAIL, exit 0
  - inspect-identify.ts — 0 ok, 0 FAIL, exit 0
  - inspect-level.ts — 0 ok, 0 FAIL, exit 0
  - inspect-levels.ts — 0 ok, 0 FAIL, exit 0
  - inspect-lights.ts — 0 ok, 0 FAIL, exit 0
  - inspect-lore.ts — 230 ok, 0 FAIL, exit 0
  - inspect-net.ts — 160 ok, 0 FAIL, exit 0
  - inspect-objectives.ts — 54 ok, 0 FAIL, exit 0
  - inspect-payout.ts — 47 ok, 0 FAIL, exit 0
  - inspect-perf.ts — 358 ok, 0 FAIL, exit 0
  - inspect-placement.ts — 4 ok, 0 FAIL, exit 0
  - inspect-player.ts — 30 ok, 0 FAIL, exit 0
  - inspect-relay.ts — 102 ok, 0 FAIL, exit 0
  - inspect-rules.ts — 53 ok, 0 FAIL, exit 0
  - inspect-sanity.ts — 0 ok, 0 FAIL, exit 0
  - inspect-sounds.ts — 0 ok, 0 FAIL, exit 0
  - inspect-text.ts — 56 ok, 0 FAIL, exit 0
  - inspect-tier.ts — 133 ok, 0 FAIL, exit 0
  - inspect-ui.ts — 15 ok, 0 FAIL, exit 0
  - inspect-voice.ts — 35 ok, 0 FAIL, exit 0
- **VOLUME 6 — THE REFERENCE AUDIT (MECHANICS.MD AGAINST THE PRODUCT)**
- **What the reference is, and how good it is**
- **Deliberate deviations — the reference's own confessions**
  - 1. Roster size
  - 2. Hantu stealing salt
  - 3. Myling mimicking voices
  - 4. Invisible to camera
  - 5. Demon flickering lights
  - 6. Deogen and crucifixes
  - 7. The Twins as two entities
  - 8. Yokai draining sanity at range
  - 9. Extra evidence rows
  - 10. Batteries
- **Reference vs shop (shot 03, run 50683559856)**
- **The standard kit — doc vs pause screen (shots 05, 04)**
- **The final scoreboard**
- **Standing method (for Volume 7 onward)**
- **VOLUME 7 — THE ASSET LEDGER (WHAT SHIPS, WHAT IS PROMISED, WHAT IS "MODELS/ EMPTY")**
- **The ledger in numbers**
- **The 10 missing sounds, and the substitutes that will never be heard**
  - footsteps_wood
  - footsteps_tile
  - footsteps_carpet_exact
  - footsteps_gravel_exact
  - whisper
  - chair_scrape
  - object_throw
  - ball_rolling
  - house_settling
  - body_fall
- **The licence ledger reads clean**
- **VOLUME 8 — THE EXPORT LEDGER AND THE FIRST TEN MINUTES**
- **The export ledger — 896 exported names**
  - src/audio/ambience.ts — 11 exports
  - src/audio/engine.ts — 1 export
  - src/audio/footsteps.ts — 5 exports
  - src/audio/ghost-voices.ts — 12 exports
  - src/audio/index.ts — 7 exports
  - src/audio/rng.ts — 5 exports
  - src/audio/spatial.ts — 16 exports
  - src/audio/synthesis.ts — 57 exports
  - src/bot/behaviour.ts — 5 exports
  - src/bot/bot.ts — 4 exports
  - src/bot/index.ts — 2 exports
  - src/core/config.ts — 2 exports
  - src/core/math.ts — 5 exports
  - src/core/rng.ts — 2 exports
  - src/core/types.ts — 24 exports
  - src/game/audio-director/director.ts — 5 exports
  - src/game/audio-director/events.ts — 11 exports
  - src/game/audio-director/index.ts — 10 exports
  - src/game/audio-director/loops.ts — 9 exports
  - src/game/audio-director/mix.ts — 10 exports
  - src/game/audio-director/voices.ts — 5 exports
  - src/game/contracts/finishing.ts — 7 exports
  - src/game/contracts/generator.ts — 4 exports
  - src/game/contracts/index.ts — 13 exports
  - src/game/contracts/readings.ts — 7 exports
  - src/game/contracts/types.ts — 7 exports
  - src/game/data/equipment.ts — 3 exports
  - src/game/data/evidence.ts — 3 exports
  - src/game/data/ghosts.ts — 4 exports
  - src/game/data/index.ts — 0 exports
  - src/game/data/lore.ts — 2 exports
  - src/game/data/maps.ts — 4 exports
  - src/game/data/schema.ts — 12 exports
  - src/game/deduction.ts — 12 exports
  - src/game/economy/career.ts — 19 exports
  - src/game/economy/economy.ts — 16 exports
  - src/game/economy/index.ts — 26 exports
  - src/game/economy/upgrades.ts — 9 exports
  - src/game/economy/wallet-storage.ts — 8 exports
  - src/game/equipment/index.ts — 8 exports
  - src/game/equipment/system.ts — 2 exports
  - src/game/equipment/types.ts — 4 exports
  - src/game/equipment/upgrades.ts — 20 exports
  - src/game/ghosts/behaviours.ts — 19 exports
  - src/game/ghosts/building.ts — 3 exports
  - src/game/ghosts/controller.ts — 4 exports
  - src/game/ghosts/evidence.ts — 9 exports
  - src/game/ghosts/index.ts — 20 exports
  - src/game/ghosts/presence.ts — 7 exports
  - src/game/ghosts/rules.ts — 11 exports
  - src/game/ghosts/tells.ts — 4 exports
  - src/game/ghosts/types.ts — 2 exports
  - src/game/ghosts/util.ts — 13 exports
  - src/game/input.ts — 2 exports
  - src/game/level/doors.ts — 21 exports
  - src/game/level/generator.ts — 3 exports
  - src/game/level/index.ts — 9 exports
  - src/game/level/materials.ts — 8 exports
  - src/game/level/navgrid.ts — 10 exports
  - src/game/level/props.ts — 35 exports
  - src/game/level/rooms.ts — 16 exports
  - src/game/level/types.ts — 14 exports
  - src/game/match.ts — 7 exports
  - src/game/objectives/index.ts — 10 exports
  - src/game/objectives/item.ts — 9 exports
  - src/game/objectives/meshes.ts — 6 exports
  - src/game/objectives/rules.ts — 11 exports
  - src/game/objectives/system.ts — 5 exports
  - src/game/player/avatar.ts — 1 export
  - src/game/player/controller.ts — 3 exports
  - src/game/player/ghost-avatar.ts — 1 export
  - src/game/props/ball.ts — 2 exports
  - src/game/props/candle.ts — 5 exports
  - src/game/props/common.ts — 3 exports
  - src/game/props/doll.ts — 3 exports
  - src/game/props/index.ts — 4 exports
  - src/game/props/manifest.ts — 2 exports
  - src/game/props/thrown.ts — 3 exports
  - src/game/rules/challenge.ts — 6 exports
  - src/game/rules/difficulty.ts — 16 exports
  - src/game/rules/index.ts — 24 exports
  - src/game/rules/reward.ts — 8 exports
  - src/game/rules/tier.ts — 3 exports
  - src/game/rules/wiring.ts — 5 exports
  - src/game/sanity.ts — 5 exports
  - src/game/session.ts — 6 exports
  - src/game/text/career.ts — 1 export
  - src/game/text/common.ts — 1 export
  - src/game/text/evidence.ts — 1 export
  - src/game/text/howto.ts — 1 export
  - src/game/text/hud.ts — 1 export
  - src/game/text/index.ts — 7 exports
  - src/game/text/journal.ts — 1 export
  - src/game/text/loading.ts — 1 export
  - src/game/text/lobby.ts — 1 export
  - src/game/text/map.ts — 1 export
  - src/game/text/menu.ts — 1 export
  - src/game/text/objectives.ts — 1 export
  - src/game/text/pause.ts — 1 export
  - src/game/text/results.ts — 1 export
  - src/game/text/reward.ts — 1 export
  - src/game/text/shop.ts — 1 export
  - src/game/text/toasts.ts — 1 export
  - src/game/text/tools.ts — 1 export
  - src/game/voice/controller.ts — 3 exports
  - src/game/voice/index.ts — 1 export
  - src/main.ts — 0 exports
  - src/net/protocol.ts — 15 exports
  - src/net/room.ts — 1 export
  - src/net/trystero-transport.ts — 7 exports
  - src/net/voice.ts — 2 exports
  - src/net/ws-transport.ts — 2 exports
  - src/physics/world.ts — 6 exports
  - src/render/perf/adapt.ts — 5 exports
  - src/render/perf/budget.ts — 11 exports
  - src/render/perf/index.ts — 13 exports
  - src/render/perf/lights.ts — 7 exports
  - src/render/perf/measure.ts — 4 exports
  - src/render/perf/overlay.ts — 1 export
  - src/render/perf/scene.ts — 3 exports
  - src/render/postfx.ts — 3 exports
  - src/render/renderer.ts — 12 exports
  - src/ui/map.ts — 12 exports
  - src/ui/ui.ts — 8 exports
- **The first ten minutes — an experiential walkthrough from the evidence**
  - 0:00 — Boot
  - 0:05 — The menu
  - 0:10 — The lobby (if CREATE ROOM)
  - 0:20 — The shop
  - 0:40 — Begin
  - 0:50 — Looking around
  - 1:30 — The first tool
  - 2:00 — Turning the torch off (shot 08)
  - 3:00 — The evidence board (Tab, shot 10)
  - 4:00 — The floor plan (M, shot 11)
  - 5:00 — The hunt
  - 7:00 — The results
  - 8:00 — The second look
- **The one-sentence version**
- **VOLUME 9 — THE PICTURES THAT SHOULD EXIST**
  - The ghost, distinct and terrifying
  - The ghost room, dressed
  - The dark
  - The torch beam
  - Two humans in one room
  - The van / the truck
  - The evidence as a visible thing
  - The held tool
  - A map that reads as a place
  - The scare
  - The results moment
  - A store-page hero image
- **What would make Volume 10 a short volume**
- **The last word (for now)**
- **VOLUME 10 — THE 52 BROWSER TESTS, READ ONE BY ONE**
- **contract.spec.ts**
  - 1. boots clean, makes a room and starts a contract
  - 2. the investigator walks, stays on the floor and cannot fall out of the world
  - 3. evidence can be gathered, narrows the roster and wins the contract
  - 4. the contract can be won by naming the ghost on the board
  - 5. a photo contract can be won by photographing the ghost
  - 6. the ghost can kill the investigator, and they come back
  - 7. on the challenge tier the medicine does nothing and the dead stay dead
  - 8. a won contract pays exactly what the report says, and the night is not paid twice
  - 9. the witnessed tells put real objects in the world
  - 10. the pause menu opens on Escape and can leave the contract
  - 11. the shop takes money and the bought tool reaches the loadout
  - 12. join one room, see each other and enter the contract together
- **coop-menu.spec.ts**
  - 13. create, join by code, guest cannot start, host starts for both
  - 14. a code padded with whitespace still joins
  - 15. a lowercase code joins the same room
  - 16. a wrong code is refused with a join error, still on the menu
- **core-systems.spec.ts**
  - 17. the host sees the AI investigators that share its room
  - 18. every tool in the loadout can be selected
  - 19. what the shop sold survives a reload
  - 20. the challenge tier hands the team the whole kit
  - 21. the kit the challenge tier hands out survives a reload
- **deep.spec.ts**
  - 22. a witnessed tell reaches the journal and puts a prop in the scene
  - 23. a burned smudge breaks the hunt and stops the ghost closing in
  - 24. a bought upgrade changes the tool in a live contract
  - 25. two investigators share a voice channel
  - 26. a photograph puts the ghost orb on the board, and the camera puts nothing else there
- **features.spec.ts**
  - 27. the item is placed in the world, and in the same place on every client
  - 28. a tool in the hand makes a sound
  - 29. a line can be typed and sent to the room
  - 30. the microphone is acquired and push-to-talk engages
- **ghost-rules.spec.ts**
  - 31. a raised crucifix holds a hunting ghost off
  - 32. the Demon
  - 33. Goryo can only be seen through a camera
  - 34. a crucifix raised by one investigator reaches the host
  - 35. the Myling is only heard within twelve metres
  - 36. the object the ghost throws flies across the room
  - 37. a reading the tier made lie reaches the board marked unreliable, and the board does not narrow on it
- **look.spec.ts**
  - 38. the colour grade moves and answers the fear
  - 39. the prompt tells the truth about the torch
- **map.spec.ts**
  - 40. the plan opens, draws the building and closes again
  - 41. the plan does not open outside a contract
- **multiplayer.spec.ts**
  - 42. two clients join one room and both see each other
  - 43. the host can start a match and the client follows into the level
  - 44. a leaving peer is dropped from the room
  - 45. the contract pays out once, and each machine takes only its own share
  - 46. the contract carries on when the host leaves it
- **opening.spec.ts**
  - 47. the investigator starts in a room with the view open
  - 48. the torch beam points away from the lens
  - 49. the walls stop a line of sight and a sound
  - 50. a second contract is built on fresh geometry
  - 51. an investigator who falls out of the world is put back on their feet
- **perf.spec.ts**
  - 52. it reports what the frame costs on this machine
- **The coverage that is not there**
- **VOLUME 11 — THE SAME CODE, A DIFFERENT NIGHT (CI 51222979075)**
- **The run**
- **The twelve fresh pictures (run 51222979075) — judged, credit paid where earned**
  - Shot 01 — menu
  - Shot 02 — lobby
  - Shot 03 — shop
  - Shot 04 — HUD, first room
  - Shot 05 — pause
  - Shot 06 — objective: THE BONE
  - Shot 07 — across the building
  - Shot 08 — torch off
  - Shot 09 — the ghost (THE SHOT PASSES NOW)
  - Shot 10 — journal
  - Shot 11 — floor plan
  - Shot 12 — results
- **What Volume 11 changes in the standing assessment**
- **VOLUME 12 — THE VERDICT OF 51222979075 (THE SAME CODE, DIFFERENT FAILURES)**
- **What the run said, exactly**
- **The seven red tests of 51222979075, one by one**
  - contract.spec.ts:439 — "on the challenge tier the medicine does nothing and the dead stay dead"
  - contract.spec.ts:593 — "a won contract pays exactly what the report says, and the night is not paid twice"
  - core-systems.spec.ts:232 — "the challenge tier hands the team the whole kit"
  - multiplayer.spec.ts:221 — "the contract pays out once, and each machine takes only its own share"
  - deep.spec.ts:955 — "a photograph puts the ghost orb on the board, and the camera puts nothing else there"
  - ghost-rules.spec.ts:378 — "the Demon's crucifix reaches further than the indicator"
- **The finding that outranks the seven reds: the failing set is not stable**
- **What Volume 12 changes in the standing assessment**
- **APPENDIX — THE WHOLE DOCUMENT, HEADING BY HEADING**

Headings indexed: 1008. Volumes: 12 (Volume 1 + Volumes 2–12) plus the opening assessment.
