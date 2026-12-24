/**
 * The optional sub-systems, loaded at boot one by one.
 *
 * Each dynamic import keeps its own try/catch: a module that fails to load
 * only loses its own system and logs a warning, never the boot. The host
 * hands in setters and the two host callbacks by view, so this module owns
 * the import list, assignment order and failure swallowing and needs nothing
 * back from main.ts. The import specifiers stay literal so the bundler still
 * splits each sub-system into its own lazy chunk.
 */

/** The economy module slice the boot calls. */
export interface ModuleLoaderEconomyModule {
  createEconomy(initial?: unknown): unknown;
  loadCareer(storage: unknown): unknown;
}

/** The authored data tables the boot maps into the host state. */
export interface ModuleLoaderDataModule {
  EVIDENCE_DEFS: readonly { id: string; name: string }[];
  GHOST_ROSTER: readonly {
    id: string;
    name: string;
    evidence: string[];
    difficulty: number;
    [key: string]: unknown;
  }[];
  TOOL_DEFS: readonly {
    id: string;
    name: string;
    description: string;
    price: number;
    maxCarry: number;
  }[];
  MAP_SPECS: readonly { id: string; name: string; subtitle: string }[];
}

/** The host state and sinks the optional-module boot reads and fills. */
export interface ModuleLoaderView {
  setLevelGen(module: unknown): void;
  setEconomyModule(module: ModuleLoaderEconomyModule): void;
  /** Read the stored wallet; called after the economy module is set. */
  loadWallet(): unknown;
  setEconomy(economy: unknown): void;
  setCareer(career: unknown): void;
  /** The storage the career record is read from. */
  storage(): unknown;
  setBotFactory(factory: unknown): void;
  setPropFactories(factories: Record<string, () => unknown>): void;
  setVoiceFactory(factory: unknown): void;
  setDirectorFactory(factory: unknown): void;
  setObjectiveFactory(factory: unknown): void;
  setRulesModule(module: unknown): void;
  /** Refresh the difficulty profile from the rules module just loaded. */
  applyDifficultyProfile(): void;
  setContractFactory(factory: unknown): void;
  setGhostFactory(factory: unknown): void;
  setDataModule(data: ModuleLoaderDataModule): void;
  setEvidenceDefs(defs: { id: string; name: string }[]): void;
  setGhostDefs(defs: Record<string, unknown>[]): void;
  setGhostRoster(
    roster: { id: string; name: string; evidence: string[]; difficulty: number }[],
  ): void;
  setToolCatalogue(
    tools: {
      id: string;
      name: string;
      description: string;
      price: number;
      maxCarry: number;
    }[],
  ): void;
  setMaps(maps: { id: string; name: string; subtitle: string }[]): void;
  mapId(): string;
  setMapId(id: string): void;
}

/** Load every optional sub-system the game can run without. */
export async function loadOptionalModules(view: ModuleLoaderView): Promise<void> {
  try {
    view.setLevelGen(await import('./level/index.js'));
  } catch (e: unknown) {
    console.warn('[main] no level module', e);
  }
  let economyModule: ModuleLoaderEconomyModule | null = null;
  try {
    economyModule =
      (await import('./economy/index.js')) as unknown as ModuleLoaderEconomyModule;
    view.setEconomyModule(economyModule);
    view.setEconomy(economyModule.createEconomy(view.loadWallet()));
  } catch (e: unknown) {
    console.warn('[main] no economy module', e);
  }
  try {
    if (!economyModule) throw new Error('the economy module is unavailable');
    view.setCareer(economyModule.loadCareer(view.storage()));
  } catch (e: unknown) {
    console.warn('[main] no career record', e);
  }
  try {
    const botMod = (await import('../bot/index.js')) as unknown as {
      createBot(o: unknown): unknown;
      botName(i: number): string;
    };
    view.setBotFactory(botMod);
  } catch (e: unknown) {
    console.warn('[main] no bot module', e);
  }
  try {
    const propsMod = (await import('./props/index.js')) as unknown as {
      PROP_FACTORIES: Record<string, () => unknown>;
    };
    view.setPropFactories(propsMod.PROP_FACTORIES);
  } catch (e: unknown) {
    console.warn('[main] no props module', e);
  }
  try {
    const voiceMod = (await import('./voice/index.js')) as unknown as {
      createVoiceController(t: unknown): unknown;
    };
    view.setVoiceFactory(voiceMod);
  } catch (e: unknown) {
    console.warn('[main] no voice module', e);
  }
  try {
    const directorMod = (await import('./audio-director/index.js')) as unknown as {
      createAudioDirector(a: unknown): unknown;
    };
    view.setDirectorFactory(directorMod);
  } catch (e: unknown) {
    console.warn('[main] no audio director', e);
  }
  try {
    const objectivesMod = (await import('./objectives/index.js')) as unknown as {
      createObjectiveSystem(): unknown;
    };
    view.setObjectiveFactory(objectivesMod);
  } catch (e: unknown) {
    console.warn('[main] no objectives module', e);
  }
  try {
    view.setRulesModule(await import('./rules/index.js'));
    view.applyDifficultyProfile();
  } catch (e: unknown) {
    console.warn('[main] no rules module', e);
  }
  try {
    view.setContractFactory(await import('./contracts/index.js'));
  } catch (e: unknown) {
    console.warn('[main] no contract generator', e);
  }
  try {
    view.setGhostFactory(await import('./ghosts/index.js'));
  } catch (e: unknown) {
    console.warn('[main] no ghost module', e);
  }
  try {
    const data = (await import('./data/index.js')) as unknown as ModuleLoaderDataModule;
    view.setDataModule(data);
    view.setEvidenceDefs(data.EVIDENCE_DEFS.map((e) => ({ id: e.id, name: e.name })));
    view.setGhostDefs(data.GHOST_ROSTER.map((g) => ({ ...g })));
    view.setGhostRoster(
      data.GHOST_ROSTER.map((g) => ({
        id: g.id,
        name: g.name,
        evidence: g.evidence,
        difficulty: g.difficulty,
      })),
    );
    view.setToolCatalogue(
      data.TOOL_DEFS.map((t) => ({
        id: t.id,
        name: t.name,
        description: t.description,
        price: t.price,
        maxCarry: t.maxCarry,
      })),
    );
    const maps = data.MAP_SPECS.map((m) => ({
      id: m.id,
      name: m.name,
      subtitle: m.subtitle,
    }));
    view.setMaps(maps);
    if (maps.length && !maps.some((m) => m.id === view.mapId())) {
      view.setMapId(maps[0].id);
    }
  } catch (e: unknown) {
    console.warn('[main] no data module', e);
  }
}
