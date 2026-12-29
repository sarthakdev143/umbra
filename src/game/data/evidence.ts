/**
 * Evidence roster.
 *
 * The real game has seven identifying evidence types (EMF Level 5, Ghost Orb,
 * Spirit Box, Freezing Temperatures, Ultraviolet, Ghost Writing, D.O.T.S.
 * Projector). This clone keeps those seven plus seven extra journal entries
 * that the real game surfaces as interactions or ghost events:
 * Fingerprints, Footprints, Ghost Orb ("ball"), Flame, Salt, Voodoo Doll,
 * Light flicker and Smudge burn.
 *
 * Evidence ids are stable snake_case strings used as asset keys and in the
 * network journal payload.
 */

import type { EvidenceDef } from './schema';

const EVIDENCE_LIST = [
  {
    id: 'emf5',
    name: 'Rudraksha Spandan',
    hint: 'The Rudraksha Spandan hit level 5',
    tool: 'emf',
    glyph: 'RS',
  },
  {
    id: 'spiritbox',
    name: 'Akashvani',
    hint: 'The ghost answered a question',
    tool: 'spiritbox',
    glyph: 'AK',
  },
  {
    id: 'uv',
    name: 'Kumkum Ash',
    hint: 'Kumkum Ash reacted to something in the room',
    tool: 'uv',
    glyph: 'KA',
  },
  {
    id: 'dots',
    name: 'Darpan Chhaya',
    hint: 'A silhouette crossed the projector beams',
    tool: 'dots',
    glyph: 'DC',
  },
  {
    id: 'writing',
    name: 'Ghost Writing',
    hint: 'The ghost wrote in the book',
    tool: 'book',
    glyph: 'GW',
  },
  {
    id: 'freezing',
    name: 'Sheet Lahar',
    hint: 'Temperature dropped to 8.5 C or below',
    tool: 'thermometer',
    glyph: 'SL',
  },
  {
    id: 'fingerprints',
    name: 'Fingerprints',
    hint: 'Kumkum Ash revealed fingerprints on an object',
    tool: 'uv',
    glyph: 'FP',
  },
  {
    id: 'ball',
    name: 'Ghost Orb',
    hint: 'A floating ball of light on the camera feed',
    tool: 'camera',
    glyph: 'OR',
  },
  {
    id: 'candle',
    name: 'Flame',
    hint: 'A flame was extinguished by the ghost',
    tool: 'candle',
    glyph: 'FL',
  },
  {
    id: 'salt',
    name: 'Salt Disturbed',
    hint: 'A salt pile was disturbed by the ghost',
    tool: 'salt',
    glyph: 'SA',
  },
  {
    id: 'doll',
    name: 'Voodoo Doll',
    hint: 'A cursed doll was found and photographed',
    tool: 'camera',
    glyph: 'DO',
  },
  {
    id: 'footprints',
    name: 'Footprints',
    hint: 'Kumkum Ash revealed footprints in the salt',
    tool: 'uv',
    glyph: 'FT',
  },
  {
    id: 'light',
    name: 'Light Flicker',
    hint: 'The lights flickered nearby',
    tool: 'flashlight',
    glyph: 'LI',
  },
  {
    id: 'smudge',
    name: 'Smudge Burn',
    hint: 'The ghost was blinded or repelled by incense',
    tool: 'smudge',
    glyph: 'SM',
  },
] as const satisfies readonly EvidenceDef[];

/** Mutable roster consumed by the journal and the match system. */
export const EVIDENCE_DEFS: EvidenceDef[] = [...EVIDENCE_LIST];

/** Stable literal union of evidence ids. */
export type EvidenceId = (typeof EVIDENCE_LIST)[number]['id'];

/** Look an evidence type up by id. Returns undefined for unknown ids. */
export function getEvidence(id: string): EvidenceDef | undefined {
  return EVIDENCE_DEFS.find((e) => e.id === id);
}
