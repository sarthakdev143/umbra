/**
 * DOM user interface: menus, lobby, HUD, evidence board, results.
 *
 * Everything here is presentation. The game reads settings back through the
 * onSettings callback and never reaches into the DOM directly.
 */

import type { EvidenceId, JournalEntry, PlayerInfo } from '../core/types';

export interface HudModel {
  sanity: number;
  stamina: number;
  battery: number;
  objective: string;
  objectiveSub: string;
  readout: { label: string; value: string } | null;
  prompt: string | null;
  hotbar: { glyph: string; active: boolean; title: string }[];
  evidence: { id: EvidenceId; name: string; found: boolean }[];
  damage: number;
}

export interface Settings {
  quality: 'low' | 'medium' | 'high' | 'ultra';
  volume: number;
  sensitivity: number;
  fov: number;
}

export interface UiHandlers {
  onCreateRoom?: () => void;
  onJoinRoom?: (code: string) => void;
  onSolo?: () => void;
  onStart?: () => void;
  onLeave?: () => void;
  onOpenJournal?: () => void;
  /** The board was closed. */
  onCloseJournal?: () => void;
  onIdentify?: (ghostId: string) => void;
  onCloseMap?: () => void;
  onOpenShop?: () => void;
  onLeaveContract?: () => void;
  onSettings?: (s: Settings) => void;
  onCopyCode?: () => void;
  onCopyLink?: () => void;
  onChatInput?: (text: string) => void;
  onClickWorld?: () => void;
}

const q = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error('[ui] missing element #' + id);
  return el as T;
};

export class UIController {
  settings: Settings = {
    quality: 'medium',
    volume: 0.8,
    sensitivity: 1,
    fov: 72,
  };

  private h: UiHandlers = {};
  private toastTimer = 0;
  /** The names of the people in the room, so the board can name them. */
  private playerNames: Record<string, string> = {};
  /** The ghost the board has narrowed down, if it has narrowed down. */
  private identifyGhost: string | null = null;

  constructor(handlers: UiHandlers = {}) {
    this.h = handlers;
    this.loadSettings();
    this.bind();
    this.buildHotbar([]);
  }

  /** True when the pause overlay is open. */
  isPaused(): boolean {
    return !!document.getElementById('pause')?.classList.contains('active');
  }

  /** Show or hide the pause overlay. */
  togglePause(): void {
    const el = document.getElementById('pause');
    if (!el) return;
    el.classList.toggle('active');
  }

  /** True when the floor plan is open. */
  isMapOpen(): boolean {
    return this.isVisible('map');
  }

  /** Show or hide the floor plan. */
  setMapOpen(open: boolean): void {
    document.getElementById('map')?.classList.toggle('active', open);
  }

  /* ------------------------------------------------------------- binding */

