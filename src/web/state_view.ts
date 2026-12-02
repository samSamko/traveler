import type { WorldDatabase } from '../db/loader.ts';
import type { Character, CharacterBioBeat, ChoiceOption, DungeonState, GameState, InventoryItem } from '../types.ts';
import { canParleyInCombat, syncActiveCombatTurnPc } from '../combat.ts';
import { getActiveMiseryEffects } from '../rules/calendar.ts';
import { renderDungeonMap } from '../rules/dungeon.ts';
import { SHOP_CATALOG, getItemSellValue } from '../rules/shop.ts';
import { loadMetaProfile } from '../save.ts';

export interface WebActionPayload {
  type: 'choice' | 'command' | 'save';
  index?: number;
  command?: string;
}

export interface WebButton {
  id: string;
  label: string;
  tooltip: string;
  tone?: 'default' | 'danger' | 'accent' | 'muted';
  disabled?: boolean;
  action?: WebActionPayload;
  submenu?: 'targets' | 'observe_targets' | 'omen_max' | 'omen_dr' | 'items' | 'cast' | 'equip' | 'omen_arm' | 'move' | 'skills';
}

export interface WebItemView {
  index: number; // 1-based for commands
  id: string;
  name: string;
  kind: InventoryItem['kind'];
  uses?: number;
  description: string;
  sellValue: number;
  canUse: boolean;
  canEquip: boolean;
  isScroll: boolean;
  scrollIndex?: number; // 1-based index among scrolls
}

export interface WebFeatureView {
  name: string;
  description: string;
}

export interface WebCharacterView {
  index: number;
  id: string;
  name: string;
  classId: string;
  className: string;
  status: string;
  brokenNote: string | null;
  hp: number;
  maxHp: number;
  abilities: Record<'strength' | 'agility' | 'presence' | 'toughness', number>;
  omens: number;
  omenDie: number;
  omenArmed: string | null;
  powersRemaining: number;
  powersMaxToday: number;
  silver: number;
  foodDays: number;
  waterDays: number;
  infected: boolean;
  weapon: {
    name: string;
    damageDie: string;
    ranged: boolean;
    twoHanded: boolean;
    broken: boolean;
    ammo: number;
  };
  armor: {
    name: string;
    tier: number;
    maxTier: number;
    soakDie: string | null;
    drPenalty: string;
    hasShield: boolean;
    shieldArmed: boolean;
  };
  carryingCount: number;
  carryingCapacity: number;
  containerName: string;
  traits: {
    origin: string;
    terrible: [string, string];
    brokenBody: string;
    badHabit: string;
    troublingTale: string;
  };
  statusTags: string[];
  notes: string[];
  bioSummary: string;
  bioBeats: CharacterBioBeat[];
  creationRolls?: Record<string, string>;
  features: WebFeatureView[];
  inventory: WebItemView[];
  scrolls: Array<{ scrollIndex: number; name: string; kind: string; description: string }>;
}

export interface WebViewState {
  hasRun: boolean;
  hasSavedRun: boolean;
  mode: GameState['mode'] | 'title';
  phase: GameState['activeContract']['phase'] | null;
  gameOverReason: string | null;
  activePcIndex: number;
  regionName: string;
  regionSummary: string;
  weather: string;
  calendar: {
    day: number;
    hour: number;
    die: number;
    triggeredCount: number;
    miseries: Array<{ code: string; text: string }>;
    activeRuleSummaries: string[];
    worldEnded: boolean;
  } | null;
  contract: {
    number: number;
    size: string;
    patronName: string;
    objectiveTitle: string;
    targetName: string;
    dungeonName: string;
    rewardSilver: number;
    travelLegsRemaining: number;
    objectiveSecured: boolean;
    bossSlain: boolean;
    prophecies: [string, string];
    prophecyRevealed: boolean;
    prophecyTruthIndex?: number;
  } | null;
  party: WebCharacterView[];
  followers: GameState['party']['followers'];
  combat: {
    round: number;
    canParley: boolean;
    initiativeOrder: Array<{ id: string; name: string; isActive: boolean }>;
    enemies: Array<{
      index: number; // 1-based
      name: string;
      creatureId: string;
      observed: boolean;
      observedBonus: boolean;
      woundTier: 'Unscathed' | 'Wounded' | 'Bloodied' | 'Near Death';
      hp: number | null;
      maxHp: number | null;
      armorName: string;
      armorDie: string | null;
      attackName: string;
      damageDie: string;
      attackDr: number | null;
      defenceDr: number | null;
      special: string;
      bounty: string;
      status: string;
    }>;
  } | null;
  dungeon: {
    name: string;
    floor: number;
    floors: number;
    currentRoomId: number;
    currentRoomLabel: string;
    centralHazardName: string;
    bossName: string;
    hasBossKey: boolean;
    puzzleSolved: boolean;
    visitedCount: number;
    totalRooms: number;
    mapText: string;
    exits: Array<{ roomId: number; label: string; visited: boolean; locked: boolean; floorDiff: boolean; floor: number }>;
  } | null;
  shop: {
    available: boolean;
    inflationStacks: number;
    entries: Array<{ num: number; id: string; label: string; cost: number; canAfford: boolean }>;
  };
  chronicle: string[];
  graveyard: ReturnType<typeof loadMetaProfile>;
  narrationParagraphs: string[];
  situation: {
    where: string;
    goal: string;
    status: string;
    lead: string;
  } | null;
  events: Array<{ kind: 'narrative' | 'roll' | 'crit' | 'danger'; text: string }>;
  buttons: WebButton[];
  classes: Array<{ id: string; name: string; description: string }>;
}

