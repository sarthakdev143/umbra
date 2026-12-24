# Asset reference

Everything Umbra ships is open-licence, photoreal where a photograph exists, and
procedural where it does not. This document is the catalogue; the machine-readable
version is [tools/asset-manifest.json](../../tools/asset-manifest.json), and the
shipped-assets credits are regenerated into [public/assets/CREDITS.md](../../../public/assets/CREDITS.md).

The catalogue in `tools/asset-manifest.json` holds **16** texture sets, **4** HDRIs and
**81** recorded sounds, and names the **10** assets it could not source (all audio). The
published manifest in `public/assets/manifest.json` is what the renderer and the
audio engine read; the full pull runs in CI, and the repository holds 20 built
texture sets — 19 procedural plus the ambientCG wood floor.

## Pipeline

```bash
# full pull (runs in CI, not on a developer machine)
node tools/fetch-assets.mjs

# one asset class only
node tools/fetch-assets.mjs --only=tex
node tools/fetch-assets.mjs --only=hdri
node tools/fetch-assets.mjs --only=audio

# cap items per class, print the plan without downloading
node tools/fetch-assets.mjs --dry-run
node tools/fetch-assets.mjs --only=audio --limit=2
node tools/fetch-assets.mjs --out=public/assets

# fill any gap that has no downloadable source
node tools/gen-textures.mjs --all
node tools/gen-textures.mjs --set=gravel --size=1024 --seed=1337
node tools/gen-textures.mjs --out=public/assets/textures --spec=my-spec.json
```

The `generic` and `water_puddle` definitions remain in the generator only as profile fallbacks (`generic` is the fallback profile itself); neither is a shipped set, and `--all` no longer plans either.

`fetch-assets.mjs` has zero npm dependencies (global `fetch`, `node:fs`, `node:child_process`).
It retries every request three times with exponential backoff, uses a 60s per-request
timeout, sends a browser user agent (plus a `referer: https://mixkit.co/` for mixkit),
skips files that already exist and are non-empty, and always exits 0 - a failed
download is logged and the run continues.

`gen-textures.mjs` has zero npm dependencies too: it writes PNGs with a hand-rolled
encoder on top of `node:zlib`, and is fully deterministic (same seed, same bytes).

## Emitted layout

```
public/assets/
  textures/<set_name>/{Color,NormalGL,Roughness,AmbientOcclusion,Displacement}.jpg   (downloaded)
  textures/<set_name>/{Color,NormalGL,Roughness,AmbientOcclusion,Displacement}.png   (procedural)
  hdri/<id>_1k.hdr
  audio/<category>/<name>.mp3
  models/                     (empty - no third-party models are used)
  manifest.json
  CREDITS.md
```

The renderer and the audio engine must read `public/assets/manifest.json` rather
than hard-code file names: it carries the exact path of every map, its byte size,
the source URL and the licence. A map whose entry is `null` was not published by
the source and must be skipped by the material builder.

## The 12 assets that carry the look and feel

| Asset id                   | Class   | Why it matters                                                                     |
| -------------------------- | ------- | ---------------------------------------------------------------------------------- |
| `wood_floor`               | texture | Wood Floor 040 - The floor is on screen 100% of the time.                          |
| `plaster_wall`             | texture | Plaster 003 - Corridor and bedroom walls carry most of the frame.                  |
| `wood_wall_panel`          | texture | Wooden Panels - Wainscot reads as an old house rather than a box.                  |
| `moonless_golf`            | hdri    | Moonless Golf - Sets the entire moonlit colour grade of the map.                   |
| `ghost_footstep`           | audio   | Monster footstep - The single most important gameplay tell - the ghost is close.   |
| `breathing_creature`       | audio   | Terrifying Creature Breath - Proximity cue that raises the heartbeat layer.        |
| `door_creak_open_close`    | audio   | Creaking door open and close - The signature Phasmophobia door sound.              |
| `floorboard_creak_haunted` | audio   | Haunted house creaking floorboards - Signature haunted-house floor tell.           |
| `thunder_rumble`           | audio   | Thunder rumble during a storm - Storm pressure and covers for ghost movement cues. |
| `scream_monster`           | audio   | Angry monster scream - Ghost aggression / hunt announcement.                       |
| `heartbeat_fast`           | audio   | Fast Heartbeat - Sanity feedback at critical values.                               |
| `radio_terror`             | audio   | Terror radio frequency - Spirit box response, the core evidence loop.              |

## Textures

Every catalogue set is a full PBR set (Color / NormalGL / Roughness / AmbientOcclusion, with
Displacement where the source publishes it). The catalogue sources are ambientCG (CC0)
and Poly Haven (CC0). The shipped build is mostly procedural, though: 19 of its 20
texture sets are generated in-repo by `gen-textures.mjs` (provider: procedural in the
published manifest); only `wood_floor` ships from the ambientCG download.