  private bind(): void {
    const on = (id: string, fn: () => void) => {
      const el = document.getElementById(id);
      el?.addEventListener('click', fn);
    };

    on('btn-create', () => this.h.onCreateRoom?.());
    on('btn-solo', () => this.h.onSolo?.());
    on('btn-join', () => this.show('joinpanel'));
    on('btn-join-go', () => {
      const code = (q<HTMLInputElement>('join-code').value || '').trim();
      const err = q('join-err');
      if (!code) {
        err.textContent = 'Enter an invite code.';
        return;
      }
      err.textContent = '';
      this.h.onJoinRoom?.(code);
    });
    on('btn-join-back', () => this.show('menu'));
    on('btn-settings', () => this.show('settingspanel'));
    on('btn-settings-close', () => {
      this.pushSettings();
      this.show('menu');
    });
    on('btn-credits', () => this.show('creditspanel'));
    on('btn-credits-close', () => this.show('menu'));
    on('btn-start', () => this.h.onStart?.());
    on('btn-leave', () => this.h.onLeave?.());
    on('btn-copy-code', () => this.h.onCopyCode?.());
    on('btn-copy-link', () => this.h.onCopyLink?.());
    on('btn-journal-close', () => this.hideJournal());
    const chatInput = document.getElementById('chat-input') as HTMLInputElement | null;
    chatInput?.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        const text = chatInput.value.trim();
        chatInput.value = '';
        chatInput.classList.remove('active');
        chatInput.blur();
        if (text) this.h.onChatInput?.(text);
      } else if (e.key === 'Escape') {
        chatInput.value = '';
        chatInput.classList.remove('active');
        chatInput.blur();
      }
    });
    on('btn-identify', () => {
      if (this.identifyGhost) this.h.onIdentify?.(this.identifyGhost);
    });
    on('btn-map-close', () => {
      this.setMapOpen(false);
      this.h.onCloseMap?.();
    });
    on('btn-shop-close', () => this.hide('shop'));
    on('btn-resume', () => this.hide('pause'));
    on('btn-pause-settings', () => this.show('settingspanel'));
    on('btn-leave-contract', () => {
      this.hide('pause');
      this.h.onLeaveContract?.();
    });
    on('btn-shop', () => this.h.onOpenShop?.());
    on('btn-again', () => this.h.onLeave?.());
    on('btn-results-close', () => this.h.onLeave?.());

    const joinInput = q<HTMLInputElement>('join-code');
    joinInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') q<HTMLButtonElement>('btn-join-go').click();
    });

    q<HTMLInputElement>('set-volume').addEventListener('input', () =>
      this.pushSettings(),
    );
    q<HTMLInputElement>('set-sensitivity').addEventListener('input', () =>
      this.pushSettings(),
    );
    q<HTMLInputElement>('set-fov').addEventListener('input', () => this.pushSettings());
    q<HTMLSelectElement>('set-quality').addEventListener('change', () =>
      this.pushSettings(),
    );

    document.addEventListener('keydown', (e) => {
      if (e.code === 'Tab') {
        e.preventDefault();
        // Tab toggles the board, so the same key opens and closes it.
        if (this.isVisible('journal')) this.hideJournal();
        else this.h.onOpenJournal?.();
      }
      if (e.code === 'Escape' && this.isVisible('journal')) this.hideJournal();
      if (e.code === 'Enter' && this.isVisible('journal')) this.hideJournal();
      if (e.code === 'Enter' && this.isVisible('joinpanel')) {
        q<HTMLButtonElement>('btn-join-go').click();
      }
      // T opens the line to talk on.
      if (e.code === 'KeyT' && !this.isVisible('journal')) {
        e.preventDefault();
        const input = document.getElementById('chat-input') as HTMLInputElement | null;
        if (!input) return;
        input.classList.add('active');
        input.focus();
        // The mouse belongs to the keyboard while the line is open.
        if (document.pointerLockElement) document.exitPointerLock();
      }
    });

    // Clicking the canvas captures the mouse for first-person control.
    document.getElementById('scene')?.addEventListener('click', () => {
      this.h.onClickWorld?.();
    });
  }

  private pushSettings(): void {
    this.settings = {
      quality: q<HTMLSelectElement>('set-quality').value as Settings['quality'],
      volume: Number(q<HTMLInputElement>('set-volume').value) / 100,
      sensitivity: Number(q<HTMLInputElement>('set-sensitivity').value) / 100,
      fov: Number(q<HTMLInputElement>('set-fov').value),
    };
    this.h.onSettings?.(this.settings);
    this.saveSettings();
  }

  loadSettings(): void {
    try {
      const raw = localStorage.getItem('umbra.settings');
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Settings>;
        this.settings = { ...this.settings, ...parsed };
      }
    } catch {
      /* ignore corrupt storage */
    }
    q<HTMLSelectElement>('set-quality').value = this.settings.quality;
    q<HTMLInputElement>('set-volume').value = String(
      Math.round(this.settings.volume * 100),
    );
    q<HTMLInputElement>('set-sensitivity').value = String(
      Math.round(this.settings.sensitivity * 100),
    );
    q<HTMLInputElement>('set-fov').value = String(this.settings.fov);
  }

  private saveSettings(): void {
    try {
      localStorage.setItem('umbra.settings', JSON.stringify(this.settings));
    } catch {
      /* storage may be unavailable */
    }
  }

  /* -------------------------------------------------------------- screens */

  private show(id: string): void {
    this.hide(id === 'menu' ? '' : 'menu');
    document.getElementById(id)?.classList.add('active');
    // The report after the night is the only thing on the screen. The chat
    // sits above the screens so a team can talk in the lobby, and it was
    // drawn over the report's buttons and its text.
    document.getElementById('chat')?.classList.toggle('quiet', id === 'results');
  }

  hide(id: string): void {
    if (id) document.getElementById(id)?.classList.remove('active');
    if (id === 'results') document.getElementById('chat')?.classList.remove('quiet');
  }

  isVisible(id: string): boolean {
    return !!document.getElementById(id)?.classList.contains('active');
  }

  setLoading(pct: number, msg: string): void {
    const fill = document.getElementById('loadfill');
    if (fill) (fill as HTMLElement).style.width = Math.max(0, Math.min(100, pct)) + '%';
    const m = document.getElementById('loadmsg');
    if (m) m.textContent = msg;
  }

  showMenu(): void {
    this.hide('loading');
    this.hide('lobby');
    this.hide('journal');
    this.hide('map');
    this.hide('results');
    this.hide('joinpanel');
    this.show('menu');
  }

  showLobby(
    code: string,
    players: Record<string, PlayerInfo>,
    isHost: boolean,
    maps: { id: string; name: string }[],
    speaking?: ReadonlySet<string>,
  ): void {
    this.hide('loading');
    this.hide('menu');
    this.hide('results');
    this.show('lobby');
    q('room-code').textContent = code;
    q('lobby-title').textContent = isHost
      ? 'Waiting for investigators'
      : 'Connected — waiting for the host';
    this.playerNames = {};
    for (const [id, p] of Object.entries(players)) {
      this.playerNames[id] = p.name || 'Investigator';
    }
    const list = q('playerlist');
    list.innerHTML = '';
    for (const p of Object.values(players)) {
      const row = document.createElement('div');
      row.className = 'prow';
      row.innerHTML =
        '<span class="dot" style="background:' +
        (p.color || '#888') +
        '"></span><span>' +
        (p.name || 'Investigator') +
        '</span>' +
        '<span class="tag' +
        (p.isHost ? ' host' : '') +
        '">' +
        (p.isHost ? 'HOST' : p.isBot ? 'AI' : 'PLAYER') +
        '</span>' +
        (speaking && speaking.has(p.id) ? '<span class="spk">SPEAKING</span>' : '');
      list.appendChild(row);
    }
    const sel = q<HTMLSelectElement>('lobby-map');
    const current = sel.value;
    sel.innerHTML = '';
    for (const m of maps) {
      const o = document.createElement('option');
      o.value = m.id;
      o.textContent = m.name;
      sel.appendChild(o);
    }
    if (current) sel.value = current;
    (q<HTMLButtonElement>('btn-start') as HTMLButtonElement).style.display = isHost
      ? ''
      : 'none';
  }

  showHud(on: boolean): void {
    document.getElementById('hud')?.classList.toggle('active', on);
  }

  setLockHint(on: boolean): void {
    document.getElementById('lockhint')?.classList.toggle('active', on);
  }

  showResults(title: string, bodyHtml: string): void {
    this.hide('lobby');
    this.show('results');
    q('results-title').textContent = title;
    q('results-body').innerHTML = bodyHtml;
  }

  showJournal(
    entries: JournalEntry[],
    evidence: { id: EvidenceId; name: string }[],
    candidates: { id: string; name: string }[],
    solvedId: string | null = null,
    totalGhosts = candidates.length,
    hints: string[] = [],
    progress = 0,
  ): void {
    const found = new Set(entries.map((e) => e.evidence));
    const grid = q('journal-grid');
    grid.innerHTML = '';
    for (const e of evidence) {
      const card = document.createElement('div');
      const who = entries.find((x) => x.evidence === e.id);
      card.className =
        'ecard' +
        (found.has(e.id) ? ' found' : '') +
        (who?.unreliable ? ' unreliable' : '');
      card.innerHTML =
        '<div>' +
        (found.has(e.id) ? e.name : '— — —') +
        '</div><div class="who">' +
        (who
          ? (who.unreliable ? 'unreliable, found by ' : 'found by ') +
            (this.playerNames[who.playerId] ?? who.playerId.slice(0, 6))
          : 'unconfirmed') +
        '</div>';
      grid.appendChild(card);
    }

    // The ghosts the evidence still allows, listed under the readings.
    const chips = q('journal-chips');
    chips.innerHTML = '';
    for (const c of candidates) {
      const chip = document.createElement('span');
      const solved = solvedId !== null && c.id === 'ghost:' + solvedId;
      chip.className = 'chip' + (solved ? ' solved' : '');
      chip.textContent = c.name;
      chips.appendChild(chip);
    }
    // The submission button appears when the readings leave one ghost. The
    // contract is won when the team says so, not when the board notices.
    this.identifyGhost = solvedId;
    const identify = document.getElementById(
      'btn-identify',
    ) as HTMLButtonElement | null;
    if (identify) {
      const name = candidates.find((c) => c.id === 'ghost:' + solvedId)?.name ?? '';
      identify.style.display = solvedId ? '' : 'none';
      identify.textContent = name ? 'Identify ' + name : 'Submit the ghost';
    }

    const title = q('journal-candidates').querySelector('.title');
    if (title) {
      title.textContent =
        'CANDIDATES — ' + candidates.length + ' of ' + totalGhosts + ' REMAIN';
    }

    q('journal-summary').textContent = entries.length
      ? entries.length === 1
        ? 'One reading on the board. The roster narrows with every one.'
        : entries.length + ' readings on the board. The roster narrows with every one.'
      : 'No evidence recorded yet. Every ghost is still possible.';

    // What to look for next: the readings that would rule the most ghosts out.
    const hint = document.getElementById('journal-hints');
    if (hint) {
      hint.textContent = hints.length ? 'Look for: ' + hints.join(' \u00b7 ') : '';
    }

    // How close the team is to a conclusion.
    const bar = document.getElementById('journal-progress');
    if (bar) {
      const pct = Math.round(Math.max(0, Math.min(1, progress)) * 100);
      bar.style.width = pct + '%';
    }
    this.show('journal');
  }

  /**
   * The names of the people in the room.
   *
   * The lobby is the only screen that used to know them, and it is closed
   * during a contract, so the board and the chat said "bot-0" for the three
   * investigators the game plays for you.
   */
  setPlayerNames(players: Record<string, { name?: string }>): void {
    const names: Record<string, string> = {};
    for (const [id, p] of Object.entries(players)) {
      names[id] = p.name || 'Investigator';
    }
    this.playerNames = names;
  }

  /** Close the evidence board. */
  hideJournal(): void {
    this.hide('journal');
    this.h.onCloseJournal?.();
  }

  /**
   * Render the truck shop. Each item shows its price, how many are owned, and the
   * upgrade track with the cost of the next level.
   */
  showShop(
    money: number,
    items: {
      id: string;
      name: string;
      description: string;
      price: number;
      owned: number;
      maxCarry: number;
      upgradeLevel: number;
      maxLevel: number;
      upgradeCost: number;
      canAfford: boolean;
      canUpgrade: boolean;
    }[],
    onBuy: (id: string) => void,
    onUpgrade: (id: string) => void,
  ): void {
    const moneyEl = document.getElementById('shop-money');
    if (moneyEl) moneyEl.textContent = '$' + money;
    const grid = document.getElementById('shop-grid');
    if (!grid) return;
    grid.innerHTML = '';

    for (const item of items) {
      const card = document.createElement('div');
      card.className = 'shopitem';

      const meta = document.createElement('div');
      meta.className = 'meta';
      meta.innerHTML =
        '<span class="price">$' +
        item.price +
        '</span><span>' +
        (item.owned >= item.maxCarry
          ? '<span class="max">MAX ' + item.owned + '/' + item.maxCarry + '</span>'
          : '<span>' + item.owned + '/' + item.maxCarry + '</span>') +
        '</span>';
      card.appendChild(meta);

      const name = document.createElement('div');
      name.className = 'nm';
      name.textContent = item.name;
      card.appendChild(name);

      const desc = document.createElement('div');
      desc.className = 'ds';
      desc.textContent = item.description;
      card.appendChild(desc);

      const btns = document.createElement('div');
      btns.className = 'shopbtns';

      const buy = document.createElement('button');
      buy.textContent = item.owned >= item.maxCarry ? 'Maxed' : 'Buy';
      buy.disabled = !item.canAfford || item.owned >= item.maxCarry;
      buy.addEventListener('click', () => onBuy(item.id));
      btns.appendChild(buy);

      const up = document.createElement('button');
      up.textContent =
        item.upgradeLevel >= item.maxLevel
          ? 'Upgrade max'
          : 'Upgrade $' + item.upgradeCost;
      up.disabled = !item.canUpgrade;
      up.addEventListener('click', () => onUpgrade(item.id));
      btns.appendChild(up);

      card.appendChild(btns);

      const lvl = document.createElement('div');
      lvl.className = 'meta';
      lvl.innerHTML =
        '<span>Upgrade level</span><span class="lvl">' +
        item.upgradeLevel +
        ' / ' +
        item.maxLevel +
        '</span>';
      card.appendChild(lvl);

      grid.appendChild(card);
    }

    this.show('shop');
  }

  /** Show a failure in the lobby, where the player can see it. */
  setLobbyError(message: string): void {
    const el = document.getElementById('lobby-err');
    if (el) el.textContent = message;
  }

  /**
   * Show a failure in the join panel.
   *
   * The join panel is its own screen with its own error line, and the lobby's
   * error line is on a different one, so a failure has to be written where
   * the player is actually looking.
   */
  setJoinError(message: string): void {
    const el = document.getElementById('join-err');
    if (el) el.textContent = message;
  }

  /** Show the voice state: whether this player is transmitting, and who else is. */
  setVoice(talking: boolean): void {
    const el = document.getElementById('voice');
    if (el) el.classList.toggle('active', talking);
    const label = document.getElementById('voice-label');
    if (label) label.textContent = talking ? 'TRANSMITTING' : 'MIC OFF';
  }

  /* ------------------------------------------------------------------ HUD */

  updateHud(m: HudModel): void {
    (document.getElementById('sanityFill') as HTMLElement).style.height =
      Math.max(0, Math.min(100, m.sanity)) + '%';
    (document.getElementById('staminaFill') as HTMLElement).style.height =
      Math.max(0, Math.min(100, m.stamina)) + '%';
    (document.getElementById('batteryFill') as HTMLElement).style.height =
      Math.max(0, Math.min(100, m.battery)) + '%';

    const obj = document.getElementById('objective');
    if (obj) {
      obj.innerHTML =
        m.objective + '<span class="sub">' + (m.objectiveSub || '') + '</span>';
    }

    const ro = document.getElementById('readout-value');
    if (ro) ro.textContent = m.readout ? m.readout.value : '—';
    const rl = document.querySelector('#readout .lbl');
    if (rl) rl.textContent = m.readout ? m.readout.label : 'Equipment';

    const prompt = document.getElementById('prompt');
    if (prompt) {
      prompt.style.display = m.prompt ? 'block' : 'none';
      prompt.innerHTML = m.prompt ?? '';
    }

    const dmg = document.getElementById('damage');
    if (dmg)
      (dmg as HTMLElement).style.opacity = String(Math.max(0, Math.min(1, m.damage)));

    this.buildHotbar(m.hotbar);

    const hints = document.getElementById('evidence-hints');
    if (hints) {
      hints.innerHTML =
        '<div class="title">EVIDENCE</div>' +
        m.evidence
          .map(
            (e) =>
              '<div class="' +
              (e.found ? 'found' : '') +
              '">' +
              (e.found ? e.name : '· · · · · ·') +
              '</div>',
          )
          .join('');
    }
  }

  private buildHotbar(
    slots: { glyph: string; active: boolean; title: string }[],
  ): void {
    const bar = document.getElementById('hotbar');
    if (!bar) return;
    bar.innerHTML = '';
    for (const s of slots) {
      const el = document.createElement('div');
      el.className = 'slot' + (s.active ? ' active' : '');
      el.textContent = s.glyph;
      el.title = s.title;
      bar.appendChild(el);
    }
    this.buildLegend(slots);
  }

  /**
   * The legend on the pause screen.
   *
   * The belt along the bottom of the screen is two letters per tool and
   * nothing told a new player what they were, so the pause screen names every
   * one of them and gives the key that picks it.
   */
  private buildLegend(slots: { glyph: string; title: string }[]): void {
    const el = document.getElementById('tool-legend');
    if (!el) return;
    // The belt is rebuilt every frame, but the legend only changes when the
    // loadout does.
    const signature = slots.map((s) => s.glyph + s.title).join('|');
    if (el.getAttribute('data-signature') === signature) return;
    el.setAttribute('data-signature', signature);
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
    el.innerHTML = slots
      .map(
        (s, i) =>
          '<div class="legend-row"><span class="legend-key">' +
          (keys[i] ?? '-') +
          '</span><span class="legend-glyph">' +
          s.glyph +
          '</span><span class="legend-name">' +
          s.title +
          '</span></div>',
      )
      .join('');
  }

  /** A busy state for a button, so a click never looks like it did nothing. */
  setBusy(busy: boolean, label?: string): void {
    const btn = document.getElementById('btn-create') as HTMLButtonElement | null;
    if (!btn) return;
    btn.disabled = busy;
    btn.textContent = busy ? (label ?? 'Connecting…') : 'Create room';
  }

  /**
   * The performance overlay, or null to hide it.
   *
   * Every number the game has measured so far came from a machine with no
   * GPU, so the player can read the real ones on their own hardware.
   */
  setPerf(text: string | null): void {
    const el = document.getElementById('perf');
    if (!el) return;
    el.textContent = text ?? '';
    el.style.display = text === null ? 'none' : 'block';
  }

  toast(msg: string): void {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => el.classList.remove('show'), 2400);
  }

  chat(id: string, text: string): void {
    const el = document.getElementById('chat');
    if (!el) return;
    const line = document.createElement('div');
    // The name, not the id: a line from t8w3i tells the team nothing.
    const who = this.playerNames[id] ?? id.slice(0, 6);
    line.innerHTML = '<b>' + escapeHtml(who) + '</b> ' + escapeHtml(text);
    el.appendChild(line);
    while (el.childElementCount > 7) el.removeChild(el.firstChild!);
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => {
    switch (c) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}
