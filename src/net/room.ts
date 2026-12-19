/**
 * The room's ledger: who is in the room, in which order, and who owns it.
 *
 * One machine owns the room at a time. Every machine has to agree on which one,
 * and the only thing they all agree about is the order the peers joined in: the
 * relay is the only machine that knows the order for certain, and it hands it
 * out (the whole roster when a peer joins, one arrival or one departure at a
 * time after that). The owner is therefore the first peer of that order.
 *
 * Two rules keep the room from ever having two owners:
 *
 *   1. The owner only changes when the owner leaves. A peer that arrives, or
 *      that comes back after a handover, never takes the room off somebody
 *      else. Without this rule a peer that rejoined could take the contract
 *      away from the machine that took it over.
 *   2. Every machine computes the owner the same way from the same events, so
 *      the room has one owner in every machine's eyes and not just in one.
 *
 * Both transports use this one class, so a relay room and a peer-to-peer room
 * that saw the same arrivals and departures agree about the owner.
 */

export class RoomLedger {
  /** The peers in the room, in the order they joined. */
  private order: string[] = [];

  /** The peer that owns the room right now, or null when the room is empty. */
  private ownerId: string | null = null;

  constructor(private readonly selfId: string) {}

  /** The peers in the room, in the order they joined. */
  get roster(): readonly string[] {
    return this.order;
  }

  /** The peer that owns the room. */
  get owner(): string | null {
    return this.ownerId;
  }

  /** True when the given peer owns the room. */
  owns(id: string): boolean {
    return this.ownerId !== null && this.ownerId === id;
  }

  /** True when this machine owns the room. */
  get isOwner(): boolean {
    return this.owns(this.selfId);
  }

  /**
   * Adopt the room's roster as the relay reports it.
   *
   * This is what a machine does when it joins, and what it does again when it
   * comes back: the relay's order is the truth about the room, and the truth
   * includes whoever took the room over while this machine was away. A peer
   * that is in the roster twice - the relay can briefly hold two connections
   * with one id when a machine comes back before the relay noticed the old
   * one - is counted once: the room has one investigator, not two.
   */
  reset(roster: readonly string[]): void {
    const seen = new Set<string>();
    this.order = [];
    for (const id of roster) {
      if (!id || seen.has(id)) continue;
      seen.add(id);
      this.order.push(id);
    }
    this.ownerId = this.order[0] ?? null;
  }

  /**
   * A peer arrived.
   *
   * The owner does not change: only a departure can hand the room over. An
   * empty room has no owner, so the first peer to arrive owns it.
   */
  admit(id: string): void {
    if (!id || this.order.includes(id)) return;
    this.order.push(id);
    if (!this.ownerId) this.ownerId = id;
  }

  /**
   * A peer left.
   *
   * When the peer that owned the room leaves, the room goes to the next peer
   * of the order - the one that has been in the room longest - so a contract
   * carries on with a new host instead of ending with the old one.
   */
  depart(id: string): void {
    const at = this.order.indexOf(id);
    if (at === -1) return;
    this.order.splice(at, 1);
    if (this.ownerId === id) this.ownerId = this.order[0] ?? null;
  }

  /** True when the peer is in the room. */
  has(id: string): boolean {
    return this.order.includes(id);
  }
}