function armorSoakDie(tier: number): string | null {
  if (tier === 3) return 'd6';
  if (tier === 2) return 'd4';
  if (tier === 1) return 'd2';
  return null;
}

function armorPenaltyText(maxTier: number): string {
  if (maxTier === 3) return '+4 AGI DR, +2 Def DR';
  if (maxTier === 2) return '+2 AGI DR, +2 Def DR';
  return 'No DR penalty';
}

function describeInventoryItem(item: InventoryItem, world: WorldDatabase): string {
  if (item.notes && item.notes.trim().length > 0) return item.notes;
  if (item.kind === 'unclean_scroll' || item.kind === 'sacred_scroll') {
    const pool = item.kind === 'unclean_scroll' ? world.uncleanScrolls : world.sacredScrolls;
    const found = pool.find((s) => s.roll === item.scrollRoll || item.name.includes(s.name));
    if (found) return found.effect;
  }
  const lower = item.name.toLowerCase();
  const relic = world.occultTreasures.find((t) => lower.includes(t.name.toLowerCase()));
  if (relic) return relic.effect;
  const shop = world.shopItems.find((s) => lower.includes(s.name.toLowerCase()));
  if (shop && shop.notes) return shop.notes;
  const dec = world.herbmasterDecoctions.find((d) => lower.includes(d.name.toLowerCase()));
  if (dec) return dec.effect;
  if (item.kind === 'medicine') return 'Restores d6 HP and halts bleeding or infection.';
  if (item.kind === 'poison') return 'Coats a weapon (+d6 damage on hit) or poisons a target.';
  if (item.kind === 'food') return 'Edible provisions that stave off starvation during rest.';
  if (item.kind === 'treasure') return 'Valuable trophy or curio that can be sold to the Quartermaster.';
  if (item.kind === 'shield') return 'Reduces incoming damage by 1, or shatters to negate one full strike.';
  if (item.kind === 'beast') return 'Loyal or coerced creature travelling alongside your party.';
  return 'Adventuring gear carried in your pack.';
}

function isUsableItem(item: InventoryItem): boolean {
  const lower = item.name.toLowerCase();
  if (item.kind === 'medicine' || item.kind === 'poison' || item.kind === 'decoction' || item.kind === 'relic' || item.kind === 'food') {
    return true;
  }
  return lower.includes('lard') || lower.includes('elixir') || lower.includes('torch') || lower.includes('water of life');
}

function isEquippableItem(item: InventoryItem, world: WorldDatabase): boolean {
  if (item.kind === 'shield') return true;
  const lower = item.name.toLowerCase();
  if (lower.includes('backup weapon:') || lower.includes('shield')) return true;
  return world.weapons.some((w) => w.id !== 'unarmed' && lower.includes(w.name.toLowerCase()));
}