| Asset            | Set                 | Source                 | Source URL                                                                                      | Licence           | Path                          | In-game use                                                     |
| ---------------- | ------------------- | ---------------------- | ----------------------------------------------------------------------------------------------- | ----------------- | ----------------------------- | --------------------------------------------------------------- |
| Wood Floor 040   | `wood_floor`        | ambientCG 1K-JPG zip   | https://ambientcg.com/get?file=WoodFloor040_1K-JPG.zip                                          | CC0 1.0 Universal | `textures/wood_floor/`        | Interior floor of the haunted house (primary walkable surface)  |
| Wooden Panels    | `wood_wall_panel`   | Poly Haven 1K JPG maps | https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/wooden_panels/wooden_panels_diff_1k.jpg | CC0 1.0 Universal | `textures/wood_wall_panel/`   | Wainscot / panelled wood walls in hallway and study             |
| Plaster 003      | `plaster_wall`      | ambientCG 1K-JPG zip   | https://ambientcg.com/get?file=Plaster003_1K-JPG.zip                                            | CC0 1.0 Universal | `textures/plaster_wall/`      | Painted plaster walls of bedrooms and corridors                 |
| Bricks 097       | `brick`             | ambientCG 1K-JPG zip   | https://ambientcg.com/get?file=Bricks097_1K-JPG.zip                                             | CC0 1.0 Universal | `textures/brick/`             | Basement / cellar brick walls                                   |
| Carpet 016       | `carpet`            | ambientCG 1K-JPG zip   | https://ambientcg.com/get?file=Carpet016_1K-JPG.zip                                             | CC0 1.0 Universal | `textures/carpet/`            | Bedroom and living-room carpet (surfaces: carpet)               |
| Tiles 143        | `ceramic_tile`      | ambientCG 1K-JPG zip   | https://ambientcg.com/get?file=Tiles143_1K-JPG.zip                                              | CC0 1.0 Universal | `textures/ceramic_tile/`      | Kitchen / bathroom ceramic tile (surfaces: tile)                |
| Concrete 034     | `concrete`          | ambientCG 1K-JPG zip   | https://ambientcg.com/get?file=Concrete034_1K-JPG.zip                                           | CC0 1.0 Universal | `textures/concrete/`          | Basement / garage concrete floor and walls (surfaces: concrete) |
| Plaster 007      | `ceiling_plaster`   | ambientCG 1K-JPG zip   | https://ambientcg.com/get?file=Plaster007_1K-JPG.zip                                            | CC0 1.0 Universal | `textures/ceiling_plaster/`   | Ceiling plaster of corridors and rooms                          |
| Marble 012       | `marble`            | ambientCG 1K-JPG zip   | https://ambientcg.com/get?file=Marble012_1K-JPG.zip                                             | CC0 1.0 Universal | `textures/marble/`            | Fireplace mantel and hallway floor accent                       |
| Leather 011      | `leather`           | ambientCG 1K-JPG zip   | https://ambientcg.com/get?file=Leather011_1K-JPG.zip                                            | CC0 1.0 Universal | `textures/leather/`           | Armchair and sofa leather upholstery                            |
| Fabric 026       | `fabric_upholstery` | ambientCG 1K-JPG zip   | https://ambientcg.com/get?file=Fabric026_1K-JPG.zip                                             | CC0 1.0 Universal | `textures/fabric_upholstery/` | Sofa and chair fabric upholstery                                |
| Rust 009         | `rusty_metal`       | ambientCG 1K-JPG zip   | https://ambientcg.com/get?file=Rust009_1K-JPG.zip                                               | CC0 1.0 Universal | `textures/rusty_metal/`       | Basement pipes, radiators and old metal fittings                |
| Painted Wood 003 | `painted_door_wood` | ambientCG 1K-JPG zip   | https://ambientcg.com/get?file=PaintedWood003_1K-JPG.zip                                        | CC0 1.0 Universal | `textures/painted_door_wood/` | Painted wooden door panels (interactive doors)                  |
| Dirty Carpet     | `area_rug`          | Poly Haven 1K JPG maps | https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/dirty_carpet/dirty_carpet_diff_1k.jpg   | CC0 1.0 Universal | `textures/area_rug/`          | Area rug in the parlour / foyer                                 |
| Gravel 023       | `gravel`            | ambientCG 1K-JPG zip   | https://ambientcg.com/get?file=Gravel023_1K-JPG.zip                                             | CC0 1.0 Universal | `textures/gravel/`            | Gravel path and driveway outside (surfaces: gravel)             |
| Brown Mud 02     | `dirt_soil`         | Poly Haven 1K JPG maps | https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/brown_mud_02/brown_mud_02_diff_1k.jpg   | CC0 1.0 Universal | `textures/dirt_soil/`         | Dirt / soil ground outside the house and in the garden          |

## HDRIs

Used for image-based lighting of the night map (PMREM-prefiltered at load time).

