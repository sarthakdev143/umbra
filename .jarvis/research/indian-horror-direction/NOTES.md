# Indian horror direction — fit audit

Date: 2026-12-27
Status: read-only audit completed against Umbra main `d09b65a` / `eccb590` source equivalence.

## Bottom line

The proposed direction is mostly a re-theme of existing systems, not a wholesale engine rewrite. The expensive exceptions are voice-phrase recognition, hiding spots, cursed relics that force clues, and a streamer filter beyond simple player-name handling.

## Rename/reuse map

- Manobal: existing sanity/nerve system; rename only.
- Khatra: existing hunt FSM and per-ghost rules; rename only.
- Granth: existing evidence journal/board; rename only, subject to confirming the brief's intended meaning.
- Dakshina: existing wallet/payout/shop economy; rename display/currency, including hardcoded `$` UI literals.
- Rudraksha Spandan: existing EMF evidence/tool; rename only.
- Sheet Lahar: existing freezing/thermometer evidence; rename only, and fix the evidence hint mismatch (0°C vs actual 8.5°C threshold).
- Kumkum/Ash: existing UV/fingerprints/footprints family; rename, with a decision on whether three IDs remain under one tool.
- Darpan Chhaya: existing DOTS/camera evidence family; rename, with a mirror model only if desired.
- Neel Jyoti: existing candle/flame evidence partially fits; blue-flame state and diya presentation are new behaviour/art.
- Akashvani: existing spirit box partially fits, but the brief's voice/phrase interaction is new. Current tool copy overclaims question asking.
- Omni van: existing truck/van hub; rename/reskin only.
- Garbhagriha: no gameplay sanctum exists; an unused `shrine` furniture recipe exists but is not a room type in shipped maps.

## Roster fit

Current roster has 30 ghosts. Dayan and Jinn already exist by name.

Proposed golden-slice five:

1. Dayan — existing exact carrier.
2. Nishi — existing Banshee single-target/singing carrier.
3. Chhalava — existing Mimic trait-copying/false-orbs carrier.
4. Jinn — existing exact carrier.
5. Churel — existing Yurei door-slam/sanity-drain carrier; Onryo is an alternative if flame interaction is preferred.

The wider 15-entity brief can mostly be carried by renaming existing mechanics. New behaviours would still be required for phrase-specific voice input, cursed items forcing clues, prop hiding, mirror manifestation beyond current DOTS/camera behaviour, simultaneous ghost actors, and corpse possession.

## Evidence-scope decision still needed

Umbra currently has 14 evidence definitions, not a six-evidence mode. Options:

1. Keep 14 IDs and rename display text — cheapest; journal still shows 14 cards.
2. Add a `core` flag/filter — moderate code and pins.
3. Trim to six IDs — broad cross-cutting change across ghosts, equipment, protocol, bots, UI, contracts, and inspectors.

Do not silently claim a six-evidence slice while shipping 14 journal cards.

## Missing or expensive pillars

- Voice-phrase recognition: no speech recognition exists. A push-to-talk/keyed question is a much smaller stand-in than free-form STT.
- Hiding spots: no hide state, interaction, occlusion, ghost-search behavior, Indian hiding furniture, or net sync.
- Cursed relics: current `relic` is a sealed objective pickup, not a cursed item that forces clues.
- Streamer profanity filter: no text chat or moderation exists; voice audio cannot be filtered without STT. Player-name filtering is possible but narrower.
- Post-match roasts/badges: results screen exists, but no roast/badge/clip system.

## Recommended golden slice

- One existing map renamed/reskinned first (Futi Kothi or Kuldhara on the current generator), rather than building new room vocabulary immediately.
- Five ghosts above.
- Six renamed core evidence/tool presentations, with an explicit journal-scope decision.
- Keep existing IDs initially; rename display names in data and text layers together.
- Defer free-form voice recognition and hiding spots, or explicitly scope them as keyed stand-ins.

## Text-layer warning

Player-visible names are duplicated between data modules and `src/game/text/*`. Renaming only the text layer would leave journal, shop, lobby, and results screens showing old names. Any rename must update both sources and preserve inspector lore/mechanics consistency.