function deriveShortLabel(opt: ChoiceOption): string {
  if (opt.shortLabel) return opt.shortLabel;
  const id = opt.actionId;
  if (id === 'briefing_question_seer') return 'Ask Seer';
  if (id === 'briefing_buy_supplies') return 'Supplies';
  if (id === 'briefing_hire_outcast') return 'Hire Sellsword';
  if (id === 'briefing_depart') return 'Depart';
  if (id.startsWith('briefing_class_')) return 'Class Edge';
  if (id === 'travel_advance') return 'March';
  if (id === 'travel_scout') return 'Scout';
  if (id === 'travel_rest') return 'Catch Breath';
  if (id === 'vignette_act') return 'Investigate';
  if (id === 'vignette_bypass') return 'Pass By';
  if (id === 'dungeon_plunder') return 'Plunder';
  if (id === 'dungeon_leave') return opt.label.includes('COMPLETE') ? 'Turn In' : 'Surface';
  if (id === 'doff_heavy_armor') return 'Stash Armor';
  if (id === 'don_heavy_armor') return 'Wear Armor';
  if (id === 'riddle_force') return 'Force Door';
  if (id === 'riddle_answer') {
    const m = opt.label.match(/"([^"]+)"/);
    return m ? m[1].slice(0, 16) : 'Answer';
  }
  if (id === 'dungeon_move') {
    const m = opt.label.match(/Room #(\d+): ([^[\n]+)/);
    if (m) {
      const name = m[2].trim();
      return name === 'Unexplored passage' ? `Room #${m[1]}` : name.split(' ').slice(0, 2).join(' ');
    }
    return 'Move';
  }
  if (id.startsWith('trait:')) {
    const m = opt.label.match(/^\[([^\]]+)\]/);
    return m ? m[1].slice(0, 16) : 'Trait';
  }
  const target = typeof opt.targetId === 'string' ? opt.targetId : '';
  const byTarget: Record<string, string> = {
    butterflies: 'Eat Moths',
    feast_table: 'Sit Table',
    bookshelf: 'Read Books',
    ransack: 'Ransack',
    prisoners: 'Prisoners',
    pit_trap: 'Inspect Floor',
    pump: 'Drink Pump',
    hatch: 'Use Hatch',
    hazard_cross: 'Brave Hazard',
    statue_socket: 'Use Idol',
    objective: 'Claim Target',
    rival_camp: 'Parley Camp',
    sarcophagus: 'Open Coffin',
    bazaar: 'Trade',
    spirit: 'Speak Spirit',
    sabotage_altar: 'Sabotage',
    inscription_cipher: 'Decipher',
    blood_altar: 'Feed Blood',
    stray_beast: 'Coax Beast',
    shrine_offering: 'Shrine',
    ossuary_loot: 'Search Bones',
    offering_scale: 'Weigh Scale',
    read_graffiti: 'Read Wall',
  };
  if (target && byTarget[target]) return byTarget[target];
  return opt.label.split(/\s+/).slice(0, 2).join(' ');
}

