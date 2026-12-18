/**
 * The lore behind each ghost.
 *
 * The roster says what a ghost is; the rule table says what it does. This
 * says what it is like to be in a building with it, in the roster's own
 * voice: plain, dry, a little cold.
 *
 * Every line here is true of the code. Where a number is given, it is the
 * number in src/game/ghosts/rules.ts or src/game/ghosts/behaviours.ts, and
 * a mechanic a ghost does not have is never mentioned. tools/inspect-text.ts
 * checks that the roster and this file agree, and that no line here claims
 * something the game does not do.
 */

import type { GhostId } from './ghosts.js';

/**
 * One line per ghost, keyed by ghost id.
 *
 * The type is the roster's own union, so a ghost that is added without a
 * line, or a line without a ghost, is a compile error.
 */
export const GHOST_LORE: Readonly<Record<GhostId, string>> = {
  aswang:
    'It walks faster the longer you watch it, and it tops out at two metres fifty-three after eight seconds and seven tenths of being looked at. It takes no breath between hunts, and it is back before the door has finished swinging.',
  banshee:
    'It picks one of you and leaves the rest of the team alone. It sings twice as often as the other ghosts do, and the singing is how you tell it apart from the rest.',
  dayan:
    'It keeps one pace and changes it only for the one it is watching: two metres twenty-five a second while that one is moving, one metre twenty while they stand still, and only inside ten metres.',
  deildegast:
    'It starts at three metres a second and gives up a tenth of that for every piece of the building your team has moved. Shift the furniture and you have bought yourself time.',
  demon:
    'It hunts at seventy percent sanity, or sooner when its patience runs out; it barely waits between hunts, and now and then it comes at any sanity at all. Incense holds it off for fifty-five percent as long as it holds off the others, and a crucifix reaches half again as far as the marker says.',
  deogen:
    'It always knows where you are. It crosses the building at three metres a second and slows to four tenths of that when it is on top of you, and up close it is barely a shape until your torch finds it. Ask it from inside a metre and it breathes back about a third of the time.',
  gallu:
    'It takes offence at your crucifix, your incense and your salt, and while it is in that mood it walks straight over the piles without leaving a mark. It settles down again after a hunt.',
  goryo:
    'It only shows its silhouette when the room is empty, and only the camera sees it. It stays near the room it likes and rarely roams.',
  hantu:
    'It is slow in a warm room and quick below freezing, and it reads the temperature of the room it is standing in. With the power off it breathes out cold. It takes the salt you pour out and puts it down somewhere else, and it never lights a lamp.',
  jinn: 'It crosses open floor at two and a half metres a second while the power is on and it can see somebody from more than three metres away, and then it takes a quarter of your nerve in one go. It bleeds the nerve off everybody close to it the whole time it is near them.',
  kormos:
    'It hunts by sound. It hears a sprint from thirty metres, a walk from fifteen metres and a crouch from ten metres, and it comes at seventy percent sanity while somebody nearby is running - or sooner, when its patience runs out.',
  mare: 'It likes the dark. It hunts at sixty percent sanity in an unlit room and forty percent in a lit one - or sooner, when its patience runs out. It puts the lights out more often than the others do, and it never puts one back on.',
  moroi:
    'It comes faster the more the team has lost, and it curses whoever spoke to it: that one bleeds nerve twice as fast for twenty seconds. Incense blinds it half again as long as it blinds the others.',
  myling:
    'Its footsteps and its voice carry twelve metres and no further, where the other ghosts carry twenty metres, and it makes its noises more often than the rest of the building does.',
  obake:
    'It wipes the fingerprints that were already there, and sometimes leaves none, and sometimes leaves a pattern of its own. While it hunts it blinks out of shape for the better part of a second.',
  obambo:
    'It keeps two tempers. Calm, it creeps at one metre forty-five and waits until the team is nearly broken; angry, it runs at one metre ninety-five and hunts at sixty-five percent - or sooner, when its patience runs out - and the hunts it starts angry are short.',
  oni: 'It gets busier the closer you are, and it is at its brightest while it hunts. It never makes the airball, the push of air that moves something without touching it, and when it reaches you during one of its own events it takes twice as much.',
  onryo:
    'It blows the flames out, and every third flame it puts out lets it come at any sanity at all. A lit flame within four metres holds it off like a crucifix. It never lights a lamp itself.',
  phantom:
    'Looking at it while it manifests takes two and a half points of nerve a second off you, and now and then it walks to one of the investigators out of nowhere. It stays gone for stretches even during a hunt, and a photograph puts it away for five seconds.',
  poltergeist:
    'It throws three things at once and every one of them takes nerve off the person it is aimed at. It throws through every hunt, and in a room with nothing to throw it is harmless.',
  raiju:
    'It keeps to two and a half metres a second while somebody with their kit out is within ten metres, and it comes at sixty-five percent sanity while your kit is out - or sooner, when its patience runs out. It never puts the power off.',
  revenant:
    'It walks at one metre a second until it has found somebody, and then it comes at three metres a second. When the target is gone it slows back down.',
  shade:
    'It will not hunt or work the world over while anybody shares its room. It hunts at thirty-five percent sanity - or sooner, when its patience runs out - and it would rather the room were empty.',
  spirit:
    'Nothing about it is special, which is the point. Incense holds it off for three minutes, longer than it holds off anything else in the building.',
  thaye:
    'It is loud and quick at the start of the night and slow and quiet by the end. Two metres seventy-five a second falls to one metre a second, and the sanity it hunts at falls from seventy-five percent to fifteen percent, one step a minute - or it comes sooner, when its patience runs out.',
  the_mimic:
    'Every thirty seconds to two minutes it becomes a different ghost and keeps that ghost\u2019s rules. It shows ghost orbs that are not there.',
  the_twins:
    'Two of them, one ghost. They trade over: the slow one keeps a pace of one metre seventy, the other runs at three metres fifteen, and only one of them hunts at a time.',
  wraith:
    'You cannot hear where it is. It comes to one of you out of nowhere, and it never disturbs the salt you pour out.',
  yokai:
    'Talk in its room and it comes earlier: the talking lifts what it hunts at to eighty percent for as long as it lasts - or it comes sooner, when its patience runs out. Once it is hunting it can only pick you up within eight metres.',
  yurei:
    'It bleeds the nerve off everybody close to it and it slams doors on them. Incense puts it down for a while.',
};

/**
 * The line for a ghost, or an empty string when there is no such ghost.
 *
 * The board uses it to say one more thing about the ghost it has named.
 */
export function loreFor(id: string): string {
  return GHOST_LORE[id as GhostId] ?? '';
}
