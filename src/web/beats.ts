import type { WorldDatabase } from '../db/loader.ts';
import type { GameState } from '../types.ts';

export type WebEventKind = 'roll' | 'damage' | 'heal' | 'danger' | 'info';

export interface WebBeatEvent {
  kind: WebEventKind;
  text: string;
}

export interface WebActionBeat {
  kind:
    | 'transition'
    | 'trap'
    | 'arrival'
    | 'encounter'
    | 'player_action'
    | 'companion'
    | 'enemy_turn'
    | 'aftermath'
    | 'outcome';
  title: string;
  paragraphs: string[];
  events: WebBeatEvent[];
  revealVitals: boolean;
  showEnemies: boolean;
}

export interface PreActionSnapshot {
  mode: GameState['mode'];
  phase: GameState['activeContract']['phase'];
  roomId: number | null;
  roomLabel: string | null;
  floor: number | null;
  activePcName: string;
  combatRound: number | null;
}

export function capturePreActionSnapshot(state: GameState): PreActionSnapshot {
  const room = state.activeDungeon ? state.activeDungeon.rooms[state.activeDungeon.currentRoomId] : null;
  const activePc = state.party.members[state.party.activePcIndex] ?? state.party.members[0];
  return {
    mode: state.mode,
    phase: state.activeContract.phase,
    roomId: room ? room.id : null,
    roomLabel: room ? room.label : null,
    floor: room ? (room.floor ?? 1) : null,
    activePcName: activePc?.name ?? 'Your company',
    combatRound: state.activeCombat?.round ?? null,
  };
}

function classifyBeatEvent(line: string): WebEventKind {
  if (line.startsWith('[Roll]')) return 'roll';
  if (/\b(DEAD|DIED|COLLAPSES|FALLEN|TPK|MISERY|APOCALYPSE|BROKEN|HEMORRHAGE|FUMBLE|TRAP TRIGGERED)\b/i.test(line)) {
    return 'danger';
  }
  if (/\b(dmg|damage|hits|strikes|slashes|bites|drains|takes \d+)\b/i.test(line)) return 'damage';
  if (/\b(heals|recovers|restores|\+\d+ HP)\b/i.test(line)) return 'heal';
  return 'info';
}

function toBeatEvents(lines: string[]): WebBeatEvent[] {
  return lines.map((text) => ({ kind: classifyBeatEvent(text), text }));
}

function partyLeadNames(state: GameState): { lead: string; companions: string } {
  const living = state.party.members.filter((m) => m.status !== 'dead');
  const active = state.party.members[state.party.activePcIndex];
  const lead = (active && active.status !== 'dead' ? active : living[0] ?? state.party.members[0])?.name ?? 'You';
  const others = living.filter((m) => m.name !== lead).map((m) => m.name);
  if (others.length === 0) return { lead, companions: '' };
  if (others.length === 1) return { lead, companions: `with ${others[0]} close behind` };
  return {
    lead,
    companions: `with ${others.slice(0, -1).join(', ')} and ${others[others.length - 1]} pressing close behind`,
  };
}

function buildObjectiveReminder(state: GameState): string {
  const c = state.activeContract;
  const d = state.activeDungeon;
  if (c.objectiveSecured || (c.objectiveKind === 'slay_boss' && c.bossSlain)) {
    return `With ${c.objectiveTitle.toLowerCase()} settled, every step back toward the entrance brings ${c.rewardSilver} silver and daylight closer.`;
  }
  if (d && !d.hasBossKey && d.bossName) {
    return `Somewhere deeper inside ${c.dungeonName}, ${c.targetName} and ${d.bossName}'s iron key still wait in the dark for the ${c.rewardSilver} silver you were promised.`;
  }
  return `You are still deep inside ${c.dungeonName}, pushing onward to ${c.objectiveTitle.toLowerCase()} before your torches and luck run dry.`;
}