| Asset                   | Source                  | Source URL        | Licence                                                                             | Path              | In-game use                           |
| ----------------------- | ----------------------- | ----------------- | ----------------------------------------------------------------------------------- | ----------------- | ------------------------------------- |
| moonless_golf           | Moonless Golf           | Poly Haven 1k HDR | https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/moonless_golf_1k.hdr           | CC0 1.0 Universal | `hdri/moonless_golf_1k.hdr`           | Exterior night sky IBL for the main map   |
| narrow_moonlit_road     | Narrow Moonlit Road     | Poly Haven 1k HDR | https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/narrow_moonlit_road_1k.hdr     | CC0 1.0 Universal | `hdri/narrow_moonlit_road_1k.hdr`     | Moonlit approach / driveway IBL           |
| industrial_wooden_attic | Industrial Wooden Attic | Poly Haven 1k HDR | https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/industrial_wooden_attic_1k.hdr | CC0 1.0 Universal | `hdri/industrial_wooden_attic_1k.hdr` | Dark interior IBL for hallways and attic  |
| pond_bridge_night       | Pond Bridge Night       | Poly Haven 1k HDR | https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/pond_bridge_night_1k.hdr       | CC0 1.0 Universal | `hdri/pond_bridge_night_1k.hdr`       | Moonlit night ambience IBL, storm variant |

## Audio

Real recorded sound effects from mixkit. Files are `<category>/<name>.mp3` under
`public/assets/audio/`.

