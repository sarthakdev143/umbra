/**
 * Input: pointer lock, key state, and a small action-mapping layer.
 * The controller reads raw state; nothing here knows about gameplay.
 */

export interface InputState {
  forward: number;
  right: number;
  sprint: boolean;
  crouch: boolean;
  jump: boolean;
  interact: boolean;
  yawDelta: number;
  pitchDelta: number;
}

export class InputManager {
  private keys = new Set<string>();
  private yawDelta = 0;
  private pitchDelta = 0;
  private wheelDelta = 0;
  private locked = false;
  private canvas: HTMLCanvasElement | null = null;
  private enabled = true;

  readonly pressed = new Set<string>();
  /** Set when Escape is pressed; the game consumes it. */
  escapePressed = false;

  attach(canvas: HTMLCanvasElement): void {
    this.canvas = canvas;

    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      // A text field has the keyboard: typing in the chat line must not walk
      // the investigator around the house.
      const field = e.target as HTMLElement | null;
      if (
        field &&
        (field.tagName === 'INPUT' ||
          field.tagName === 'TEXTAREA' ||
          field.isContentEditable)
      ) {
        return;
      }
      const code = e.code;
      this.keys.add(code);
      this.pressed.add(code);
      if (
        this.locked &&
        [
          'Space',
          'Tab',
          'KeyE',
          'KeyF',
          'KeyQ',
          'KeyV',
          'F3',
          'Digit1',
          'Digit2',
        ].includes(code)
      ) {
        e.preventDefault();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener(
      'wheel',
      (e) => {
        // The wheel walks the loadout, and only while the mouse is held:
        // menus scroll natively and must not queue loadout steps behind them.
        if (!this.enabled || !this.locked) return;
        // The scroll walks the loadout, so only the direction matters.
        this.wheelDelta += e.deltaY > 0 ? 1 : e.deltaY < 0 ? -1 : 0;
      },
      { passive: true },
    );

    window.addEventListener('blur', () => {
      this.keys.clear();
    });

    document.addEventListener('keydown', (e) => {
      if (e.code === 'Escape') this.escapePressed = true;
    });

    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (!this.locked) this.keys.clear();
      this.onLockChange?.(this.locked);
    });

    document.addEventListener('mousemove', (e) => {
      if (!this.locked || !this.enabled) return;
      this.yawDelta -= e.movementX * 0.0022;
      this.pitchDelta -= e.movementY * 0.0022;
    });
  }

  onLockChange: ((locked: boolean) => void) | null = null;

  requestLock(): void {
    if (!this.canvas || this.locked) return;
    void this.canvas.requestPointerLock?.();
  }

  releaseLock(): void {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  get isLocked(): boolean {
    return this.locked;
  }

  setEnabled(v: boolean): void {
    this.enabled = v;
    if (!v) this.keys.clear();
  }

  /** Consume the accumulated scroll steps: -1 is up, 1 is down. */
  takeWheel(): number {
    const steps = this.wheelDelta;
    this.wheelDelta = 0;
    return steps;
  }

  /** Consume the accumulated mouse delta. */
  takeLook(): { yaw: number; pitch: number } {
    const y = this.yawDelta;
    const p = this.pitchDelta;
    this.yawDelta = 0;
    this.pitchDelta = 0;
    return { yaw: y, pitch: p };
  }

  /** Snapshot of movement intent for this frame. */
  sample(): InputState {
    const k = this.keys;
    const forward = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0);
    const right = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    return {
      forward,
      right,
      sprint: k.has('ShiftLeft') || k.has('ShiftRight'),
      crouch: k.has('ControlLeft') || k.has('KeyC'),
      jump: k.has('Space'),
      interact: k.has('KeyE'),
      yawDelta: 0,
      pitchDelta: 0,
    };
  }

  /** True while the key is held down. */
  isDown(code: string): boolean {
    return this.keys.has(code);
  }

  /** True once, on the frame the key went down. */
  consumePress(code: string): boolean {
    if (this.pressed.has(code)) {
      this.pressed.delete(code);
      return true;
    }
    return false;
  }

  endFrame(): void {
    this.pressed.clear();
  }
}