function buildRoomTransitionBeat(
  pre: PreActionSnapshot,
  state: GameState,
): WebActionBeat | null {
  const d = state.activeDungeon;
  if (!d) return null;
  const dest = d.rooms[d.currentRoomId];
  if (!dest) return null;
  const { lead, companions } = partyLeadNames(state);
  const companyPhrase = companions ? `${lead} takes point ${companions}` : `${lead} moves forward alone`;
  const fromLabel = pre.roomLabel ?? 'the previous chamber';
  const floorChanged = pre.floor !== null && (dest.floor ?? 1) !== pre.floor;

  let para1 = '';
  if (floorChanged) {
    const dir = (dest.floor ?? 1) > (pre.floor ?? 1) ? 'downward' : 'upward';
    para1 = `Leaving ${fromLabel} behind, ${companyPhrase}, boots scraping along slick basalt steps winding ${dir} toward Floor ${dest.floor ?? 1}. Lanternlight trembles against weeping masonry as the air shifts colder and heavier with subterranean damp.`;
  } else if (dest.requiresNoHeavyArmor) {
    para1 = `Leaving ${fromLabel}, ${companyPhrase}, dropping low to squeeze through a tight, clay-choked crawlway. Wet roots drag across shoulders and straps while your light barely reaches two arm-lengths ahead.`;
  } else if (dest.revisitCount && dest.revisitCount > 0) {
    para1 = `${companyPhrase} back out of ${fromLabel}, retracing wet boot-prints along the stone passage toward ${dest.label}. Even familiar corridors feel narrower on the return march, every corner checked twice for anything that crept in behind you.`;
  } else {
    para1 = `Leaving ${fromLabel} behind, ${companyPhrase}, edging down a low, draft-swept stone passage toward ${dest.label}. Shadows stretch long behind your boots while damp mortar sweats cold grease and distant drips echo ahead.`;
  }

  const para2 = `${buildObjectiveReminder(state)} Weapons stay loose in cold hands as the archway of ${dest.label} opens before you.`;

  return {
    kind: 'transition',
    title: `PASSAGE — ${fromLabel.toUpperCase()} -> ${dest.label.toUpperCase()}`,
    paragraphs: [para1, para2],
    events: [],
    revealVitals: false,
    showEnemies: false,
  };
}

function buildDungeonDescentBeat(state: GameState): WebActionBeat | null {
  const d = state.activeDungeon;
  if (!d) return null;
  const { lead, companions } = partyLeadNames(state);
  const companyPhrase = companions ? `${lead} leads the way ${companions}` : `${lead} steps forward alone`;
  const c = state.activeContract;

  const para1 = `The bleak road across ${state.currentRegionName} finally ends at the sunken mouth of ${d.name}. ${companyPhrase}, pausing at the weathered lintel to check straps, draw iron, and raise a guttering lantern against the damp draft breathing up from below.`;
  const para2 = `You have come here on ${c.patronName}'s contract to ${c.objectiveTitle.toLowerCase()} for ${c.rewardSilver} silver. Behind you lies the grey sky; ahead, slick stone steps drop straight into the dark.`;

  return {
    kind: 'transition',
    title: `DESCENT — ENTERING ${d.name.toUpperCase()}`,
    paragraphs: [para1, para2],
    events: [],
    revealVitals: true,
    showEnemies: false,
  };
}