| Asset                      | Category  | Title                                 | Source URL                                                        | Licence                           | Path                                      | In-game use                                        |
| -------------------------- | --------- | ------------------------------------- | ----------------------------------------------------------------- | --------------------------------- | ----------------------------------------- | -------------------------------------------------- |
| `footsteps_grass`          | footsteps | Footsteps on tall grass               | https://assets.mixkit.co/active_storage/sfx/532/532-preview.mp3   | Mixkit Sound Effects Free License | `audio/footsteps/footsteps_grass.mp3`     | Player footstep on outdoor grass                   |
| `footsteps_gravel`         | footsteps | Walking on stones loop                | https://assets.mixkit.co/active_storage/sfx/1269/1269-preview.mp3 | Mixkit Sound Effects Free License | `audio/footsteps/footsteps_gravel.mp3`    | Player footstep on gravel (surfaces: gravel)       |
| `footsteps_carpet`         | footsteps | Footsteps on mattress loop            | https://assets.mixkit.co/active_storage/sfx/534/534-preview.mp3   | Mixkit Sound Effects Free License | `audio/footsteps/footsteps_carpet.mp3`    | Player footstep on carpet (surfaces: carpet)       |
| `footsteps_concrete`       | footsteps | Footsteps in a tunnel loop            | https://assets.mixkit.co/active_storage/sfx/543/543-preview.mp3   | Mixkit Sound Effects Free License | `audio/footsteps/footsteps_concrete.mp3`  | Player footstep on concrete (surfaces: concrete)   |
| `footsteps_water`          | footsteps | Footsteps in a muddy puddle           | https://assets.mixkit.co/active_storage/sfx/536/536-preview.mp3   | Mixkit Sound Effects Free License | `audio/footsteps/footsteps_water.mp3`     | Player footstep through a puddle (surfaces: water) |
| `footsteps_mud`            | footsteps | Footsteps in deep mud                 | https://assets.mixkit.co/active_storage/sfx/537/537-preview.mp3   | Mixkit Sound Effects Free License | `audio/footsteps/footsteps_mud.mp3`       | Player footstep in deep mud                        |
| `footsteps_snow`           | footsteps | Footsteps on the snow                 | https://assets.mixkit.co/active_storage/sfx/539/539-preview.mp3   | Mixkit Sound Effects Free License | `audio/footsteps/footsteps_snow.mp3`      | Player footstep on snow, outside in winter         |
| `footsteps_pavement`       | footsteps | Footsteps on heels on the pavement    | https://assets.mixkit.co/active_storage/sfx/542/542-preview.mp3   | Mixkit Sound Effects Free License | `audio/footsteps/footsteps_pavement.mp3`  | Player footstep on pavement outside                |
| `footsteps_woods`          | footsteps | Footsteps in woods loop               | https://assets.mixkit.co/active_storage/sfx/533/533-preview.mp3   | Mixkit Sound Effects Free License | `audio/footsteps/footsteps_woods.mp3`     | Player footstep in woodland                        |
| `footsteps_frozen`         | footsteps | Footsteps on frozen ground            | https://assets.mixkit.co/active_storage/sfx/538/538-preview.mp3   | Mixkit Sound Effects Free License | `audio/footsteps/footsteps_frozen.mp3`    | Player footstep on frozen ground                   |
| `footsteps_hay`            | footsteps | Footsteps on hay loop                 | https://assets.mixkit.co/active_storage/sfx/541/541-preview.mp3   | Mixkit Sound Effects Free License | `audio/footsteps/footsteps_hay.mp3`       | Player footstep on hay, barn                       |
| `ghost_footstep_giant`     | ghost     | Giant monster footstep                | https://assets.mixkit.co/active_storage/sfx/1974/1974-preview.mp3 | Mixkit Sound Effects Free License | `audio/ghost/ghost_footstep_giant.mp3`    | Ghost heavy footstep heard through walls           |
| `ghost_footstep`           | ghost     | Monster footstep                      | https://assets.mixkit.co/active_storage/sfx/1975/1975-preview.mp3 | Mixkit Sound Effects Free License | `audio/ghost/ghost_footstep.mp3`          | Ghost footstep during a hunt                       |
| `ghost_footstep_golem`     | ghost     | Rock golem walking                    | https://assets.mixkit.co/active_storage/sfx/3127/3127-preview.mp3 | Mixkit Sound Effects Free License | `audio/ghost/ghost_footstep_golem.mp3`    | Spectral heavy tread, ghost roaming                |
| `door_creak_open_close`    | doors     | Creaking door open and close          | https://assets.mixkit.co/active_storage/sfx/199/199-preview.mp3   | Mixkit Sound Effects Free License | `audio/doors/door_creak_open_close.mp3`   | Door creaking open then closing                    |
| `door_open_creak`          | doors     | Creaky door open                      | https://assets.mixkit.co/active_storage/sfx/195/195-preview.mp3   | Mixkit Sound Effects Free License | `audio/doors/door_open_creak.mp3`         | Player opening a creaking door                     |
| `door_open_scary`          | doors     | Scary wooden door opening             | https://assets.mixkit.co/active_storage/sfx/190/190-preview.mp3   | Mixkit Sound Effects Free License | `audio/doors/door_open_scary.mp3`         | Door opened by the ghost, unsettling               |
| `door_close_creak`         | doors     | Creaky closing wood door              | https://assets.mixkit.co/active_storage/sfx/189/189-preview.mp3   | Mixkit Sound Effects Free License | `audio/doors/door_close_creak.mp3`        | Player closing a wooden door                       |
| `door_slam`                | doors     | Slamming a door                       | https://assets.mixkit.co/active_storage/sfx/194/194-preview.mp3   | Mixkit Sound Effects Free License | `audio/doors/door_slam.mp3`               | Player slamming a door                             |
| `door_shut`                | doors     | Door hard shut                        | https://assets.mixkit.co/active_storage/sfx/196/196-preview.mp3   | Mixkit Sound Effects Free License | `audio/doors/door_shut.mp3`               | Door hard shut                                     |
| `door_knock`               | doors     | Knocking on a thick wooden door       | https://assets.mixkit.co/active_storage/sfx/197/197-preview.mp3   | Mixkit Sound Effects Free License | `audio/doors/door_knock.mp3`              | Knocking on a wooden door                          |
| `door_lock`                | doors     | Old medieval door lock                | https://assets.mixkit.co/active_storage/sfx/187/187-preview.mp3   | Mixkit Sound Effects Free License | `audio/doors/door_lock.mp3`               | Old door lock turning                              |
| `door_key`                 | doors     | Door key in door lock                 | https://assets.mixkit.co/active_storage/sfx/2842/2842-preview.mp3 | Mixkit Sound Effects Free License | `audio/doors/door_key.mp3`                | Key in a door lock                                 |
| `floorboard_creak_haunted` | wood      | Haunted house creaking floorboards    | https://assets.mixkit.co/active_storage/sfx/336/336-preview.mp3   | Mixkit Sound Effects Free License | `audio/wood/floorboard_creak_haunted.mp3` | Haunted house floorboard creak, ambient            |
| `floorboard_creak_old`     | wood      | Creaking old floorboard               | https://assets.mixkit.co/active_storage/sfx/179/179-preview.mp3   | Mixkit Sound Effects Free License | `audio/wood/floorboard_creak_old.mp3`     | Old floorboard creak underfoot                     |
| `floorboard_creak_slow`    | wood      | Slow creaking floorboard              | https://assets.mixkit.co/active_storage/sfx/178/178-preview.mp3   | Mixkit Sound Effects Free License | `audio/wood/floorboard_creak_slow.mp3`    | Slow floorboard creak                              |
| `wood_hit`                 | wood      | Wood hard hit                         | https://assets.mixkit.co/active_storage/sfx/2182/2182-preview.mp3 | Mixkit Sound Effects Free License | `audio/wood/wood_hit.mp3`                 | Wood impact, knocked object                        |
| `wind_ambience`            | weather   | Wind blowing ambience                 | https://assets.mixkit.co/active_storage/sfx/2658/2658-preview.mp3 | Mixkit Sound Effects Free License | `audio/weather/wind_ambience.mp3`         | Wind ambience loop outside                         |
| `wind_scary`               | weather   | Scary graveyard wind                  | https://assets.mixkit.co/active_storage/sfx/1157/1157-preview.mp3 | Mixkit Sound Effects Free License | `audio/weather/wind_scary.mp3`            | Ominous graveyard wind                             |
| `rain_ambience`            | weather   | Long rain ambience                    | https://assets.mixkit.co/active_storage/sfx/1247/1247-preview.mp3 | Mixkit Sound Effects Free License | `audio/weather/rain_ambience.mp3`         | Long rain ambience loop                            |
| `rain_heavy`               | weather   | Heavy rain ambience                   | https://assets.mixkit.co/active_storage/sfx/1262/1262-preview.mp3 | Mixkit Sound Effects Free License | `audio/weather/rain_heavy.mp3`            | Heavy rain ambience                                |
| `thunder_rumble`           | weather   | Thunder rumble during a storm         | https://assets.mixkit.co/active_storage/sfx/2395/2395-preview.mp3 | Mixkit Sound Effects Free License | `audio/weather/thunder_rumble.mp3`        | Thunder rumble during a storm                      |
| `storm_rain_thunder`       | weather   | Rain and thunder storm                | https://assets.mixkit.co/active_storage/sfx/2390/2390-preview.mp3 | Mixkit Sound Effects Free License | `audio/weather/storm_rain_thunder.mp3`    | Combined rain and thunder storm                    |
| `rain_forest`              | weather   | Forest rain loop                      | https://assets.mixkit.co/active_storage/sfx/1225/1225-preview.mp3 | Mixkit Sound Effects Free License | `audio/weather/rain_forest.mp3`           | Rain loop, forest exterior                         |
| `glass_break`              | glass     | Glass break with hammer thud          | https://assets.mixkit.co/active_storage/sfx/759/759-preview.mp3   | Mixkit Sound Effects Free License | `audio/glass/glass_break.mp3`             | Glass smashed with a thrown object                 |
| `glass_hit_metal`          | glass     | Glass hitting a metal                 | https://assets.mixkit.co/active_storage/sfx/2183/2183-preview.mp3 | Mixkit Sound Effects Free License | `audio/glass/glass_hit_metal.mp3`         | Glass hitting metal                                |
| `glass_debris`             | glass     | Cleaning up glass debris              | https://assets.mixkit.co/active_storage/sfx/3084/3084-preview.mp3 | Mixkit Sound Effects Free License | `audio/glass/glass_debris.mp3`            | Glass debris on the floor                          |
| `impact_deep`              | impact    | Cinematic whoosh deep impact          | https://assets.mixkit.co/active_storage/sfx/1143/1143-preview.mp3 | Mixkit Sound Effects Free License | `audio/impact/impact_deep.mp3`            | Deep cinematic impact, ghost event                 |
| `impact_horror`            | impact    | Horror impact                         | https://assets.mixkit.co/active_storage/sfx/773/773-preview.mp3   | Mixkit Sound Effects Free License | `audio/impact/impact_horror.mp3`          | Horror impact stinger                              |
| `fall_gravel`              | impact    | Falling hit on gravel                 | https://assets.mixkit.co/active_storage/sfx/756/756-preview.mp3   | Mixkit Sound Effects Free License | `audio/impact/fall_gravel.mp3`            | Object falling onto gravel                         |
| `fall_impact`              | impact    | Falling hit                           | https://assets.mixkit.co/active_storage/sfx/757/757-preview.mp3   | Mixkit Sound Effects Free License | `audio/impact/fall_impact.mp3`            | Object hitting the floor                           |
| `body_fall_heavy`          | impact    | Heavy fall into mud                   | https://assets.mixkit.co/active_storage/sfx/753/753-preview.mp3   | Mixkit Sound Effects Free License | `audio/impact/body_fall_heavy.mp3`        | Heavy body fall, player death                      |
| `metal_tool_fall`          | impact    | Metal tool falling                    | https://assets.mixkit.co/active_storage/sfx/820/820-preview.mp3   | Mixkit Sound Effects Free License | `audio/impact/metal_tool_fall.mp3`        | Metal tool dropped                                 |
| `metal_objects_fall`       | impact    | Messy metal objects falling           | https://assets.mixkit.co/active_storage/sfx/396/396-preview.mp3   | Mixkit Sound Effects Free License | `audio/impact/metal_objects_fall.mp3`     | Metal objects clattering down                      |
| `rocks_falling`            | impact    | Stones and rocks falling              | https://assets.mixkit.co/active_storage/sfx/400/400-preview.mp3   | Mixkit Sound Effects Free License | `audio/impact/rocks_falling.mp3`          | Stones and rocks falling                           |
| `heartbeat_slow`           | body      | Slow heartbeat                        | https://assets.mixkit.co/active_storage/sfx/494/494-preview.mp3   | Mixkit Sound Effects Free License | `audio/body/heartbeat_slow.mp3`           | Slow heartbeat at low sanity                       |
| `heartbeat_fast`           | body      | Fast Heartbeat                        | https://assets.mixkit.co/active_storage/sfx/493/493-preview.mp3   | Mixkit Sound Effects Free License | `audio/body/heartbeat_fast.mp3`           | Fast heartbeat at critical sanity                  |
| `heartbeat_single`         | body      | Human single heart beat               | https://assets.mixkit.co/active_storage/sfx/490/490-preview.mp3   | Mixkit Sound Effects Free License | `audio/body/heartbeat_single.mp3`         | Single heartbeat thump                             |
| `heartbeat_inside`         | body      | Inside a beating heart                | https://assets.mixkit.co/active_storage/sfx/496/496-preview.mp3   | Mixkit Sound Effects Free License | `audio/body/heartbeat_inside.mp3`         | Heart heard inside the body, sanity drain          |
| `breathing_strong`         | body      | Strong breathing of a person          | https://assets.mixkit.co/active_storage/sfx/2232/2232-preview.mp3 | Mixkit Sound Effects Free License | `audio/body/breathing_strong.mp3`         | Player heavy breathing                             |
| `breathing_sleep`          | body      | Male sleep breathe                    | https://assets.mixkit.co/active_storage/sfx/2236/2236-preview.mp3 | Mixkit Sound Effects Free License | `audio/body/breathing_sleep.mp3`          | Breathing while asleep or waiting                  |
| `breathing_demon`          | body      | Creepy demon heavy breathing          | https://assets.mixkit.co/active_storage/sfx/2240/2240-preview.mp3 | Mixkit Sound Effects Free License | `audio/body/breathing_demon.mp3`          | Ghost breathing, close proximity                   |
| `breathing_creature`       | body      | Terrifying Creature Breath            | https://assets.mixkit.co/active_storage/sfx/2234/2234-preview.mp3 | Mixkit Sound Effects Free License | `audio/body/breathing_creature.mp3`       | Creature breathing, ghost hunt                     |
| `scream_pain`              | voices    | Scream in pain                        | https://assets.mixkit.co/active_storage/sfx/2200/2200-preview.mp3 | Mixkit Sound Effects Free License | `audio/voices/scream_pain.mp3`            | Player scream in pain                              |
| `scream_monster`           | voices    | Angry monster scream                  | https://assets.mixkit.co/active_storage/sfx/1963/1963-preview.mp3 | Mixkit Sound Effects Free License | `audio/voices/scream_monster.mp3`         | Ghost scream, aggressive                           |
| `scream_monsters`          | voices    | Monsters scream                       | https://assets.mixkit.co/active_storage/sfx/1958/1958-preview.mp3 | Mixkit Sound Effects Free License | `audio/voices/scream_monsters.mp3`        | Spectral scream ambience                           |
| `scream_human`             | voices    | Human fighter pain scream             | https://assets.mixkit.co/active_storage/sfx/2768/2768-preview.mp3 | Mixkit Sound Effects Free License | `audio/voices/scream_human.mp3`           | Human scream in pain                               |
| `scream_falling`           | voices    | Male falling scream                   | https://assets.mixkit.co/active_storage/sfx/392/392-preview.mp3   | Mixkit Sound Effects Free License | `audio/voices/scream_falling.mp3`         | Scream of a falling body                           |
| `radio_terror`             | voices    | Terror radio frequency                | https://assets.mixkit.co/active_storage/sfx/2566/2566-preview.mp3 | Mixkit Sound Effects Free License | `audio/voices/radio_terror.mp3`           | Spirit box / radio terror signal                   |
| `radio_creepy`             | voices    | Creepy radio frequency                | https://assets.mixkit.co/active_storage/sfx/2558/2558-preview.mp3 | Mixkit Sound Effects Free License | `audio/voices/radio_creepy.mp3`           | Creepy radio frequency response                    |
| `radio_static`             | voices    | Radio static fx                       | https://assets.mixkit.co/active_storage/sfx/2561/2561-preview.mp3 | Mixkit Sound Effects Free License | `audio/voices/radio_static.mp3`           | Radio static burst                                 |
| `radio_horror`             | voices    | Horror radio signal transmission      | https://assets.mixkit.co/active_storage/sfx/2564/2564-preview.mp3 | Mixkit Sound Effects Free License | `audio/voices/radio_horror.mp3`           | Horror radio transmission                          |
| `radio_broken`             | voices    | Broken radio frequency signal         | https://assets.mixkit.co/active_storage/sfx/2563/2563-preview.mp3 | Mixkit Sound Effects Free License | `audio/voices/radio_broken.mp3`           | Broken radio frequency signal                      |
| `radio_noise`              | voices    | Radio noise static and crackles       | https://assets.mixkit.co/active_storage/sfx/1446/1446-preview.mp3 | Mixkit Sound Effects Free License | `audio/voices/radio_noise.mp3`            | Radio noise and crackles                           |
| `static_noise`             | voices    | Static radio noise sound              | https://assets.mixkit.co/active_storage/sfx/2559/2559-preview.mp3 | Mixkit Sound Effects Free License | `audio/voices/static_noise.mp3`           | Static noise bed, TV off                           |
| `static_glitch`            | voices    | Glitch static                         | https://assets.mixkit.co/active_storage/sfx/1457/1457-preview.mp3 | Mixkit Sound Effects Free License | `audio/voices/static_glitch.mp3`          | Glitch static, equipment interference              |
| `horror_ambience`          | ambience  | Horror ambience                       | https://assets.mixkit.co/active_storage/sfx/2482/2482-preview.mp3 | Mixkit Sound Effects Free License | `audio/ambience/horror_ambience.mp3`      | Horror night ambience bed                          |
| `terror_night`             | ambience  | Terror night ambiance                 | https://assets.mixkit.co/active_storage/sfx/2481/2481-preview.mp3 | Mixkit Sound Effects Free License | `audio/ambience/terror_night.mp3`         | Terror night ambience bed                          |
| `scary_woods_night`        | ambience  | Scary woods at night                  | https://assets.mixkit.co/active_storage/sfx/2483/2483-preview.mp3 | Mixkit Sound Effects Free License | `audio/ambience/scary_woods_night.mp3`    | Scary woods at night, exterior                     |
| `creepy_tomb`              | ambience  | Creepy tomb ambience                  | https://assets.mixkit.co/active_storage/sfx/2500/2500-preview.mp3 | Mixkit Sound Effects Free License | `audio/ambience/creepy_tomb.mp3`          | Creepy tomb ambience                               |
| `creepy_cavern`            | ambience  | Creepy cavern ambience loop           | https://assets.mixkit.co/active_storage/sfx/2492/2492-preview.mp3 | Mixkit Sound Effects Free License | `audio/ambience/creepy_cavern.mp3`        | Creepy cavern ambience loop                        |
| `light_switch`             | devices   | On or off light switch tap            | https://assets.mixkit.co/active_storage/sfx/2585/2585-preview.mp3 | Mixkit Sound Effects Free License | `audio/devices/light_switch.mp3`          | Light switch tapped on or off                      |
| `light_switch_alt`         | devices   | Light switch sound                    | https://assets.mixkit.co/active_storage/sfx/2579/2579-preview.mp3 | Mixkit Sound Effects Free License | `audio/devices/light_switch_alt.mp3`      | Light switch sound, alternate                      |
| `switch_click`             | devices   | Quick switch click                    | https://assets.mixkit.co/active_storage/sfx/2582/2582-preview.mp3 | Mixkit Sound Effects Free License | `audio/devices/switch_click.mp3`          | Quick switch click, equipment                      |
| `click_classic`            | devices   | Classic click                         | https://assets.mixkit.co/active_storage/sfx/1117/1117-preview.mp3 | Mixkit Sound Effects Free License | `audio/devices/click_classic.mp3`         | Generic interface click                            |
| `clock_tick`               | devices   | Wall clock tick tock                  | https://assets.mixkit.co/active_storage/sfx/1060/1060-preview.mp3 | Mixkit Sound Effects Free License | `audio/devices/clock_tick.mp3`            | Wall clock tick tock                               |
| `clock_tick_close`         | devices   | Tick tock clock close up              | https://assets.mixkit.co/active_storage/sfx/1059/1059-preview.mp3 | Mixkit Sound Effects Free License | `audio/devices/clock_tick_close.mp3`      | Close up clock tick tock                           |
| `ball_bounce_stop`         | props     | Ball bouncing to a stop               | https://assets.mixkit.co/active_storage/sfx/2089/2089-preview.mp3 | Mixkit Sound Effects Free License | `audio/props/ball_bounce_stop.mp3`        | Ball rolling to a stop                             |
| `ball_bounce`              | props     | Ball bouncing in the ground           | https://assets.mixkit.co/active_storage/sfx/2077/2077-preview.mp3 | Mixkit Sound Effects Free License | `audio/props/ball_bounce.mp3`             | Ball bouncing on the ground                        |
| `ball_hit`                 | props     | Hitting the ball on the ground        | https://assets.mixkit.co/active_storage/sfx/2083/2083-preview.mp3 | Mixkit Sound Effects Free License | `audio/props/ball_hit.mp3`                | Ball hitting the ground                            |
| `clockwork`                | props     | Clockwork mechanism sound             | https://assets.mixkit.co/active_storage/sfx/2822/2822-preview.mp3 | Mixkit Sound Effects Free License | `audio/props/clockwork.mp3`               | Clockwork mechanism, old house                     |
| `toy_drop`                 | props     | Tv remote control or plastic toy drop | https://assets.mixkit.co/active_storage/sfx/3088/3088-preview.mp3 | Mixkit Sound Effects Free License | `audio/props/toy_drop.mp3`                | Toy or remote dropped on the floor                 |
| `plastic_objects_fall`     | props     | Plastic rubbish objects falling       | https://assets.mixkit.co/active_storage/sfx/397/397-preview.mp3   | Mixkit Sound Effects Free License | `audio/props/plastic_objects_fall.mp3`    | Plastic objects falling                            |