function classifyEvent(line: string): 'narrative' | 'roll' | 'crit' | 'danger' {
  if (line.startsWith('[Roll]') || (/\bd\d+\(\d+/.test(line) && /(?:vs DR\d+|SUCCESS|FAILURE|\[CRIT!\]|\[FUMBLE!\])/.test(line))) {
    return 'roll';
  }
  if (line.includes('CRIT!') || line.includes('SLAIN')) return 'crit';
  if (
    line.includes('FUMBLE!') ||
    line.includes('DEAD') ||
    line.includes('BROKEN') ||
    line.includes('MISERY ') ||
    line.includes('INFECTED') ||
    line.includes('TRAP TRIGGERED')
  ) {
    return 'danger';
  }
  return 'narrative';
}

function buildFeatureViews(pc: GameState['party']['members'][number], world: WorldDatabase): WebFeatureView[] {
  const cls = world.classesById[pc.classId];
  const list = pc.classFeatures.map((raw) => {
    const colonIdx = raw.indexOf(':');
    const name = colonIdx > 0 ? raw.slice(0, colonIdx).trim() : raw;
    let description = colonIdx > 0 ? raw.slice(colonIdx + 1).trim() : '';
    if (!description && cls) {
      const found = cls.features.find((f) => raw.toLowerCase().startsWith(f.name.toLowerCase()));
      if (found) description = found.description;
    }
    return {
      name,
      description: description || 'Class specialty active automatically or via the Skill action.',
    };
  });
  if (pc.classId === 'occult_herbmaster' && list.length === 0) {
    list.push({
      name: 'Portable Laboratory',
      description: 'Each dawn at sunrise, brews d4 random occult decoctions (spoil at next dawn).',
    });
  }
  return list;
}

function buildButtons(state: GameState, activePc: WebCharacterView | undefined): WebButton[] {
  if (state.mode === 'game_over') {
    return [];
  }

  if (state.mode === 'combat' && state.activeCombat) {
    const c = state.activeCombat;
    const activeEnemies = c.enemies
      .map((e, idx) => ({ e, idx }))
      .filter((x) => x.e.status === 'active');
    const btns: WebButton[] = [];

    if (activeEnemies.length <= 1) {
      const target = activeEnemies[0]?.e;
      btns.push({
        id: 'combat_attack',
        label: 'Attack',
        tooltip: target
          ? `Strike ${target.name} with ${activePc?.weapon.name ?? 'weapon'} (${activePc?.weapon.damageDie ?? 'd4'}${target.observed ? `, DR${target.attackDr}` : ''}).`
          : 'Attack active enemy.',
        tone: 'danger',
        action: { type: 'command', command: '1' },
      });
    } else {
      btns.push({
        id: 'combat_attack_menu',
        label: 'Attack',
        tooltip: `Choose which of the ${activeEnemies.length} active enemies to strike.`,
        tone: 'danger',
        submenu: 'targets',
      });
    }

    if (activeEnemies.length <= 1) {
      const target = activeEnemies[0]?.e;
      btns.push({
        id: 'combat_observe',
        label: 'Observe',
        tooltip: target
          ? `Study ${target.name} (Presence DR10) to reveal exact vitals, armor & specials, and gain -2 DR on the next attack against it.`
          : 'Observe an enemy.',
        tone: 'accent',
        action: { type: 'command', command: 'observe 1' },
      });
    } else {
      btns.push({
        id: 'combat_observe_menu',
        label: 'Observe',
        tooltip: 'Study an enemy (Presence DR10) to reveal its exact stats & gain -2 DR on the next attack.',
        tone: 'accent',
        submenu: 'observe_targets',
      });
    }

    const omenMaxCmd = activeEnemies.length <= 1 ? '2' : String(activeEnemies.length + 1);
    const omenDrCmd = activeEnemies.length <= 1 ? '3' : String(activeEnemies.length + 2);
    const fleeCmd = activeEnemies.length <= 1 ? '5' : String(activeEnemies.length + 4);

    if ((activePc?.omens ?? 0) > 0) {
      btns.push({
        id: 'combat_omen_max',
        label: 'Omen: Max',
        tooltip: `Spend 1 Omen (${activePc?.omens} left) to deal maximum weapon damage on a hit.`,
        tone: 'accent',
        action: { type: 'command', command: omenMaxCmd },
      });
      btns.push({
        id: 'combat_omen_dr',
        label: 'Omen: -4DR',
        tooltip: `Spend 1 Omen (${activePc?.omens} left) to lower the attack DR by 4.`,
        tone: 'accent',
        action: { type: 'command', command: omenDrCmd },
      });
    }

    if ((activePc?.scrolls.length ?? 0) > 0) {
      btns.push({
        id: 'combat_cast',
        label: 'Cast',
        tooltip: `Cast a carried scroll (${activePc?.powersRemaining ?? 0}/${activePc?.powersMaxToday ?? 0} daily Powers left).`,
        submenu: 'cast',
      });
    }

    if (activePc && activePc.inventory.some((i) => i.canUse)) {
      btns.push({
        id: 'combat_items',
        label: 'Use Item',
        tooltip: 'Use medicine, decoction, poison, food, or an occult relic.',
        submenu: 'items',
      });
    }

    if (activePc && activePc.features.length > 0) {
      btns.push({
        id: 'combat_skill',
        label: 'Skills',
        tooltip: `Inspect and choose from ${activePc.name}'s class specialties before activating.`,
        submenu: 'skills',
      });
    }

    if (activePc?.classId === 'fanged_deserter') {
      btns.push({
        id: 'combat_bite',
        label: 'Bite',
        tooltip: 'Fanged Deserter Bite (DR10, d6 dmg; 1-2 on d6 grants enemy a free counterattack).',
        tone: 'danger',
        action: { type: 'command', command: 'bite' },
      });
    }

    if (activePc && activePc.inventory.some((i) => i.canEquip)) {
      btns.push({
        id: 'combat_equip',
        label: 'Equip',
        tooltip: 'Swap to a weapon or shield carried in inventory.',
        submenu: 'equip',
      });
    }

    if (canParleyInCombat(state)) {
      btns.push({
        id: 'combat_parley',
        label: 'Parley',
        tooltip: 'Round-1 Reaction check (2d6) before blood is drawn to talk foes down or withdraw.',
        tone: 'accent',
        action: { type: 'command', command: 'parley' },
      });
    }

    if ((activePc?.omens ?? 0) > 0) {
      btns.push({
        id: 'combat_omen_arm',
        label: 'Arm Omen',
        tooltip: `Pre-arm an Omen (${activePc?.omenArmed ? `currently: ${activePc.omenArmed}` : 'none armed'}) for defense, reroll, or neutralizing crits/fumbles.`,
        submenu: 'omen_arm',
      });
    }

    if (activePc?.armor.hasShield) {
      btns.push({
        id: 'combat_shield',
        label: activePc.armor.shieldArmed ? 'Shield Ready' : 'Brace Shield',
        tooltip: 'Brace shield to shatter and absorb all damage from the next incoming blow.',
        disabled: activePc.armor.shieldArmed,
        action: { type: 'command', command: 'shield' },
      });
    }

    btns.push({
      id: 'combat_flee',
      label: 'Flee',
      tooltip: 'Attempt to break away from violence (Agility DR12).',
      tone: 'muted',
      action: { type: 'command', command: fleeCmd },
    });

    return btns.slice(0, 15);
  }

  // Non-combat (Briefing, Travel, Dungeon)
  const opts = state.pendingChoiceOptions;
  const moveOpts = opts
    .map((o, idx) => ({ o, idx }))
    .filter((x) => x.o.actionId === 'dungeon_move');
  const otherOpts = opts
    .map((o, idx) => ({ o, idx }))
    .filter((x) => x.o.actionId !== 'dungeon_move');

  const btns: WebButton[] = [];

  for (const { o, idx } of otherOpts) {
    const tone: WebButton['tone'] =
      o.actionId === 'briefing_depart' ||
      o.actionId === 'travel_advance' ||
      (o.actionId === 'dungeon_leave' && o.label.includes('COMPLETE'))
        ? 'accent'
        : o.actionId === 'riddle_force' || o.targetId === 'hazard_cross' || o.targetId === 'blood_altar'
          ? 'danger'
          : 'default';
    btns.push({
      id: `opt_${idx}`,
      label: deriveShortLabel(o),
      tooltip: o.tooltip ?? o.label,
      tone,
      action: { type: 'choice', index: idx + 1 },
    });
  }

  // If in dungeon with exits: inline up to 3 exits, or fold into a clean "Move" submenu when > 3
  if (moveOpts.length > 0) {
    if (moveOpts.length <= 3 && btns.length + moveOpts.length <= 12) {
      for (const { o, idx } of moveOpts) {
        btns.push({
          id: `move_${idx}`,
          label: deriveShortLabel(o),
          tooltip: o.tooltip ?? o.label,
          tone: o.label.includes('[LOCKED]') ? 'muted' : 'default',
          action: { type: 'choice', index: idx + 1 },
        });
      }
    } else {
      btns.push({
        id: 'dungeon_move_menu',
        label: 'Move',
        tooltip: `Choose an exit (${moveOpts.length} passages connected to this chamber).`,
        tone: 'accent',
        submenu: 'move',
      });
    }
  }

  // Utility verb buttons always handy in exploration/dungeon
  if (state.mode === 'dungeon') {
    btns.push({
      id: 'util_look',
      label: 'Look',
      tooltip: 'Examine every detail, light, scent, sound, and scrawl in this chamber.',
      tone: 'muted',
      action: { type: 'command', command: 'look' },
    });
  }
  if (activePc && activePc.features.length > 0) {
    btns.push({
      id: 'util_skills',
      label: 'Skills',
      tooltip: `Inspect or trigger ${activePc.name}'s class specialties.`,
      submenu: 'skills',
    });
  }
  if (activePc && activePc.inventory.some((i) => i.canUse)) {
    btns.push({
      id: 'util_items',
      label: 'Use Item',
      tooltip: 'Use medicine, decoctions, food, or relics from inventory.',
      submenu: 'items',
    });
  }
  if (activePc && activePc.scrolls.length > 0) {
    btns.push({
      id: 'util_cast',
      label: 'Cast',
      tooltip: `Cast a scroll (${activePc.powersRemaining}/${activePc.powersMaxToday} daily Powers left).`,
      submenu: 'cast',
    });
  }
  if (state.mode === 'exploration' || state.mode === 'dungeon') {
    btns.push({
      id: 'util_breathe',
      label: 'Breathe',
      tooltip: 'Catch breath briefly to recover d4 HP.',
      tone: 'muted',
      action: { type: 'command', command: 'breathe' },
    });
    btns.push({
      id: 'util_rest',
      label: 'Rest',
      tooltip: 'Make camp for a full night (consumes food/water, heals d6 HP, rolls Dawn Misery).',
      tone: 'muted',
      action: { type: 'command', command: 'rest' },
    });
  }

  return btns.slice(0, 15);
}

export function buildEmptyWebViewState(world: WorldDatabase, hasSavedRun: boolean): WebViewState {
  return {
    hasRun: false,
    hasSavedRun,
    mode: 'title',
    phase: null,
    gameOverReason: null,
    activePcIndex: 0,
    regionName: 'The Dying World',
    regionSummary: '',
    weather: '',
    calendar: null,
    contract: null,
    party: [],
    followers: [],
    combat: null,
    dungeon: null,
    shop: { available: false, inflationStacks: 0, entries: [] },
    chronicle: [],
    graveyard: loadMetaProfile(),
    narrationParagraphs: [
      'Ash drifts across sunken cobblestones while the Two-Headed Basilisk counts down the final seven miseries.',
      'Start a new delve or resume your last surviving company.',
    ],
    situation: null,
    events: [],
    buttons: [],
    classes: [
      { id: 'classless', name: 'Classless Scvm', description: 'Unbound wretch: 4d6-drop-lowest on 2 random abilities, d8 HP, d2 Omens.' },
      ...world.classes.map((c) => ({ id: c.id, name: c.name, description: c.description })),
    ],
  };
}

export function toWebCharacterView(
  pc: Character,
  index: number,
  world: WorldDatabase,
  activeDungeon: DungeonState | null,
): WebCharacterView {
  const statusTags: string[] = [];
  if (pc.status !== 'alive') statusTags.push(pc.status.toUpperCase());
  if (pc.infected) statusTags.push('INFECTED');
  if ((pc.featureState?.paralyzedRounds ?? 0) > 0) statusTags.push('PARALYZED');
  if (pc.dizzyHours > 0) statusTags.push('DIZZY');
  if (pc.weaponBroken) statusTags.push('WPN BROKEN');
  if (pc.daysWithoutFood > 0) statusTags.push(`STARVING ${pc.daysWithoutFood}d`);

  let scrollCounter = 0;
  const scrolls: WebCharacterView['scrolls'] = [];
  const inventory: WebItemView[] = pc.inventory.map((item, iIdx) => {
    const isScroll = item.kind === 'unclean_scroll' || item.kind === 'sacred_scroll';
    let scrollIndex: number | undefined;
    const description = describeInventoryItem(item, world);
    if (isScroll) {
      scrollCounter += 1;
      scrollIndex = scrollCounter;
      scrolls.push({
        scrollIndex,
        name: item.name,
        kind: item.kind === 'unclean_scroll' ? 'Unclean Scroll' : 'Sacred Scroll',
        description,
      });
    }
    return {
      index: iIdx + 1,
      id: item.id,
      name: item.name,
      kind: item.kind,
      uses: item.uses,
      description,
      sellValue: getItemSellValue(item, world, activeDungeon),
      canUse: isUsableItem(item),
      canEquip: isEquippableItem(item, world),
      isScroll,
      scrollIndex,
    };
  });

  return {
    index,
    id: pc.id,
    name: pc.name,
    classId: pc.classId,
    className: pc.className,
    status: pc.status,
    brokenNote: pc.brokenNote,
    hp: pc.hp,
    maxHp: pc.maxHp,
    abilities: { ...pc.abilities },
    omens: pc.omens,
    omenDie: pc.omenDie,
    omenArmed: pc.featureState?.omenArmed ?? null,
    powersRemaining: pc.powersRemaining,
    powersMaxToday: pc.powersMaxToday,
    silver: pc.silver,
    foodDays: pc.foodDays,
    waterDays: pc.waterDays,
    infected: pc.infected,
    weapon: {
      name: pc.weaponBroken ? 'Unarmed (weapon broken)' : pc.weapon.name,
      damageDie: pc.weaponBroken ? 'd2' : pc.weapon.damageDie,
      ranged: pc.weapon.ranged,
      twoHanded: pc.weapon.twoHanded,
      broken: pc.weaponBroken,
      ammo: pc.ammo,
    },
    armor: {
      name: pc.armorName,
      tier: pc.armorTier,
      maxTier: pc.armorMaxTier,
      soakDie: armorSoakDie(pc.armorTier),
      drPenalty: armorPenaltyText(pc.armorMaxTier),
      hasShield: pc.hasShield,
      shieldArmed: Boolean(pc.featureState?.shieldBreakArmed),
    },
    carryingCount: pc.inventory.length,
    carryingCapacity: pc.carryingCapacity,
    containerName: pc.containerName,
    traits: { ...pc.traits },
    statusTags,
    notes: [...pc.notes],
    bioSummary: pc.bioSummary ?? '',
    bioBeats: pc.bioBeats ? pc.bioBeats.map((b) => ({ title: b.title, paragraphs: [...b.paragraphs] as [string, string, string] })) : [],
    creationRolls: pc.creationRolls,
    features: buildFeatureViews(pc, world),
    inventory,
    scrolls,
  };
}

export function buildWebViewState(
  state: GameState,
  world: WorldDatabase,
  hasSavedRun: boolean,
): WebViewState {
  const activePcIdx =
    state.mode === 'combat' && state.activeCombat
      ? Math.max(0, syncActiveCombatTurnPc(state))
      : state.party.activePcIndex;

  const party: WebCharacterView[] = state.party.members.map((pc, index) =>
    toWebCharacterView(pc, index, world, state.activeDungeon),
  );

  const activePc = party[activePcIdx] ?? party[0];
  const miseriesEff = getActiveMiseryEffects(state);
  const inflationStacks = miseriesEff.counts.price_inflation;

  const shopEntries = SHOP_CATALOG.map((item) => {
    const base =
      item.id === 'repair' && activePc
        ? activePc.armor.tier === 1
          ? 25
          : activePc.armor.tier === 2
            ? 40
            : 25
        : item.cost;
    const cost = inflationStacks > 0 ? Math.ceil(base * (1 + 0.5 * inflationStacks)) : base;
    return {
      num: item.num,
      id: item.id,
      label: item.label,
      cost,
      canAfford: (activePc?.silver ?? 0) >= cost,
    };
  });

  let combatView: WebViewState['combat'] = null;
  if (state.mode === 'combat' && state.activeCombat) {
    const c = state.activeCombat;
    combatView = {
      round: c.round,
      canParley: canParleyInCombat(state),
      initiativeOrder: c.turnOrderPcIds
        .map((id, idx) => {
          const m = state.party.members.find((x) => x.id === id);
          if (!m || m.status !== 'alive') return null;
          return { id: m.id, name: m.name, isActive: idx === c.activeTurnIdx };
        })
        .filter((x): x is { id: string; name: string; isActive: boolean } => Boolean(x)),
      enemies: c.enemies.map((e, idx) => {
        const revealed = Boolean(e.observed || e.status !== 'active');
        const ratio = e.maxHp > 0 ? e.hp / e.maxHp : 0;
        const woundTier: 'Unscathed' | 'Wounded' | 'Bloodied' | 'Near Death' =
          e.hp >= e.maxHp ? 'Unscathed' : ratio > 0.5 ? 'Wounded' : ratio > 0.25 ? 'Bloodied' : 'Near Death';
        return {
          index: idx + 1,
          name: e.name,
          creatureId: e.creatureId,
          observed: revealed,
          observedBonus: Boolean(e.observedBonus),
          woundTier,
          hp: revealed ? e.hp : null,
          maxHp: revealed ? e.maxHp : null,
          armorName: revealed ? e.armorName : 'Unknown armor',
          armorDie: revealed ? e.armorDie : null,
          attackName: revealed ? e.attackName : 'Armed',
          damageDie: revealed ? e.damageDie : '???',
          attackDr: revealed ? e.attackDr : null,
          defenceDr: revealed ? e.defenceDr : null,
          special: revealed
            ? e.special
            : 'Unobserved foe. Use Observe in combat to read exact vitals, armor, specials, and gain -2 DR on the next attack against it.',
          bounty: revealed ? e.bounty : '???',
          status: e.status,
        };
      }),
    };
  }

  let dungeonView: WebViewState['dungeon'] = null;
  if (state.activeDungeon) {
    const d = state.activeDungeon;
    const cur = d.rooms[d.currentRoomId];
    const exits = cur.exits
      .filter((eid) => {
        const dest = d.rooms[eid];
        return dest && (!dest.secretHidden || d.puzzleSolved);
      })
      .map((eid) => {
        const dest = d.rooms[eid];
        return {
          roomId: eid,
          label: dest.visited ? dest.label : 'Unexplored passage',
          visited: dest.visited,
          locked: Boolean(dest.lockedByKey && !d.hasBossKey && cur.role !== 'boss_lair'),
          floorDiff: (dest.floor ?? 1) !== (cur.floor ?? 1),
          floor: dest.floor ?? 1,
        };
      });
    dungeonView = {
      name: d.name,
      floor: cur.floor ?? 1,
      floors: d.floors ?? 1,
      currentRoomId: d.currentRoomId,
      currentRoomLabel: cur.label,
      centralHazardName: d.centralHazardName,
      bossName: d.bossName,
      hasBossKey: d.hasBossKey,
      puzzleSolved: d.puzzleSolved,
      visitedCount: d.rooms.filter((r) => r.visited).length,
      totalRooms: d.rooms.length,
      mapText: renderDungeonMap(d),
      exits,
    };
  }

  const c = state.activeContract;
  const sizeLabel =
    c.contractSize === 'small'
      ? 'Quick Hunt'
      : c.contractSize === 'large'
        ? 'Deep Descent (2 Floors)'
        : 'Standard Delve';

  return {
    hasRun: true,
    hasSavedRun,
    mode: state.mode,
    phase: c.phase,
    gameOverReason: state.gameOverReason,
    activePcIndex: activePcIdx,
    regionName: state.currentRegionName,
    regionSummary: world.regionsById[state.currentRegionId]?.summary ?? '',
    weather: state.currentWeather,
    calendar: {
      day: state.calendar.day,
      hour: state.calendar.hour,
      die: state.calendar.die,
      triggeredCount: state.calendar.triggeredMiseries.length,
      miseries: state.calendar.triggeredMiseries.map((code) => ({
        code,
        text: world.calendarPsalms.find((p) => p.code === code)?.text ?? '',
      })),
      activeRuleSummaries: miseriesEff.summaries,
      worldEnded: state.calendar.worldEnded,
    },
    contract: {
      number: c.contractNumber,
      size: sizeLabel,
      patronName: c.patronName,
      objectiveTitle: c.objectiveTitle,
      targetName: c.targetName,
      dungeonName: c.dungeonName,
      rewardSilver: c.rewardSilver,
      travelLegsRemaining: c.travelLegsRemaining,
      objectiveSecured: c.objectiveSecured || (c.objectiveKind === 'slay_boss' && c.bossSlain),
      bossSlain: c.bossSlain,
      prophecies: c.prophecies,
      prophecyRevealed: Boolean(c.prophecyRevealed),
      prophecyTruthIndex: c.prophecyTruthIndex,
    },
    party,
    followers: state.party.followers,
    combat: combatView,
    dungeon: dungeonView,
    shop: {
      available: state.mode === 'exploration',
      inflationStacks,
      entries: shopEntries,
    },
    chronicle: state.chronicle.slice(-20),
    graveyard: loadMetaProfile(),
    narrationParagraphs: state.pendingNarration
      .split(/\n+/)
      .map((s) => s.trim())
      .filter(Boolean),
    situation: (() => {
      const secured = c.objectiveSecured || (c.objectiveKind === 'slay_boss' && c.bossSlain);
      const where =
        state.mode === 'combat' && dungeonView
          ? `${dungeonView.name} (Floor ${dungeonView.floor}/${dungeonView.floors}) — ${dungeonView.currentRoomLabel}`
          : state.mode === 'combat'
            ? `Road in ${state.currentRegionName}`
            : dungeonView
              ? `${dungeonView.name} (Floor ${dungeonView.floor}/${dungeonView.floors}) — ${dungeonView.currentRoomLabel} (${dungeonView.visitedCount}/${dungeonView.totalRooms} rooms)`
              : c.phase === 'travel'
                ? `${state.currentRegionName} — Road to ${c.dungeonName} (${c.travelLegsRemaining} leg${c.travelLegsRemaining === 1 ? '' : 's'} left)`
                : `${state.currentRegionName} — Contract Briefing`;
      const goal = `${c.objectiveTitle} (${c.rewardSilver}s)`;
      const status =
        state.mode === 'combat' && combatView
          ? `Violence Round ${combatView.round} — ${combatView.enemies.filter((e) => e.status === 'active').length} hostile(s)`
          : secured
            ? 'Objective Secured — Return to Entrance'
            : dungeonView
              ? `${dungeonView.hasBossKey ? 'Boss Key Held' : 'Key Missing'} | ${dungeonView.puzzleSolved ? 'Vault Open' : 'Vault Sealed'}`
              : c.phase === 'travel'
                ? `Patron: ${c.patronName}`
                : 'Awaiting Departure';
      const lead = activePc ? `${activePc.name} (${activePc.className})` : 'Company';
      return { where, goal, status, lead };
    })(),
    events: state.lastEvents.map((text) => ({ kind: classifyEvent(text), text })),
    buttons: buildButtons(state, activePc),
    classes: [
      { id: 'classless', name: 'Classless Scvm', description: 'Unbound wretch: 4d6-drop-lowest on 2 random abilities, d8 HP, d2 Omens.' },
      ...world.classes.map((cl) => ({ id: cl.id, name: cl.name, description: cl.description })),
    ],
  };
}