function buildEncounterIntroBeat(
  state: GameState,
  world: WorldDatabase,
  introLines: string[],
  isRoadside: boolean,
): WebActionBeat {
  const c = state.activeCombat!;
  const room = state.activeDungeon ? state.activeDungeon.rooms[state.activeDungeon.currentRoomId] : null;
  const placeName = isRoadside
    ? `the road through ${state.currentRegionName}`
    : room
      ? `${room.label} inside ${state.activeDungeon!.name}`
      : 'the dark';
  const enemyNames = c.enemies.map((e) => e.name);
  const foeList =
    enemyNames.length === 1
      ? enemyNames[0]
      : `${enemyNames.slice(0, -1).join(', ')} and ${enemyNames[enemyNames.length - 1]}`;
  const firstDef = world.creaturesById[c.enemies[0]?.creatureId ?? ''];
  const weaponNote = c.enemies[0]?.attackName ? `brandishing ${c.enemies[0].attackName.toLowerCase()}` : 'closing in with murder in their eyes';
  const { lead, companions } = partyLeadNames(state);
  const partyLine = companions ? `${lead} snaps steel clear ${companions}` : `${lead} snaps steel clear`;

  const para1 = isRoadside
    ? `Movement breaks from the ditches along ${placeName} before you can clear the bend. Out of the mist lunges ${foeList}, ${weaponNote} and blocking the muddy track.`
    : `Your lantern beam catches sudden motion inside ${placeName}. Emerging from the shadows comes ${foeList}, ${weaponNote} as the chamber erupts into violence.`;

  const para2 = c.initiativeSide === 'enemies'
    ? `${partyLine}, but the hostiles move faster — surging forward before your line can even brace.${firstDef?.special ? ` Something dangerous hangs about them.` : ''}`
    : `${partyLine}, seizing the heartbeat of surprise before the hostiles can close the distance.`;

  return {
    kind: 'encounter',
    title: isRoadside
      ? `ROADSIDE AMBUSH — ${state.currentRegionName.toUpperCase()}`
      : `VIOLENCE — HOSTILES EMERGE IN ${(room?.label ?? 'THE DARK').toUpperCase()}`,
    paragraphs: [para1, para2],
    events: toBeatEvents(introLines),
    revealVitals: false,
    showEnemies: true,
  };
}

function isCompanionEvent(line: string): boolean {
  return /\b(monkeys|Gore-Hound|loyal hawk|Outcast|follower)\b/i.test(line);
}

function isEnemyTurnStart(line: string): string | null {
  // Matches "[Roll] Vrakh Defend vs Thinx, Grotesque #2..." or "Boss casts..." or "Thinx, Grotesque #2 ..."
  const defendMatch = line.match(/^\[Roll\]\s+(.+?)\s+Defend vs\s+([^:]+):/i);
  if (defendMatch) return defendMatch[2].trim();
  const bossMatch = line.match(/^(?:BOSS POWER|APEX HORROR|.+?)\s+(?:casts|unleashes|lunges|swallows)/i);
  if (bossMatch) return 'Hostile Special';
  return null;
}