The beds are not catalogue assets. The thirteen beds the eight locations are
made of and the three the investigator's own state drives are built in code,
from filtered noise, the tone underneath it and the occasional event
(`src/audio/ambience.ts`), so a build without the published assets still has a
room to be in. The five moments that bracket a night - the van, the truck, the
school bell, the contract beginning and the contract ending - are synthesised
the same way (`src/audio/synthesis.ts`).

## Missing and procedurally substituted

Nothing in this list makes the game fail to start. Each entry names the substitute
that ships and the procedural fallback the audio engine synthesises at runtime.

| Asset                    | Kind  | Why it is missing                                                                                                                                    | Substitute                                                                                       | Procedural fallback                                                                                                                                                                                                                       |
| ------------------------ | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `footsteps_wood`         | audio | mixkit publishes no wood-floor footstep recording (all 35 footstep-tagged assets inspected; none are wood, tile, concrete, carpet or gravel tagged). | footsteps_carpet (mixkit 534, mattress) pitched down, mixed with floorboard_creak_haunted (336). | Procedural (in-tree): `footstep` synth, wood surface spec (synthesis.ts FOOTSTEP_SURFACE_SPEC.wood) — bandpass noise at 320 Hz Q3 over a 92 Hz body thump, low-passed at 2.6 kHz.                                                         |
| `footsteps_tile`         | audio | No ceramic-tile footstep recording available on mixkit.                                                                                              | footsteps_concrete (mixkit 543, tunnel) pitch-shifted up ~1.5 semitones for a harder surface.    | Procedural (in-tree): `footstep` synth, tile surface spec (synthesis.ts) — bright bandpass noise burst at 4.2 kHz Q6, high-passed at 1.8 kHz, 0.08 s.                                                                                     |
| `footsteps_carpet_exact` | audio | No carpet footstep recording; mixkit only has a mattress loop.                                                                                       | footsteps_carpet (mixkit 534) is the intended substitute.                                        | Procedural: heavily low-passed noise scuff.                                                                                                                                                                                               |
| `footsteps_gravel_exact` | audio | No gravel footstep recording; mixkit only has a stones loop.                                                                                         | footsteps_gravel (mixkit 1269, walking on stones) is the intended substitute.                    | Procedural (in-tree): `footstep` synth, gravel surface spec (synthesis.ts) — broad bandpass noise at 3.2 kHz Q0.8 with 25 Hz band jitter for the crunch, 0.22 s.                                                                          |
| `whisper`                | audio | mixkit has no whisper asset (catalogue searched for whisper, murmur, mutter, spoken and talking).                                                    | radio_broken (mixkit 2563) heavily band-passed and gated.                                        | Procedural (in-tree): `spiritBox`/`spiritBoxResponse` synths (synthesis.ts) — bandpass noise carrier swept around 1.2 kHz with irregular whisper bursts at 700 Hz-2.2 kHz; sanity whispers use `sanityWhisper`.                           |
| `chair_scrape`           | audio | No chair, seat or furniture-drag asset exists in the mixkit catalogue.                                                                               | wood_hit (mixkit 2182) time-reversed and low-passed.                                             | Procedural (in-tree, shipped wave 65): `chairScrape` synth (synthesis.ts) — detuned sines sweeping 820-1250 Hz through a resonant bandpass plus grit noise, 0.75 s; triggered when the ghost drags a chair (objectMove in behaviours.ts). |
| `object_throw`           | audio | No throw, toss or hurl asset exists in the mixkit catalogue.                                                                                         | impact_deep (mixkit 1143) reversed for the whoosh tail.                                          | Procedural (in-tree): `throwWhoosh` synth (synthesis.ts) — bandpass noise sweeping 420-2200-520 Hz over 0.3 s, with `toyDrop` as the landing.                                                                                             |
| `ball_rolling`           | audio | No continuous ball-rolling loop; mixkit only has discrete ball bounces.                                                                              | ball_bounce_stop (mixkit 2089) is the intended substitute.                                       | Procedural (in-tree): `ballRoll` synth (synthesis.ts) — brown noise through a 900 Hz lowpass with a 6 Hz gain wobble, 1.8 s on the ghostBall tell.                                                                                        |
| `house_settling`         | audio | No dedicated house-settling recording; mixkit has creaking floors but not structural settling.                                                       | floorboard_creak_haunted (336) plus floorboard_creak_slow (178).                                 | Procedural (in-tree): `amb_house_settle` ambience bed (ambience.ts) — brown noise low-passed at 215 Hz with a 96 Hz hum, plus panned door-creak events every 9-26 s; beds start per-map from main's ambience sync.                        |
| `body_fall`              | audio | No clean human-body-drop recording; mixkit only has generic falls.                                                                                   | body_fall_heavy (mixkit 753) is the intended substitute.                                         | Procedural (in-tree, shipped wave 65): `bodyFall` synth (synthesis.ts) — sine thud dropping 70-45 Hz with cloth bursts, layered under the death scream on playerDeath.                                                                    |

## Licences

| Provider  | Licence                           | Terms                         | Attribution required |
| --------- | --------------------------------- | ----------------------------- | -------------------- |
| ambientcg | CC0 1.0 Universal                 | https://ambientcg.com/license | no                   |
| polyhaven | CC0 1.0 Universal                 | https://polyhaven.com/licence | no                   |
| mixkit    | Mixkit Sound Effects Free License | https://mixkit.co/license/    | no                   |

Procedurally generated sets are produced in-repo by `tools/gen-textures.mjs` and are
released with the project under CC0 1.0.

## In CI

`.github/workflows/ci.yml` already runs the full pull in the `assets` job:

```yaml
- name: Fetch and process assets
  run: node tools/fetch-assets.mjs
```

The job uploads `public/assets` as the `game-assets` artifact, which the build and
verify jobs download. The runner image ships GNU `tar`, which cannot read zip
archives, so `fetch-assets.mjs` falls back to a built-in pure-JS zip reader
(`node:zlib.inflateRawSync` over the central directory). Both extractors were verified
to produce byte-identical maps.