function splitCombatEventBeats(
  lines: string[],
  state: GameState,
  world: WorldDatabase,
  pre: PreActionSnapshot,
  isCombatStart: boolean,
  isRoadside: boolean,
): WebActionBeat[] {
  const beats: WebActionBeat[] = [];
  const introLines: string[] = [];
  const playerLines: string[] = [];
  const companionLines: string[] = [];
  const enemyGroups: Array<{ enemyName: string; lines: string[] }> = [];
  const aftermathLines: string[] = [];

  let section: 'intro' | 'player' | 'companion' | 'enemy' | 'aftermath' = isCombatStart ? 'intro' : 'player';

  for (const line of lines) {
    if (
      /^Combat ended/i.test(line) ||
      /^Victory!/i.test(line) ||
      /^All enemies/i.test(line) ||
      /^You escape/i.test(line) ||
      /^You broke free/i.test(line) ||
      /^Parley/i.test(line) && state.mode !== 'combat'
    ) {
      section = 'aftermath';
      aftermathLines.push(line);
      continue;
    }

    if (section === 'aftermath') {
      aftermathLines.push(line);
      continue;
    }

    const enemyName = isEnemyTurnStart(line);
    if (enemyName) {
      section = 'enemy';
      const last = enemyGroups[enemyGroups.length - 1];
      if (last && last.enemyName === enemyName && last.lines.length < 4) {
        last.lines.push(line);
      } else {
        enemyGroups.push({ enemyName, lines: [line] });
      }
      continue;
    }

    if (section === 'enemy') {
      // Keep damage, broken/dead, morale, or enemy follow-up lines attached to the active enemy beat
      if (isCompanionEvent(line)) {
        section = 'companion';
        companionLines.push(line);
      } else if (enemyGroups.length > 0) {
        enemyGroups[enemyGroups.length - 1].lines.push(line);
      } else {
        enemyGroups.push({ enemyName: 'Hostiles', lines: [line] });
      }
      continue;
    }

    if (isCombatStart && section === 'intro') {
      if (
        /^VIOLENCE!/i.test(line) ||
        /^Initiative/i.test(line) ||
        /^Ambush!/i.test(line) ||
        /^A Wraith/i.test(line) ||
        /^PC Turn Order/i.test(line) ||
        /^Wizard Teeth/i.test(line) ||
        /^Poltroon/i.test(line) ||
        /^Crumpled Monster Mask/i.test(line)
      ) {
        introLines.push(line);
        continue;
      }
      if (isCompanionEvent(line)) {
        section = 'companion';
        companionLines.push(line);
        continue;
      }
      introLines.push(line);
      continue;
    }

    if (isCompanionEvent(line)) {
      section = 'companion';
      companionLines.push(line);
      continue;
    }

    if (section === 'companion') {
      if (/collapses under|slain by|bites|claws|slashes/i.test(line)) {
        companionLines.push(line);
      } else {
        // Might be morale or round transition
        companionLines.push(line);
      }
      continue;
    }

    playerLines.push(line);
  }

  if (isCombatStart && state.activeCombat) {
    beats.push(buildEncounterIntroBeat(state, world, introLines, isRoadside));
  }

  if (playerLines.length > 0) {
    const hasFollowingBeats = companionLines.length > 0 || enemyGroups.length > 0 || aftermathLines.length > 0;
    beats.push({
      kind: 'player_action',
      title: `${pre.activePcName.toUpperCase()} — ACTION`,
      paragraphs: [`${pre.activePcName} commits to the exchange amid flashing iron and shouting in the dark.`],
      events: toBeatEvents(playerLines),
      revealVitals: !hasFollowingBeats,
      showEnemies: true,
    });
  }

  if (companionLines.length > 0) {
    const hasEnemyAfter = enemyGroups.length > 0;
    beats.push({
      kind: 'companion',
      title: 'COMPANIONS & FOLLOWERS',
      paragraphs: ['Your beasts and hired blades surge into the fray right behind your move.'],
      events: toBeatEvents(companionLines),
      revealVitals: !hasEnemyAfter,
      showEnemies: true,
    });
  }

  enemyGroups.forEach((grp, idx) => {
    const isLastEnemy = idx === enemyGroups.length - 1;
    beats.push({
      kind: 'enemy_turn',
      title: `ENEMY TURN — ${grp.enemyName.toUpperCase()}`,
      paragraphs: [`${grp.enemyName} lunges through the gloom, driving steel and fury straight at your line.`],
      events: toBeatEvents(grp.lines),
      revealVitals: isLastEnemy || enemyGroups.length === 1,
      showEnemies: true,
    });
  });

  if (aftermathLines.length > 0) {
    beats.push({
      kind: 'aftermath',
      title: 'AFTERMATH — THE CLASH ENDS',
      paragraphs: ['The ringing of steel fades into ragged breathing and the slow drip of blood on cold stone.'],
      events: toBeatEvents(aftermathLines),
      revealVitals: true,
      showEnemies: state.mode === 'combat',
    });
  }

  return beats;
}

export function buildActionBeats(
  pre: PreActionSnapshot,
  state: GameState,
  world: WorldDatabase,
  inputCmd: string,
  immediateNotice: string | null,
): WebActionBeat[] {
  const lowerCmd = inputCmd.trim().toLowerCase();
  if (
    lowerCmd === 'look' ||
    lowerCmd === 'map' ||
    lowerCmd === 'summary' ||
    lowerCmd.startsWith('pc ') ||
    lowerCmd.startsWith('sheet') ||
    lowerCmd.startsWith('equip ') ||
    lowerCmd.startsWith('omen ')
  ) {
    return [];
  }

  const events = [...state.lastEvents];
  const combatStarted = state.mode === 'combat' && pre.mode !== 'combat';
  const movedRoom =
    pre.mode === 'dungeon' &&
    state.activeDungeon !== null &&
    pre.roomId !== null &&
    state.activeDungeon.currentRoomId !== pre.roomId;
  const enteredDungeon = pre.mode === 'exploration' && state.mode === 'dungeon' && state.activeDungeon !== null;

  // 1. Entering dungeon from overland travel
  if (enteredDungeon) {
    const beats: WebActionBeat[] = [];
    const descent = buildDungeonDescentBeat(state);
    if (descent) beats.push(descent);
    const arrivalParas = state.pendingNarration.split(/\n+/).map((s) => s.trim()).filter(Boolean);
    if (arrivalParas.length > 0) {
      beats.push({
        kind: 'arrival',
        title: `${state.activeDungeon!.name.toUpperCase()} — ENTRANCE`,
        paragraphs: arrivalParas,
        events: toBeatEvents(events),
        revealVitals: true,
        showEnemies: false,
      });
    }
    return beats;
  }

  // 2. Moving between dungeon rooms
  if (movedRoom && state.activeDungeon) {
    const beats: WebActionBeat[] = [];
    const transition = buildRoomTransitionBeat(pre, state);
    if (transition) beats.push(transition);

    const trapLines: string[] = [];
    const combatLines: string[] = [];
    const otherLines: string[] = [];
    let seenViolence = false;
    for (const line of events) {
      if (/^VIOLENCE!/i.test(line)) seenViolence = true;
      if (seenViolence) {
        combatLines.push(line);
      } else if (/TRAP|PIT TRAP|Spot hidden pit trap|Evade trap|Hermetic Step/i.test(line)) {
        trapLines.push(line);
      } else if (!/^Entered |^Descended\/climbed /i.test(line)) {
        otherLines.push(line);
      }
    }

    const dest = state.activeDungeon.rooms[state.activeDungeon.currentRoomId];
    if (trapLines.length > 0) {
      beats.push({
        kind: 'trap',
        title: `HAZARD — ${dest.label.toUpperCase()}`,
        paragraphs: [`Something clicks beneath the flagstones as you cross into ${dest.label}.`],
        events: toBeatEvents(trapLines),
        revealVitals: !combatStarted,
        showEnemies: false,
      });
    }

    if (combatStarted && state.activeCombat) {
      // Room arrival beat BEFORE enemies emerge so the player sees where they walked!
      beats.push({
        kind: 'arrival',
        title: `${state.activeDungeon.name.toUpperCase()} — ${dest.label.toUpperCase()}`,
        paragraphs: [dest.feature, `${dest.sensory?.light ?? ''} ${dest.sensory?.smell ?? ''}`.trim()].filter(Boolean),
        events: toBeatEvents(otherLines),
        revealVitals: false,
        showEnemies: false,
      });
      beats.push(...splitCombatEventBeats(combatLines, state, world, pre, true, false));
      return beats;
    }

    // Peaceful room arrival: let live scene render directly after transition (or include hazard/danger lines)
    if (otherLines.length > 0) {
      beats.push({
        kind: 'arrival',
        title: `${state.activeDungeon.name.toUpperCase()} — ${dest.label.toUpperCase()}`,
        paragraphs: state.pendingNarration.split(/\n+/).map((s) => s.trim()).filter(Boolean),
        events: toBeatEvents(otherLines),
        revealVitals: true,
        showEnemies: false,
      });
    }
    return beats;
  }

  // 3. Combat started outside room move (e.g. roadside ambush, noisy room alert, interactable)
  if (combatStarted && state.activeCombat) {
    return splitCombatEventBeats(events, state, world, pre, true, pre.mode === 'exploration');
  }

  // 4. Ongoing combat turn (player action -> companions -> enemy turns -> aftermath)
  if (pre.mode === 'combat') {
    const beats = splitCombatEventBeats(events, state, world, pre, false, false);
    if (beats.length > 0) return beats;
  }

  // 5. General exploration / interaction outcome
  if (events.length > 0 || immediateNotice) {
    return [
      {
        kind: 'outcome',
        title: 'OUTCOME',
        paragraphs: immediateNotice ? [immediateNotice] : [],
        events: toBeatEvents(events),
        revealVitals: true,
        showEnemies: state.mode === 'combat',
      },
    ];
  }

  return [];
}
