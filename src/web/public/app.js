const HOTKEYS = ['1', '2', '3', '4', '5', 'q', 'w', 'e', 'r', 't', 'a', 's', 'd', 'f', 'g'];

const CREATION_STEPS_CLASS = [
  'class',
  'name',
  'abilities',
  'hp',
  'weapon',
  'armor',
  'gear_container',
  'gear_a',
  'gear_b',
  'terrible_1',
  'terrible_2',
  'broken_body',
  'bad_habit',
  'troubling_tale',
  'origin',
];

let viewState = null;
let chargenTables = null;
let currentSubmenu = null;
let lastNotice = null;
let pendingOutcome = null; // CoC Next-screen pause for non-combat outcomes / combat end
let rollSession = null; // Manual step-by-step roll queue when Rolls: On
let beatQueue = null; // Multi-beat narrative/combat stepper with frozen pre-damage vitals
let skipNextSceneTypewriter = false;
let creation = null; // Granular per-PC creation wizard state
let showRolls = localStorage.getItem('mb_show_rolls') !== 'false';
let animEnabled = localStorage.getItem('mb_anim_enabled') !== 'false';
let themeMode = localStorage.getItem('mb_theme') === 'light' ? 'light' : 'dark';
let busy = false;

let animToken = 0;
let activeSkipFn = null;

const els = {
  workspace: document.getElementById('workspace'),
  topLocation: document.getElementById('topLocation'),
  partyRoster: document.getElementById('partyRoster'),
  activePcHeader: document.getElementById('activePcHeader'),
  coreStats: document.getElementById('coreStats'),
  combatStats: document.getElementById('combatStats'),
  gearSummary: document.getElementById('gearSummary'),
  worldStats: document.getElementById('worldStats'),
  situationStrip: document.getElementById('situationStrip'),
  initiativeStrip: document.getElementById('initiativeStrip'),
  prosePane: document.getElementById('prosePane'),
  sceneHeader: document.getElementById('sceneHeader'),
  narrationBody: document.getElementById('narrationBody'),
  eventsBody: document.getElementById('eventsBody'),
  tooltipBar: document.getElementById('tooltipBar'),
  actionGrid: document.getElementById('actionGrid'),
  sidebarRight: document.getElementById('sidebarRight'),
  enemyHeader: document.getElementById('enemyHeader'),
  enemyList: document.getElementById('enemyList'),
  detailDialog: document.getElementById('detailDialog'),
  detailDialogTitle: document.getElementById('detailDialogTitle'),
  detailDialogBody: document.getElementById('detailDialogBody'),
  btnMap: document.getElementById('btnMap'),
  btnShop: document.getElementById('btnShop'),
  btnToggleTheme: document.getElementById('btnToggleTheme'),
  btnToggleAnim: document.getElementById('btnToggleAnim'),
  btnToggleRolls: document.getElementById('btnToggleRolls'),
  btnSave: document.getElementById('btnSave'),
  btnNewRun: document.getElementById('btnNewRun'),
};

function fmtMod(n) {
  return n >= 0 ? `+${n}` : `${n}`;
}

function statPct(val) {
  return Math.max(10, Math.min(100, Math.round(((val + 3) / 9) * 100)));
}

function hpBarClass(hp, maxHp) {
  const ratio = maxHp > 0 ? hp / maxHp : 0;
  if (ratio > 0.55) return 'hp-high';
  if (ratio > 0.25) return 'hp-mid';
  return 'hp-low';
}

function setTooltip(text) {
  if (!text) {
    els.tooltipBar.textContent =
      'Hover or focus an action button for details. Hotkeys: 1-5, Q-T, A-G. Click text or Space to skip animation.';
    els.tooltipBar.classList.remove('has-tip');
  } else {
    els.tooltipBar.textContent = text;
    els.tooltipBar.classList.add('has-tip');
  }
}

function clearEl(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function pickPrompt() {
  const list = chargenTables?.rollPrompts;
  if (Array.isArray(list) && list.length > 0) {
    return list[Math.floor(Math.random() * list.length)];
  }
  return 'The dice rattle like teeth in a skull...';
}

const TOKEN_REGEX =
  /(\[CRIT!\]|\bCRIT!|\bSLAIN\b|\bVERIFIED TRUE\b|\bOBSERVED\b|\+\d+\s*HP\b|\[FUMBLE!\]|\bFUMBLE!|\bDEAD\b|\bBROKEN\b|-\d+\s*HP\b|\b\d+\s*dmg\b|\bdamage\b|\[Roll\]|\b\d*d\d+(?:\(\d+(?:,\s*\d+)*\))?|\bDR\s*\d+\b|\b\d+\s*(?:silver|s)\b|\b(?:Strength|Agility|Presence|Toughness|STR|AGI|PRE|TOU)\b|\b(?:INFECTED|PARALYZED|DIZZY|FALSE RUMOR|MISERY\s+\d+:\d+|Misery|Curse|cursed)\b)/g;

function classifyToken(tok) {
  if (/CRIT|SLAIN|VERIFIED TRUE|OBSERVED|\+\d+\s*HP/i.test(tok)) return 'hl-heal';
  if (/FUMBLE|DEAD|BROKEN|-\d+\s*HP|\d+\s*dmg|damage/i.test(tok)) return 'hl-dmg';
  if (/\[Roll\]|d\d+|DR\s*\d+/i.test(tok)) return 'hl-roll';
  if (/\d+\s*(?:silver|s)\b/i.test(tok)) return 'hl-silver';
  if (/^(Strength|Agility|Presence|Toughness|STR|AGI|PRE|TOU)$/.test(tok)) return 'hl-stat';
  return 'hl-status';
}

function renderHighlightedInto(node, text) {
  clearEl(node);
  let last = 0;
  TOKEN_REGEX.lastIndex = 0;
  let m;
  while ((m = TOKEN_REGEX.exec(text)) !== null) {
    if (m.index > last) {
      node.append(document.createTextNode(text.slice(last, m.index)));
    }
    node.append(el('span', classifyToken(m[0]), m[0]));
    last = m.index + m[0].length;
  }
  if (last < text.length) {
    node.append(document.createTextNode(text.slice(last)));
  }
}

function sleepAbortable(ms, token) {
  return new Promise((resolve) => {
    if (token !== animToken || activeSkipFn === null) {
      resolve(true);
      return;
    }
    const t = setTimeout(() => resolve(false), ms);
    const prevSkip = activeSkipFn;
    activeSkipFn = () => {
      clearTimeout(t);
      prevSkip?.();
      resolve(true);
    };
  });
}

function extractAsciiDiceFromText(text) {
  const out = [];
  const re = /(\d*)d(\d+)(?:\((\d+(?:,\s*\d+)*)\)|=\[(\d+(?:,\s*\d+)*)\])/g;
  for (const m of text.matchAll(re)) {
    const count = Math.min(4, Number.parseInt(m[1] || '1', 10) || 1);
    const sides = Number.parseInt(m[2], 10) || 6;
    const rawVals = (m[3] || m[4] || '').split(',').map((s) => Number.parseInt(s.trim(), 10)).filter((n) => !Number.isNaN(n));
    if (count === 1 || rawVals.length === count) {
      for (let i = 0; i < count; i += 1) {
        out.push({ sides, value: rawVals[i] ?? 1 });
      }
    } else if (rawVals.length === 1) {
      out.push({ sides, value: rawVals[0], label: `${count}d${sides}` });
    }
  }
  return out.slice(0, 6);
}

function renderSingleAsciiDie(sides, val, frameIdx, settled, customLabel) {
  const vStr = String(val);
  const tag = customLabel || `d${sides}`;
  const spin = !settled && frameIdx % 2 === 1;
  if (sides === 4) {
    const pad = vStr.padStart(2, ' ');
    return [
      spin ? '  *\\   ' : '  /\\   ',
      ` /${pad}\\  `,
      '/____\\ ',
      ` ${tag.padEnd(5, ' ')} `,
    ];
  }
  if (sides === 20 || sides === 100) {
    const mid = vStr.length >= 3 ? `|${vStr}|` : `| ${vStr.padStart(2, ' ')} |`;
    return [
      spin ? ' /~~\\ ' : ' /--\\ ',
      mid.padEnd(6, ' '),
      spin ? ' \\~~/ ' : ' \\--/ ',
      ` ${tag.padEnd(4, ' ')} `,
    ];
  }
  if (sides === 8 || sides === 10 || sides === 12) {
    const mid = `| ${vStr.padStart(2, ' ')} |`;
    return [
      spin ? '  <>  ' : '  /\\  ',
      mid,
      spin ? '  <>  ' : '  \\/  ',
      ` ${tag.padEnd(4, ' ')} `,
    ];
  }
  // d6 / default box
  const mid = `| ${vStr.padStart(2, ' ')} |`;
  return [
    spin ? ' *--* ' : ' +--+ ',
    mid,
    spin ? ' *--* ' : ' +--+ ',
    ` ${tag.padEnd(4, ' ')} `,
  ];
}

function renderAsciiDiceArt(diceList, frameIdx, settled) {
  const cols = diceList.map((d) =>
    renderSingleAsciiDie(
      d.sides,
      settled ? d.value : Math.floor(Math.random() * d.sides) + 1,
      frameIdx,
      settled,
      d.label,
    ),
  );
  const rows = [0, 1, 2, 3].map((r) => cols.map((c) => c[r]).join('  '));
  return rows.join('\n');
}

// Typewriter targets MUST start hidden & empty so upcoming paragraphs NEVER pre-print then vanish
async function runSequenceAnimation(targets, onDone) {
  animToken += 1;
  const myToken = animToken;
  let skipped = false;
  activeSkipFn = () => {
    skipped = true;
  };

  if (!animEnabled || targets.length === 0) {
    activeSkipFn = null;
    for (const t of targets) {
      t.node.hidden = false;
      if (t.isRoll) {
        const diceList = extractAsciiDiceFromText(t.text);
        if (diceList.length > 0 && t.node.parentElement) {
          const stage = el('pre', `ascii-dice-stage settled${t.text.includes('[CRIT!]') ? ' crit' : t.text.includes('[FUMBLE!]') ? ' fumble' : ''}`);
          stage.textContent = renderAsciiDiceArt(diceList, 0, true);
          t.node.parentElement.insertBefore(stage, t.node);
        }
      }
      renderHighlightedInto(t.node, t.text);
    }
    onDone?.();
    return;
  }

  for (const t of targets) {
    if (myToken !== animToken) return;
    t.node.hidden = false;

    if (skipped) {
      if (t.isRoll) {
        const diceList = extractAsciiDiceFromText(t.text);
        if (diceList.length > 0 && t.node.parentElement) {
          const stage = el('pre', `ascii-dice-stage settled${t.text.includes('[CRIT!]') ? ' crit' : t.text.includes('[FUMBLE!]') ? ' fumble' : ''}`);
          stage.textContent = renderAsciiDiceArt(diceList, 0, true);
          t.node.parentElement.insertBefore(stage, t.node);
        }
      }
      renderHighlightedInto(t.node, t.text);
      continue;
    }

    if (t.isRoll) {
      const diceList = extractAsciiDiceFromText(t.text);
      const diceMatches = [...t.text.matchAll(/(\d*)d(\d+)(?:\((\d+(?:,\s*\d+)*)\)|=\[(\d+(?:,\s*\d+)*)\]|\s*\[\s*(\d+)\s*\])/g)];
      let stage = null;
      if (diceList.length > 0 && t.node.parentElement) {
        stage = el('pre', 'ascii-dice-stage');
        t.node.parentElement.insertBefore(stage, t.node);
      }
      if (diceMatches.length > 0) {
        const delays = [55, 70, 90, 115, 150, 195, 240];
        for (let fi = 0; fi < delays.length; fi += 1) {
          const d = delays[fi];
          if (skipped || myToken !== animToken) break;
          if (stage) stage.textContent = renderAsciiDiceArt(diceList, fi, false);
          clearEl(t.node);
          let pos = 0;
          for (const dm of diceMatches) {
            if (dm.index > pos) {
              t.node.append(document.createTextNode(t.text.slice(pos, dm.index)));
            }
            const count = Number.parseInt(dm[1] || '1', 10) || 1;
            const sides = Number.parseInt(dm[2], 10) || 6;
            let sum = 0;
            for (let c = 0; c < count; c += 1) sum += Math.floor(Math.random() * sides) + 1;
            t.node.append(el('span', 'dice-ticker', `${dm[1]}d${sides}(${sum})`));
            pos = dm.index + dm[0].length;
          }
          if (pos < t.text.length) t.node.append(document.createTextNode(t.text.slice(pos)));
          els.prosePane.scrollTop = els.prosePane.scrollHeight;
          await sleepAbortable(d, myToken);
        }
      }
      if (myToken !== animToken) return;
      if (stage) {
        stage.className = `ascii-dice-stage settled${t.text.includes('[CRIT!]') ? ' crit' : t.text.includes('[FUMBLE!]') ? ' fumble' : ''}`;
        stage.textContent = renderAsciiDiceArt(diceList, 0, true);
      }
      renderHighlightedInto(t.node, t.text);
    } else {
      // Slower readable typewriter cadence (~50 chars/sec)
      const full = t.text;
      let cursor = 0;
      while (cursor < full.length && !skipped && myToken === animToken) {
        cursor = Math.min(full.length, cursor + 1);
        renderHighlightedInto(t.node, full.slice(0, cursor));
        els.prosePane.scrollTop = els.prosePane.scrollHeight;
        await sleepAbortable(20, myToken);
      }
      if (myToken !== animToken) return;
      renderHighlightedInto(t.node, full);
    }
  }

  if (myToken === animToken) {
    activeSkipFn = null;
    onDone?.();
  }
}

function skipCurrentAnimation() {
  if (activeSkipFn) {
    const fn = activeSkipFn;
    activeSkipFn = null;
    fn();
    return true;
  }
  return false;
}

async function apiGet(path) {
  const res = await fetch(path, { headers: { Accept: 'application/json' } });
  return res.json();
}

async function apiPost(path, body) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
  return res.json();
}

// ---------- Manual Click-to-Roll Pacing ----------
function extractRollLabel(text) {
  const clean = text.replace(/^\[Roll\]\s*/, '');
  const idx = clean.indexOf(':');
  if (idx > 0 && idx < 42) return clean.slice(0, idx).trim();
  return 'Roll Fate';
}

function splitEventsIntoRollSegments(events) {
  const pre = [];
  const segments = [];
  let curSeg = null;
  for (const ev of events) {
    if (ev.kind === 'roll') {
      if (curSeg) segments.push(curSeg);
      curSeg = {
        label: extractRollLabel(ev.text),
        prompt: pickPrompt(),
        items: [ev],
      };
    } else if (curSeg) {
      curSeg.items.push(ev);
    } else {
      pre.push(ev);
    }
  }
  if (curSeg) segments.push(curSeg);
  return { pre, segments };
}

function advanceRollSession(skipAll = false) {
  if (!rollSession || rollSession.queue.length === 0) return;
  if (skipAll) {
    while (rollSession.queue.length > 0) {
      const seg = rollSession.queue.shift();
      rollSession.revealed.push(...seg.items);
    }
    finishOrKeepRollSession(true);
    return;
  }
  const seg = rollSession.queue.shift();
  rollSession.pendingAppend = seg.items;
  rollSession.revealed.push(...seg.items);
  finishOrKeepRollSession(false);
}

function activateCurrentBeat() {
  if (!beatQueue || beatQueue.idx >= beatQueue.beats.length) {
    beatQueue = null;
    pendingOutcome = null;
    rollSession = null;
    renderAll();
    els.prosePane.scrollTop = 0;
    return;
  }
  const beat = beatQueue.beats[beatQueue.idx];
  const hasRolls = showRolls && beat.events.some((e) => e.kind === 'roll');
  pendingOutcome = null;
  rollSession = null;

  if (hasRolls) {
    const { pre, segments } = splitEventsIntoRollSegments(beat.events);
    rollSession = {
      pre,
      queue: segments,
      revealed: [...pre],
      pendingAppend: [],
      notice: null,
      wasCombatStart: beat.kind === 'encounter',
      needsNextScreen: true,
      beatTitle: beat.title,
      beatParagraphs: beat.paragraphs || [],
      revealVitalsOnFinish: Boolean(beat.revealVitals),
    };
  } else {
    if (beat.revealVitals) {
      beatQueue.vitalsUnlocked = true;
    }
    pendingOutcome = {
      title: beat.title,
      paragraphs: beat.paragraphs || [],
      events: [...beat.events],
      notice: null,
      wasCombatStart: beat.kind === 'encounter',
      alreadyRendered: false,
    };
  }

  renderAll();
  els.prosePane.scrollTop = 0;
}

function advanceBeatQueue(skipAll = false) {
  if (!beatQueue) {
    pendingOutcome = null;
    lastNotice = null;
    renderAll();
    els.prosePane.scrollTop = 0;
    return;
  }
  if (skipAll || beatQueue.idx + 1 >= beatQueue.beats.length) {
    beatQueue = null;
    pendingOutcome = null;
    rollSession = null;
    lastNotice = null;
    renderAll();
    els.prosePane.scrollTop = 0;
    return;
  }
  beatQueue.idx += 1;
  activateCurrentBeat();
}

function finishOrKeepRollSession(skipAnim) {
  const wasPendingOutcome = rollSession.needsNextScreen;
  const done = rollSession.queue.length === 0;
  if (done) {
    const revealedAll = [...rollSession.revealed];
    const noticeText = rollSession.notice;
    const wasCombatStart = rollSession.wasCombatStart;
    const beatTitle = rollSession.beatTitle || null;
    const beatParagraphs = rollSession.beatParagraphs || [];
    const unlockVitals = Boolean(rollSession.revealVitalsOnFinish);
    if (wasPendingOutcome) {
      pendingOutcome = {
        title: beatTitle,
        paragraphs: beatParagraphs,
        events: revealedAll,
        notice: noticeText,
        wasCombatStart,
        alreadyRendered: true,
      };
    }
    renderCenterPaneRollAppend(rollSession.pendingAppend, skipAnim, () => {
      rollSession = null;
      if (beatQueue && unlockVitals) {
        beatQueue.vitalsUnlocked = true;
      }
      renderTopAndSidebarsOnly();
      renderActionGrid(viewState);
    });
    if (skipAnim) {
      rollSession = null;
      if (beatQueue && unlockVitals) {
        beatQueue.vitalsUnlocked = true;
      }
      renderTopAndSidebarsOnly();
      renderActionGrid(viewState);
    } else {
      renderActionGrid(viewState);
    }
  } else {
    renderCenterPaneRollAppend(rollSession.pendingAppend, false, () => {
      rollSession.pendingAppend = [];
      renderRollPromptBox();
      renderActionGrid(viewState);
    });
  }
}

function renderRollPromptBox() {
  const existing = els.eventsBody.querySelector('.roll-prompt-box');
  if (existing) existing.remove();
  if (rollSession && rollSession.queue.length > 0) {
    const nextSeg = rollSession.queue[0];
    const box = el('div', 'roll-prompt-box');
    box.append(
      el('div', 'hl-stat', `[${nextSeg.label}]`),
      el('div', '', `"${nextSeg.prompt}" (${rollSession.queue.length} roll(s) queued — press Roll / 1 / Space)`),
    );
    els.eventsBody.append(box);
    els.prosePane.scrollTop = els.prosePane.scrollHeight;
  }
}

function renderCenterPaneRollAppend(newItems, skipAnim, onDone) {
  const existingBox = els.eventsBody.querySelector('.roll-prompt-box');
  if (existingBox) existingBox.remove();

  const animTargets = [];
  for (const ev of newItems || []) {
    const row = el('div', `event-line event-${ev.kind}`);
    row.hidden = true;
    els.eventsBody.append(row);
    animTargets.push({ node: row, text: ev.text, isRoll: ev.kind === 'roll' });
  }
  if (skipAnim) {
    for (const t of animTargets) {
      t.node.hidden = false;
      renderHighlightedInto(t.node, t.text);
    }
    onDone?.();
    return;
  }
  runSequenceAnimation(animTargets, onDone);
}

// ---------- Granular Per-PC Creation Wizard ----------
function emptyDraft() {
  return {
    classId: null,
    name: null,
    abilities: null,
    abilityNote: '',
    hp: null,
    hpNote: '',
    weaponId: null,
    weaponName: '',
    armorTier: null,
    armorName: '',
    containerRoll: null,
    containerName: '',
    gearARoll: null,
    gearAName: '',
    gearBRoll: null,
    gearBName: '',
    terribleRolls: [],
    terribleTexts: [],
    brokenBodyRoll: null,
    brokenBodyText: '',
    badHabitRoll: null,
    badHabitText: '',
    troublingTaleRoll: null,
    troublingTaleText: '',
    originRoll: null,
    originText: '',
  };
}

function startCreationFlow() {
  animToken += 1;
  activeSkipFn = null;
  pendingOutcome = null;
  rollSession = null;
  lastNotice = null;
  currentSubmenu = null;
  creation = {
    phase: 'size', // 'size' | 'calendar' | 'table' | 'reveal'
    solo: false,
    rolledSizeDie: 0,
    targetCount: 2,
    calendarDie: 10,
    stepIdx: 0,
    page: 0,
    draft: emptyDraft(),
    recentRollLine: '',
    rollPendingAdvance: false,
    members: [],
    previews: [],
    currentPreview: null,
    currentRawMember: null,
    renderedKey: '',
  };
  renderAll();
}

function getCurrentCreationStepName() {
  if (!creation || creation.phase !== 'table') return null;
  return CREATION_STEPS_CLASS[creation.stepIdx] ?? 'origin';
}

function advanceCreationTableStep(justRolledLine = '') {
  if (!creation) return;
  creation.page = 0;
  creation.recentRollLine = justRolledLine;
  creation.stepIdx += 1;

  // Skip origin step automatically for Classless Scvm
  if (CREATION_STEPS_CLASS[creation.stepIdx] === 'origin' && creation.draft.classId === 'classless') {
    creation.draft.originRoll = 1;
    creation.draft.originText = 'Drifter of the Dying World';
    creation.stepIdx += 1;
  }

  if (creation.stepIdx >= CREATION_STEPS_CLASS.length) {
    finalizeCurrentDraftPc();
  } else {
    creation.renderedKey = '';
    renderAll();
  }
}

async function finalizeCurrentDraftPc() {
  if (!creation || busy) return;
  busy = true;
  try {
    const d = creation.draft;
    const idx = creation.members.length + 1;
    const res = await apiPost('/api/chargen/build-pc', {
      index: idx,
      choices: {
        classId: d.classId || 'classless',
        name: d.name || undefined,
        abilities: d.abilities || undefined,
        hp: d.hp ?? undefined,
        weaponId: d.weaponId || undefined,
        armorTier: d.armorTier !== null ? d.armorTier : undefined,
        containerRoll: d.containerRoll ?? undefined,
        gearARoll: d.gearARoll ?? undefined,
        gearBRoll: d.gearBRoll ?? undefined,
        terribleRolls: d.terribleRolls.length === 2 ? d.terribleRolls : undefined,
        brokenBodyRoll: d.brokenBodyRoll ?? undefined,
        badHabitRoll: d.badHabitRoll ?? undefined,
        troublingTaleRoll: d.troublingTaleRoll ?? undefined,
        originRoll: d.originRoll ?? undefined,
      },
    });
    creation.currentRawMember = res.member;
    creation.currentPreview = res.preview;
    creation.phase = 'reveal';
    creation.bioBeatIdx = 0;
    creation.renderedKey = '';
    renderAll();
  } finally {
    busy = false;
  }
}

async function creationQuickRollCurrentPc() {
  if (!creation || busy) return;
  busy = true;
  try {
    const d = creation.draft;
    const idx = creation.members.length + 1;
    const res = await apiPost('/api/chargen/build-pc', {
      index: idx,
      choices: {
        classId: d.classId || undefined,
        name: d.name || undefined,
        abilities: d.abilities || undefined,
        hp: d.hp ?? undefined,
        weaponId: d.weaponId || undefined,
        armorTier: d.armorTier !== null ? d.armorTier : undefined,
        containerRoll: d.containerRoll ?? undefined,
        gearARoll: d.gearARoll ?? undefined,
        gearBRoll: d.gearBRoll ?? undefined,
        terribleRolls: d.terribleRolls.length === 2 ? d.terribleRolls : undefined,
        brokenBodyRoll: d.brokenBodyRoll ?? undefined,
        badHabitRoll: d.badHabitRoll ?? undefined,
        troublingTaleRoll: d.troublingTaleRoll ?? undefined,
        originRoll: d.originRoll ?? undefined,
      },
    });
    creation.currentRawMember = res.member;
    creation.currentPreview = res.preview;
    creation.phase = 'reveal';
    creation.bioBeatIdx = 0;
    creation.renderedKey = '';
    renderAll();
  } finally {
    busy = false;
  }
}

async function creationQuickRollFate() {
  if (!creation || busy) return;
  busy = true;
  try {
    if (creation.phase === 'size') {
      const sz = await apiPost('/api/chargen/roll-size', {});
      creation.solo = false;
      creation.rolledSizeDie = sz.dieRoll;
      creation.targetCount = sz.count;
      creation.calendarDie = 10;
    }
    const allMembers = [...creation.members];
    if (creation.phase === 'reveal' && creation.currentRawMember) {
      allMembers.push(creation.currentRawMember);
    } else if (creation.phase === 'table' && allMembers.length < creation.targetCount) {
      const d = creation.draft;
      const cur = await apiPost('/api/chargen/build-pc', {
        index: allMembers.length + 1,
        choices: {
          classId: d.classId || undefined,
          name: d.name || undefined,
          abilities: d.abilities || undefined,
          hp: d.hp ?? undefined,
          weaponId: d.weaponId || undefined,
          armorTier: d.armorTier !== null ? d.armorTier : undefined,
        },
      });
      allMembers.push(cur.member);
    }
    while (allMembers.length < creation.targetCount) {
      const res = await apiPost('/api/chargen/roll-pc', {
        classId: 'random',
        index: allMembers.length + 1,
      });
      allMembers.push(res.member);
    }
    const fin = await apiPost('/api/chargen/finalize', {
      members: allMembers,
      solo: creation.solo,
      rolledSizeDie: creation.rolledSizeDie,
      calendarDie: creation.calendarDie,
    });
    if (fin.state) {
      creation = null;
      viewState = fin.state;
      pendingOutcome = null;
      rollSession = null;
      lastNotice = null;
      currentSubmenu = null;
      renderAll();
    }
  } finally {
    busy = false;
  }
}

async function creationAcceptCurrentPc() {
  if (!creation || !creation.currentRawMember) return;
  creation.members.push(creation.currentRawMember);
  creation.previews.push(creation.currentPreview);
  creation.currentRawMember = null;
  creation.currentPreview = null;
  if (creation.members.length < creation.targetCount) {
    creation.draft = emptyDraft();
    creation.stepIdx = 0;
    creation.page = 0;
    creation.recentRollLine = '';
    creation.phase = 'table';
    creation.renderedKey = '';
    renderAll();
    return;
  }
  if (busy) return;
  busy = true;
  try {
    const fin = await apiPost('/api/chargen/finalize', {
      members: creation.members,
      solo: creation.solo,
      rolledSizeDie: creation.rolledSizeDie,
      calendarDie: creation.calendarDie,
    });
    if (fin.state) {
      creation = null;
      viewState = fin.state;
      pendingOutcome = null;
      rollSession = null;
      lastNotice = null;
      currentSubmenu = null;
      renderAll();
    }
  } finally {
    busy = false;
  }
}

function rollDieLocal(sides) {
  return Math.floor(Math.random() * sides) + 1;
}

function parseAbilityFormulaMod(expr) {
  // e.g. '3d6', '4d6dl', '3d6+2', '3d6-2'
  let dice = [];
  const lower = expr.toLowerCase();
  const is4 = lower.startsWith('4d6');
  const count = is4 ? 4 : 3;
  for (let i = 0; i < count; i += 1) dice.push(rollDieLocal(6));
  let kept = [...dice];
  if (is4) {
    const min = Math.min(...kept);
    const idx = kept.indexOf(min);
    kept.splice(idx, 1);
  }
  const m = lower.match(/([+-]\d+)/);
  const delta = m ? Number.parseInt(m[1], 10) : 0;
  const sum = kept.reduce((a, b) => a + b, 0) + delta;
  const scoreToMod = (n) => (n <= 4 ? -3 : n <= 6 ? -2 : n <= 8 ? -1 : n <= 12 ? 0 : n <= 14 ? 1 : n <= 16 ? 2 : 3);
  return { total: sum, mod: scoreToMod(sum), detail: `${expr}(${sum})` };
}

function rollCurrentTableStep() {
  if (!creation || !chargenTables) return;
  const step = getCurrentCreationStepName();
  const d = creation.draft;
  const cls = chargenTables.classes.find((c) => c.id === (d.classId || 'classless')) ?? chargenTables.classes[0];

  if (step === 'class') {
    const r = rollDieLocal(chargenTables.classes.length);
    const picked = chargenTables.classes[r - 1];
    d.classId = picked.id;
    advanceCreationTableStep(`[Roll] Calling d${chargenTables.classes.length}(${r}) -> ${picked.name}`);
    return;
  }
  if (step === 'name') {
    const r = rollDieLocal(chargenTables.names.length);
    d.name = chargenTables.names[r - 1];
    advanceCreationTableStep(`[Roll] Name d${chargenTables.names.length}(${r}) -> ${d.name}`);
    return;
  }
  if (step === 'abilities') {
    const classFormulas = {
      classless: { strength: '3d6', agility: '3d6', presence: '3d6', toughness: '3d6' },
      fanged_deserter: { strength: '3d6+2', agility: '3d6', presence: '3d6-1', toughness: '3d6+1' },
      gutterborn_scum: { strength: '3d6-2', agility: '3d6+2', presence: '3d6', toughness: '3d6' },
      esoteric_hermit: { strength: '3d6-2', agility: '3d6', presence: '3d6+2', toughness: '3d6' },
      wretched_royalty: { strength: '3d6', agility: '3d6', presence: '3d6+1', toughness: '3d6' },
      heretical_priest: { strength: '3d6-2', agility: '3d6', presence: '3d6+2', toughness: '3d6' },
      occult_herbmaster: { strength: '3d6-2', agility: '3d6', presence: '3d6', toughness: '3d6+2' },
    };
    const fMap = classFormulas[cls.id] ?? classFormulas.classless;
    const keys = ['strength', 'agility', 'presence', 'toughness'];
    const boosted = new Set();
    if (cls.id === 'classless') {
      while (boosted.size < 2) boosted.add(keys[rollDieLocal(4) - 1]);
    }
    const out = {};
    const parts = [];
    for (const k of keys) {
      const formula = boosted.has(k) ? '4d6dl' : fMap[k];
      const res = parseAbilityFormulaMod(formula);
      out[k] = res.mod;
      parts.push(`${k.slice(0, 3).toUpperCase()} ${res.detail} -> ${fmtMod(res.mod)}`);
    }
    d.abilities = out;
    d.abilityNote = parts.join(' | ');
    advanceCreationTableStep(`[Roll] Abilities: ${d.abilityNote}`);
    return;
  }
  if (step === 'hp') {
    const sides = cls.hpDie || 8;
    const r = rollDieLocal(sides);
    const tou = d.abilities?.toughness ?? 0;
    d.hp = Math.max(1, tou + r);
    d.hpNote = `${fmtMod(tou)} + d${sides}(${r}) = ${d.hp} HP`;
    advanceCreationTableStep(`[Roll] Vitality: ${d.hpNote}`);
    return;
  }
  if (step === 'weapon') {
    const pool = chargenTables.weapons.filter((w) => w.tableRoll && w.tableRoll <= (cls.weaponDie || 10));
    const r = rollDieLocal(Math.max(1, pool.length));
    const wpn = pool[r - 1] ?? chargenTables.weapons[0];
    d.weaponId = wpn.id;
    d.weaponName = `${wpn.name} (${wpn.damageDie})`;
    advanceCreationTableStep(`[Roll] Weapon d${cls.weaponDie || 10}(${r}) -> ${d.weaponName}`);
    return;
  }
  if (step === 'armor') {
    let r = rollDieLocal(cls.armorDie || 4);
    if (cls.id === 'gutterborn_scum' && r === 4) r = rollDieLocal(3);
    const arm = chargenTables.armors.find((a) => a.tableRoll === r) ?? chargenTables.armors[0];
    d.armorTier = arm.tier;
    d.armorName = arm.name;
    advanceCreationTableStep(`[Roll] Armor d${cls.armorDie || 4}(${r}) -> ${arm.name}`);
    return;
  }
  if (step === 'gear_container') {
    const r = rollDieLocal(6);
    const c = chargenTables.startingContainers.find((x) => r >= x.rollMin && r <= x.rollMax) ?? chargenTables.startingContainers[0];
    d.containerRoll = r;
    d.containerName = c.name;
    advanceCreationTableStep(`[Roll] Pack d6(${r}) -> ${c.name}`);
    return;
  }
  if (step === 'gear_a') {
    const r = rollDieLocal(12);
    const g = chargenTables.startingGearA.find((x) => x.roll === r) ?? chargenTables.startingGearA[0];
    d.gearARoll = r;
    d.gearAName = g.name;
    advanceCreationTableStep(`[Roll] Gear A d12(${r}) -> ${g.name}`);
    return;
  }
  if (step === 'gear_b') {
    const r = rollDieLocal(12);
    const g = chargenTables.startingGearB.find((x) => x.roll === r) ?? chargenTables.startingGearB[0];
    d.gearBRoll = r;
    d.gearBName = g.name;
    advanceCreationTableStep(`[Roll] Gear B d12(${r}) -> ${g.name}`);
    return;
  }
  if (step === 'terrible_1') {
    const r = rollDieLocal(chargenTables.terribleTraits.length);
    const entry = chargenTables.terribleTraits.find((t) => t.roll === r) ?? chargenTables.terribleTraits[0];
    d.terribleRolls[0] = entry.roll;
    d.terribleTexts[0] = entry.text;
    advanceCreationTableStep(`[Roll] Terrible Trait #1 d20(${r}) -> ${entry.text}`);
    return;
  }
  if (step === 'terrible_2') {
    let r = rollDieLocal(chargenTables.terribleTraits.length);
    if (r === d.terribleRolls[0]) r = (r % chargenTables.terribleTraits.length) + 1;
    const entry = chargenTables.terribleTraits.find((t) => t.roll === r) ?? chargenTables.terribleTraits[1];
    d.terribleRolls[1] = entry.roll;
    d.terribleTexts[1] = entry.text;
    advanceCreationTableStep(`[Roll] Terrible Trait #2 d20(${r}) -> ${entry.text}`);
    return;
  }
  if (step === 'broken_body') {
    const r = rollDieLocal(chargenTables.brokenBodies.length);
    const entry = chargenTables.brokenBodies.find((b) => b.roll === r) ?? chargenTables.brokenBodies[0];
    d.brokenBodyRoll = entry.roll;
    d.brokenBodyText = entry.text;
    advanceCreationTableStep(`[Roll] Broken Body d20(${r}) -> ${entry.text}`);
    return;
  }
  if (step === 'bad_habit') {
    const r = rollDieLocal(chargenTables.badHabits.length);
    const entry = chargenTables.badHabits.find((b) => b.roll === r) ?? chargenTables.badHabits[0];
    d.badHabitRoll = entry.roll;
    d.badHabitText = entry.text;
    advanceCreationTableStep(`[Roll] Bad Habit d20(${r}) -> ${entry.text}`);
    return;
  }
  if (step === 'troubling_tale') {
    const r = rollDieLocal(chargenTables.troublingTales.length);
    const entry = chargenTables.troublingTales.find((t) => t.roll === r) ?? chargenTables.troublingTales[0];
    d.troublingTaleRoll = entry.roll;
    d.troublingTaleText = entry.text;
    advanceCreationTableStep(`[Roll] Troubling Tale d20(${r}) -> ${entry.text}`);
    return;
  }
  if (step === 'origin') {
    const maxRoll = cls.origins.reduce((mx, o) => Math.max(mx, o.rollMax), 1);
    const r = rollDieLocal(maxRoll);
    const entry = cls.origins.find((o) => r >= o.rollMin && r <= o.rollMax) ?? cls.origins[0];
    d.originRoll = r;
    d.originText = entry.text;
    advanceCreationTableStep(`[Roll] Origin d${maxRoll}(${r}) -> ${entry.text}`);
  }
}

async function runAction(payload, closeModalAfter = false) {
  if (busy || !viewState?.hasRun) return;
  busy = true;
  try {
    const prevMode = viewState.mode;
    const preStateSnapshot = structuredClone(viewState);
    const isPcSwitch = payload.type === 'command' && payload.command.startsWith('pc ');
    const isSave = payload.type === 'save';
    const isInspectOnly =
      isSave ||
      (payload.type === 'command' &&
        (payload.command === 'look' || payload.command.startsWith('pc ')));

    const res = await apiPost('/api/action', payload);
    if (res.state) {
      viewState = res.state;
      lastNotice = res.notice || null;
      currentSubmenu = null;

      if (closeModalAfter && els.detailDialog.open) {
        els.detailDialog.close();
      }

      // Switching active PC or saving updates HUD & buttons WITHOUT clearing or re-typing the center pane!
      if (isPcSwitch || isSave) {
        renderTopAndSidebarsOnly();
        renderActionGrid(viewState);
        if (isSave) setTooltip(lastNotice || 'Run saved.');
        return;
      }

      beatQueue = null;
      rollSession = null;
      pendingOutcome = null;

      if (isInspectOnly) {
        renderAll();
        els.prosePane.scrollTop = 0;
        return;
      }

      if (Array.isArray(res.beats) && res.beats.length > 0) {
        beatQueue = {
          beats: res.beats,
          idx: 0,
          frozenState: preStateSnapshot,
          vitalsUnlocked: false,
        };
        activateCurrentBeat();
        return;
      }

      if (viewState.mode === 'game_over') {
        renderAll();
        els.prosePane.scrollTop = 0;
        return;
      }

      const inOngoingCombat = viewState.mode === 'combat' && prevMode === 'combat';
      const hasRolls = showRolls && viewState.events.some((e) => e.kind === 'roll');

      if (hasRolls) {
        const { pre, segments } = splitEventsIntoRollSegments(viewState.events);
        rollSession = {
          pre,
          queue: segments,
          revealed: [...pre],
          pendingAppend: [],
          notice: lastNotice,
          wasCombatStart: viewState.mode === 'combat' && prevMode !== 'combat',
          needsNextScreen: !inOngoingCombat,
        };
        renderAll();
        els.prosePane.scrollTop = 0;
        return;
      }

      if (!inOngoingCombat && (viewState.events.length > 0 || (lastNotice && payload.command !== 'look'))) {
        pendingOutcome = {
          events: [...viewState.events],
          notice: lastNotice,
          wasCombatStart: viewState.mode === 'combat' && prevMode !== 'combat',
          alreadyRendered: false,
        };
      }

      renderAll();
      els.prosePane.scrollTop = 0;
    }
  } finally {
    busy = false;
  }
}

async function resumeSavedRun() {
  if (busy) return;
  busy = true;
  try {
    const res = await apiPost('/api/resume', {});
    if (res.state) {
      creation = null;
      viewState = res.state;
      beatQueue = null;
      pendingOutcome = null;
      rollSession = null;
      lastNotice = res.notice || null;
      currentSubmenu = null;
      renderAll();
    }
  } finally {
    busy = false;
  }
}

function buildSubmenuButtons(state) {
  const pc = state.party[state.activePcIndex];
  const btns = [];

  if (currentSubmenu === 'targets' && state.combat) {
    const active = state.combat.enemies.filter((e) => e.status === 'active');
    active.forEach((e, idx) => {
      btns.push({
        label: e.name.split(/\s+/).slice(0, 2).join(' '),
        tooltip: e.observed
          ? `Attack [${e.index}] ${e.name} (${e.hp}/${e.maxHp} HP, Atk DR${e.attackDr}, Armor ${e.armorDie ?? 'none'}).`
          : `Attack [${e.index}] ${e.name} (${e.woundTier} — unobserved).`,
        tone: 'danger',
        action: { type: 'command', command: String(idx + 1) },
      });
    });
  } else if (currentSubmenu === 'observe_targets' && state.combat) {
    const active = state.combat.enemies.filter((e) => e.status === 'active');
    active.forEach((e) => {
      btns.push({
        label: e.name.split(/\s+/).slice(0, 2).join(' '),
        tooltip: `Observe [${e.index}] ${e.name} (Presence DR10): reveals exact stats & grants -2 DR on next strike.`,
        tone: 'accent',
        action: { type: 'command', command: `observe ${e.index}` },
      });
    });
  } else if (currentSubmenu === 'skills' && pc) {
    pc.features.slice(0, 12).forEach((f) => {
      btns.push({
        label: f.name.split(/\s+/).slice(0, 2).join(' '),
        tooltip: `${f.name}: ${f.description}`,
        tone: 'accent',
        action: { type: 'command', command: 'feature' },
      });
    });
    if (pc.classId === 'fanged_deserter' && state.mode === 'combat') {
      btns.push({
        label: 'Bite',
        tooltip: 'Fanged Deserter Bite (DR10, d6 dmg; 1-2 on d6 grants enemy a free counterattack).',
        tone: 'danger',
        action: { type: 'command', command: 'bite' },
      });
    }
  } else if (currentSubmenu === 'items' && pc) {
    pc.inventory
      .filter((it) => it.canUse)
      .slice(0, 14)
      .forEach((it) => {
        btns.push({
          label: it.name.split(/\s+/).slice(0, 2).join(' '),
          tooltip: `${it.name}: ${it.description}`,
          tone: 'default',
          action: { type: 'command', command: `use ${it.index}` },
        });
      });
  } else if (currentSubmenu === 'cast' && pc) {
    pc.scrolls.slice(0, 14).forEach((sc) => {
      btns.push({
        label: sc.name.split(/\s+/).slice(0, 2).join(' '),
        tooltip: `${sc.kind} — ${sc.name}: ${sc.description}`,
        tone: 'accent',
        action: { type: 'command', command: `cast ${sc.scrollIndex}` },
      });
    });
  } else if (currentSubmenu === 'equip' && pc) {
    pc.inventory
      .filter((it) => it.canEquip)
      .slice(0, 14)
      .forEach((it) => {
        btns.push({
          label: it.name.split(/\s+/).slice(0, 2).join(' '),
          tooltip: `Equip ${it.name}: ${it.description}`,
          tone: 'default',
          action: { type: 'command', command: `equip ${it.index}` },
        });
      });
  } else if (currentSubmenu === 'omen_arm') {
    const modes = [
      ['Reduce Dmg', 'omen dmg', 'Spend 1 Omen when hit to reduce incoming damage by d6.'],
      ['Reroll', 'omen reroll', 'Spend 1 Omen to reroll a failed ability test.'],
      ['Neutralize', 'omen neutralize', 'Spend 1 Omen to cancel a Defence Fumble or enemy Crit.'],
      ['-4 DR', 'omen dr', 'Spend 1 Omen to lower the DR of your next test by 4.'],
      ['Clear Omen', 'omen clear', 'Disarm any pre-armed Omen mode.'],
    ];
    for (const [label, cmd, tip] of modes) {
      btns.push({ label, tooltip: tip, tone: 'accent', action: { type: 'command', command: cmd } });
    }
  } else if (currentSubmenu === 'move' && state.dungeon) {
    state.dungeon.exits.slice(0, 14).forEach((ex) => {
      const floorStr = ex.floorDiff ? ` (Floor ${ex.floor})` : '';
      const lockStr = ex.locked ? ' [LOCKED]' : '';
      btns.push({
        label: ex.visited ? ex.label.split(/\s+/).slice(0, 2).join(' ') : `Room #${ex.roomId + 1}`,
        tooltip: `Move to Room #${ex.roomId + 1}: ${ex.label}${floorStr}${lockStr}`,
        tone: ex.locked ? 'muted' : 'default',
        action: { type: 'command', command: `move ${ex.roomId + 1}` },
      });
    });
  }

  return btns;
}

function renderSidebarLeft(state) {
  clearEl(els.partyRoster);
  clearEl(els.coreStats);
  clearEl(els.combatStats);
  clearEl(els.gearSummary);
  clearEl(els.worldStats);

  if (creation) {
    const drafted = [...creation.previews];
    if (creation.currentPreview) drafted.push(creation.currentPreview);
    if (drafted.length === 0) {
      const d = creation.draft;
      els.activePcHeader.textContent = `CRAFTING PC #${creation.members.length + 1}/${creation.targetCount}`;
      const ab = d.abilities ?? { strength: 0, agility: 0, presence: 0, toughness: 0 };
      for (const [lbl, val] of [
        ['Strength', d.abilities ? fmtMod(ab.strength) : '?'],
        ['Agility', d.abilities ? fmtMod(ab.agility) : '?'],
        ['Presence', d.abilities ? fmtMod(ab.presence) : '?'],
        ['Toughness', d.abilities ? fmtMod(ab.toughness) : '?'],
      ]) {
        const head = el('div', 'stat-head');
        head.append(el('span', 'stat-label', lbl), el('span', 'stat-val', val));
        els.coreStats.append(head);
      }
      for (const [k, v] of [
        ['Name', d.name || '?'],
        ['Class', d.classId || '?'],
        ['HP', d.hp ?? '?'],
        ['Weapon', d.weaponName || '?'],
        ['Armor', d.armorName || '?'],
      ]) {
        const head = el('div', 'stat-head');
        head.append(el('span', 'stat-label', k), el('span', 'stat-val', String(v)));
        els.combatStats.append(head);
      }
      for (const [k, v] of [['Mode', creation.solo ? 'Solo' : `${creation.targetCount} PCs`], ['Calendar', `d${creation.calendarDie}`]]) {
        const it = el('div', 'world-stat-item');
        it.append(el('span', '', k), el('span', '', v));
        els.worldStats.append(it);
      }
      return;
    }
    drafted.forEach((pc, idx) => {
      const card = el('div', `pc-card${idx === drafted.length - 1 ? ' active' : ''}`);
      const top = el('div', 'pc-card-top');
      top.append(el('span', 'pc-card-name', pc.name), el('span', 'pc-card-hp', `${pc.hp}/${pc.maxHp}`));
      card.append(top);
      els.partyRoster.append(card);
    });
    const active = drafted[drafted.length - 1];
    renderPcSidebarDetails(active, { day: 1, hour: 8, silver: active.silver, miseries: 0, contract: 1, bounty: 'Pending' });
    return;
  }

  if (!state.hasRun) {
    els.activePcHeader.textContent = 'NO COMPANY';
    return;
  }

  state.party.forEach((pc) => {
    const card = el(
      'button',
      `pc-card${pc.index === state.activePcIndex ? ' active' : ''}${pc.status === 'dead' ? ' dead' : ''}`,
    );
    card.type = 'button';
    card.title = `${pc.name} (${pc.className}) — Click to switch/inspect`;
    card.addEventListener('click', () => {
      if (state.mode !== 'combat' && pc.status === 'alive' && pc.index !== state.activePcIndex) {
        runAction({ type: 'command', command: `pc ${pc.index + 1}` });
      } else {
        openDetailModal('character');
      }
    });

    const top = el('div', 'pc-card-top');
    top.append(el('span', 'pc-card-name', pc.name), el('span', 'pc-card-hp', `${pc.hp}/${pc.maxHp}`));
    card.append(top);

    const track = el('div', 'bar-track');
    const pct = pc.maxHp > 0 ? Math.max(0, Math.min(100, Math.round((pc.hp / pc.maxHp) * 100))) : 0;
    const fill = el('div', `bar-fill ${hpBarClass(pc.hp, pc.maxHp)}`);
    fill.style.width = `${pct}%`;
    track.append(fill);
    card.append(track);

    if (pc.statusTags.length > 0) {
      const tags = el('div', 'pc-tags');
      pc.statusTags.forEach((t) => tags.append(el('span', 'tag tag-danger', t)));
      card.append(tags);
    }

    els.partyRoster.append(card);
  });

  const active = state.party[state.activePcIndex] ?? state.party[0];
  if (!active) return;
  const totalSilver = state.party.reduce((sum, p) => sum + p.silver, 0);
  renderPcSidebarDetails(active, {
    day: state.calendar?.day ?? 1,
    hour: state.calendar?.hour ?? 8,
    silver: totalSilver,
    miseries: state.calendar?.triggeredCount ?? 0,
    contract: state.contract?.number ?? 1,
    bounty: state.contract ? `${state.contract.rewardSilver}s` : '-',
  });
}

function renderPcSidebarDetails(active, worldInfo) {
  els.activePcHeader.textContent = `${active.name.toUpperCase()} (${active.className})`;

  const coreRows = [
    ['Strength', active.abilities.strength],
    ['Agility', active.abilities.agility],
    ['Presence', active.abilities.presence],
    ['Toughness', active.abilities.toughness],
  ];
  for (const [name, val] of coreRows) {
    const row = el('div', 'stat-row');
    const head = el('div', 'stat-head');
    head.append(el('span', 'stat-label', name), el('span', 'stat-val', fmtMod(val)));
    const track = el('div', 'bar-track');
    const fill = el('div', 'bar-fill');
    fill.style.width = `${statPct(val)}%`;
    track.append(fill);
    row.append(head, track);
    els.coreStats.append(row);
  }

  const hpRow = el('div', 'stat-row');
  const hpHead = el('div', 'stat-head');
  hpHead.append(el('span', 'stat-label', 'HP'), el('span', 'stat-val', `${active.hp}/${active.maxHp}`));
  const hpTrack = el('div', 'bar-track');
  const hpFill = el('div', `bar-fill ${hpBarClass(active.hp, active.maxHp)}`);
  hpFill.style.width = `${active.maxHp > 0 ? Math.max(0, Math.min(100, Math.round((active.hp / active.maxHp) * 100))) : 0}%`;
  hpTrack.append(hpFill);
  hpRow.append(hpHead, hpTrack);
  els.combatStats.append(hpRow);

  const subStats = [
    ['Omens', `${active.omens}${active.omenArmed ? ` [${active.omenArmed}]` : ''}`],
    ['Powers', `${active.powersRemaining}/${active.powersMaxToday}`],
    ['Armor', `T${active.armor.tier}${active.armor.soakDie ? ` (-${active.armor.soakDie})` : ''}${active.armor.hasShield ? ' +Shd' : ''}`],
  ];
  for (const [lbl, val] of subStats) {
    const head = el('div', 'stat-head');
    head.append(el('span', 'stat-label', lbl), el('span', 'stat-val', val));
    els.combatStats.append(head);
  }

  const wpnLine = el('div');
  wpnLine.append(
    document.createTextNode('Wpn: '),
    el('strong', '', active.weapon.name),
    document.createTextNode(` (${active.weapon.damageDie}${active.weapon.ranged ? `, ${active.weapon.ammo} ammo` : ''})`),
  );
  const foodLine = el('div');
  foodLine.append(
    document.createTextNode('Pack: '),
    el('strong', '', `${active.carryingCount}/${active.carryingCapacity}`),
    document.createTextNode(` | Food ${active.foodDays}d | Water ${active.waterDays}d`),
  );
  els.gearSummary.append(wpnLine, foodLine);

  const wItems = [
    ['Day', `${worldInfo.day}`],
    ['Hour', `${String(worldInfo.hour).padStart(2, '0')}:00`],
    ['Silver', `${worldInfo.silver}s`],
    ['Miseries', `${worldInfo.miseries}/7`],
    ['Contract', `#${worldInfo.contract}`],
    ['Bounty', `${worldInfo.bounty}`],
  ];
  for (const [k, v] of wItems) {
    const it = el('div', 'world-stat-item');
    it.append(el('span', '', k), el('span', '', v));
    els.worldStats.append(it);
  }
}

function renderSidebarRight(state) {
  const isCombat = !creation && state.mode === 'combat' && state.combat;
  els.workspace.classList.toggle('combat-mode', Boolean(isCombat));
  els.sidebarRight.hidden = !isCombat;

  if (!isCombat) return;

  els.enemyHeader.textContent = `HOSTILES — ROUND ${state.combat.round}`;
  clearEl(els.enemyList);

  state.combat.enemies.forEach((enemy) => {
    const isDown = enemy.status !== 'active';
    const card = el('button', `enemy-card${isDown ? ' down' : ''}`);
    card.type = 'button';

    const tip = enemy.observed
      ? `Click to inspect ${enemy.name} (${enemy.hp}/${enemy.maxHp} HP, DR ${enemy.attackDr}/${enemy.defenceDr})`
      : `Click to inspect ${enemy.name} (${enemy.woundTier}) — Observe in combat to reveal exact stats`;
    card.title = tip;
    card.addEventListener('mouseenter', () => setTooltip(tip));
    card.addEventListener('focus', () => setTooltip(tip));
    card.addEventListener('mouseleave', () => setTooltip(''));
    card.addEventListener('click', () => openEnemyModal(enemy));

    card.append(el('div', 'enemy-name', `[${enemy.index}] ${enemy.name}`));

    const head = el('div', 'stat-head');
    head.append(
      el('span', 'stat-label', isDown ? enemy.status.toUpperCase() : enemy.observed ? 'HP' : 'Condition'),
      el('span', 'stat-val', enemy.observed ? `${Math.max(0, enemy.hp ?? 0)}/${enemy.maxHp ?? '?'}` : enemy.woundTier),
    );
    card.append(head);

    if (enemy.observed && enemy.maxHp) {
      const track = el('div', 'bar-track');
      const fill = el('div', 'bar-fill enemy-hp');
      fill.style.width = `${Math.max(0, Math.min(100, Math.round(((enemy.hp ?? 0) / enemy.maxHp) * 100)))}%`;
      track.append(fill);
      card.append(track);
      card.append(
        el(
          'div',
          'enemy-meta',
          `${enemy.attackName} (${enemy.damageDie}) | DR ${enemy.attackDr}/${enemy.defenceDr}${enemy.armorDie ? ` | Arm -${enemy.armorDie}` : ''}`,
        ),
      );
      if (enemy.observedBonus) {
        const t = el('div', 'pc-tags');
        t.append(el('span', 'tag tag-accent', 'OBSERVED (-2 DR NEXT HIT)'));
        card.append(t);
      }
    } else {
      card.append(el('div', 'enemy-meta', 'Stats hidden — click to view summary or Observe'));
    }

    els.enemyList.append(card);
  });
}

function renderCreationCenterPane() {
  els.initiativeStrip.hidden = true;
  clearEl(els.narrationBody);
  clearEl(els.eventsBody);

  const animTargets = [];

  if (creation.phase === 'size') {
    els.sceneHeader.textContent = 'CHARACTER CREATION — COMPANY SIZE';
    const texts = [
      'Before descending into the rotting vaults beneath a grey sky, decide who walks beside you. In the Dying World, blade-work favors numbers, though a lone desperate wretch draws fewer knives in narrow burrows.',
      'Choose Solo (1 character), roll a Party (d3 + 1 wretched souls) to build each member table by table, or click Quick Roll Fate to jump straight to the briefing.',
    ];
    texts.forEach((txt) => {
      const p = el('p');
      p.hidden = true;
      els.narrationBody.append(p);
      animTargets.push({ node: p, text: txt, isRoll: false });
    });
    if (skipNextSceneTypewriter) {
      skipNextSceneTypewriter = false;
      animTargets.forEach((t) => {
        t.node.hidden = false;
        renderHighlightedInto(t.node, t.text);
      });
    } else {
      runSequenceAnimation(animTargets);
    }
    return;
  }

  if (creation.phase === 'calendar') {
    els.sceneHeader.textContent = 'CHARACTER CREATION — CALENDAR OF NECHRUBEL';
    const l1 = creation.solo
      ? 'You walk alone into dark stone, trusting only iron and filth.'
      : `[Roll] Party size: d3(${creation.rolledSizeDie}) + 1 = ${creation.targetCount} doomed souls will bind themselves to this company.`;
    const l2 =
      'Choose the Misery Die rolled each dawn. Whenever a 1 turns up, one of the seven Miseries reshapes the dying world forever — at the seventh Misery, all ends.';
    const p1 = el('p');
    const p2 = el('p');
    p1.hidden = true;
    p2.hidden = true;
    els.narrationBody.append(p1, p2);
    animTargets.push({ node: p1, text: l1, isRoll: !creation.solo });
    animTargets.push({ node: p2, text: l2, isRoll: false });
    if (skipNextSceneTypewriter) {
      skipNextSceneTypewriter = false;
      animTargets.forEach((t) => {
        t.node.hidden = false;
        renderHighlightedInto(t.node, t.text);
      });
    } else {
      runSequenceAnimation(animTargets);
    }
    return;
  }

  if (creation.phase === 'table') {
    const pcNum = creation.members.length + 1;
    const step = getCurrentCreationStepName();
    const d = creation.draft;
    const titles = {
      class: 'CHOOSE OR ROLL CLASS',
      name: 'CHOOSE OR ROLL NAME',
      abilities: 'ABILITIES (STRENGTH / AGILITY / PRESENCE / TOUGHNESS)',
      hp: 'STARTING VITALITY (HP)',
      weapon: 'STARTING WEAPON',
      armor: 'STARTING ARMOR',
      gear_container: 'STARTING PACK / CONTAINER',
      gear_a: 'GEAR TABLE A',
      gear_b: 'GEAR TABLE B',
      terrible_1: 'TERRIBLE TRAIT #1 (d20)',
      terrible_2: 'TERRIBLE TRAIT #2 (d20)',
      broken_body: 'BROKEN BODY (d20)',
      bad_habit: 'BAD HABIT (d20)',
      troubling_tale: 'TROUBLING TALE (d20)',
      origin: 'ORIGIN STORY',
    };
    els.sceneHeader.textContent = `CHARACTER #${pcNum} OF ${creation.targetCount} — ${titles[step] || step.toUpperCase()}`;

    if (creation.recentRollLine) {
      const box = el('div', 'bio-card');
      const rLine = el('div', 'event-line event-roll');
      rLine.hidden = true;
      box.append(rLine);
      els.narrationBody.append(box);
      animTargets.push({ node: rLine, text: creation.recentRollLine, isRoll: true });
    }

    const summary = el('div', 'bio-card');
    summary.append(el('div', 'bio-card-head', `Soul #${pcNum} Ledger so far:`));
    const pairs = [
      ['Class', d.classId || '-'],
      ['Name', d.name || '-'],
      ['Abilities', d.abilityNote || (d.abilities ? Object.entries(d.abilities).map(([k, v]) => `${k.slice(0, 3).toUpperCase()} ${fmtMod(v)}`).join(', ') : '-')],
      ['HP', d.hpNote || (d.hp ? `${d.hp} HP` : '-')],
      ['Weapon / Armor', `${d.weaponName || '-'} / ${d.armorName || '-'}`],
      ['Gear', [d.containerName, d.gearAName, d.gearBName].filter(Boolean).join(', ') || '-'],
      ['Traits', [...d.terribleTexts, d.brokenBodyText, d.badHabitText, d.troublingTaleText].filter(Boolean).join(' | ') || '-'],
    ];
    for (const [k, v] of pairs) {
      summary.append(el('div', 'dim', `${k}: ${v}`));
    }
    els.narrationBody.append(summary);

    const prompt = el('p');
    prompt.hidden = true;
    const promptTxt = `Press Roll (1) to let fate decide, select an entry directly from the grid below, or use Quick Roll PC / Quick Roll Fate.`;
    els.narrationBody.append(prompt);
    animTargets.push({ node: prompt, text: promptTxt, isRoll: false });

    if (skipNextSceneTypewriter) {
      skipNextSceneTypewriter = false;
      animTargets.forEach((t) => {
        t.node.hidden = false;
        renderHighlightedInto(t.node, t.text);
      });
    } else {
      runSequenceAnimation(animTargets);
    }
    return;
  }

  if (creation.phase === 'reveal' && creation.currentPreview) {
    const pc = creation.currentPreview;
    const num = creation.members.length + 1;
    const beats =
      Array.isArray(pc.bioBeats) && pc.bioBeats.length > 0
        ? pc.bioBeats
        : [{ title: 'Biography', paragraphs: (pc.bioSummary || '').split(/\n+/).filter(Boolean) }];
    const beatIdx = Math.max(0, Math.min(creation.bioBeatIdx || 0, beats.length - 1));
    const beat = beats[beatIdx];
    const roman = ['I', 'II', 'III'][beatIdx] || String(beatIdx + 1);

    els.sceneHeader.textContent = `CHARACTER #${num} OF ${creation.targetCount} — ${pc.name.toUpperCase()} (${pc.className.toUpperCase()}) — BEAT ${beatIdx + 1}/${beats.length}: ${beat.title.toUpperCase()}`;

    if (beatIdx === 0) {
      const rolls = pc.creationRolls || {};
      const rollLines = [
        `[Roll] STR ${fmtMod(pc.abilities.strength)} (${rolls.strength ?? ''}) | AGI ${fmtMod(pc.abilities.agility)} (${rolls.agility ?? ''}) | PRE ${fmtMod(pc.abilities.presence)} (${rolls.presence ?? ''}) | TOU ${fmtMod(pc.abilities.toughness)} (${rolls.toughness ?? ''})`,
        `[Roll] HP: ${pc.maxHp} (${rolls.hp ?? ''}) | Silver: ${pc.silver}s (${rolls.silver ?? ''}) | Omens: ${pc.omens} (d${pc.omenDie})`,
      ];
      const rollBox = el('div', 'bio-card');
      rollBox.append(el('div', 'bio-card-head', `Flesh, Iron & Silver for ${pc.name}`));
      rollLines.forEach((rl) => {
        const line = el('div', 'event-line event-roll');
        line.hidden = true;
        rollBox.append(line);
        animTargets.push({ node: line, text: rl, isRoll: true });
      });
      els.narrationBody.append(rollBox);
    }

    const beatHead = el('div', 'bio-card-head', `${roman}. ${beat.title}`);
    els.narrationBody.append(beatHead);

    beat.paragraphs.forEach((bp) => {
      const p = el('p');
      p.hidden = true;
      els.narrationBody.append(p);
      animTargets.push({ node: p, text: bp, isRoll: false });
    });

    const key = `${pc.id}:${creation.members.length}:${pc.name}:${pc.hp}:beat${beatIdx}:${beat.paragraphs[0]?.slice(0, 20)}`;
    if (creation.renderedKey !== key) {
      creation.renderedKey = key;
      runSequenceAnimation(animTargets);
    } else {
      animTargets.forEach((t) => {
        t.node.hidden = false;
        renderHighlightedInto(t.node, t.text);
      });
    }
  }
}

function renderSubmenuDossier(state) {
  const pc = state.party[state.activePcIndex];
  const titles = {
    skills: `${pc?.name ?? 'Character'} — SKILLS & CLASS SPECIALTIES`,
    items: `${pc?.name ?? 'Character'} — USABLE ITEMS & RELICS`,
    cast: `${pc?.name ?? 'Character'} — CARRIED SCROLLS (${pc?.powersRemaining ?? 0}/${pc?.powersMaxToday ?? 0} POWERS LEFT)`,
    equip: `${pc?.name ?? 'Character'} — EQUIP WEAPON OR SHIELD`,
    targets: 'CHOOSE TARGET TO ATTACK',
    observe_targets: 'CHOOSE HOSTILE TO OBSERVE (PRESENCE DR10)',
    omen_arm: `${pc?.name ?? 'Character'} — ARM OMEN (${pc?.omens ?? 0} LEFT)`,
    move: `${state.dungeon?.name ?? 'Dungeon'} — CONNECTED PASSAGES`,
  };
  els.sceneHeader.textContent = titles[currentSubmenu] || 'SELECT AN OPTION';
  const wrap = el('div', 'submenu-dossier');

  const addCard = (title, badge, desc) => {
    const card = el('div', 'submenu-card');
    const head = el('div', 'submenu-card-head');
    head.append(el('span', '', title));
    if (badge) head.append(el('span', 'dim', badge));
    const body = el('div', 'submenu-card-desc');
    renderHighlightedInto(body, desc);
    card.append(head, body);
    wrap.append(card);
  };

  if (currentSubmenu === 'skills' && pc) {
    pc.features.forEach((f, idx) => addCard(`[${idx + 1}] ${f.name}`, f.active ? 'ACTIVE' : 'SPECIALTY', f.description));
    if (pc.classId === 'fanged_deserter' && state.mode === 'combat') {
      addCard('Bite', 'COMBAT', 'Fanged Deserter Bite (DR10, d6 damage; 1-2 on d6 grants enemy a free counterattack).');
    }
  } else if (currentSubmenu === 'items' && pc) {
    pc.inventory.filter((it) => it.canUse).forEach((it, idx) => {
      addCard(`[${idx + 1}] ${it.name}`, it.uses ? `${it.uses} uses` : it.kind.toUpperCase(), it.description);
    });
  } else if (currentSubmenu === 'cast' && pc) {
    pc.scrolls.forEach((sc, idx) => {
      addCard(`[${idx + 1}] ${sc.name}`, sc.kind.toUpperCase(), sc.description);
    });
  } else if (currentSubmenu === 'equip' && pc) {
    pc.inventory.filter((it) => it.canEquip).forEach((it, idx) => {
      addCard(`[${idx + 1}] ${it.name}`, it.kind.toUpperCase(), it.description);
    });
  } else if ((currentSubmenu === 'targets' || currentSubmenu === 'observe_targets') && state.combat) {
    state.combat.enemies.filter((e) => e.status === 'active').forEach((e, idx) => {
      const desc = e.observed
        ? `${e.hp}/${e.maxHp} HP | Attack DR${e.attackDr} | Defence DR${e.defenceDr} | Armor ${e.armorDie ?? 'none'} | ${e.special || e.attackName}`
        : `${e.woundTier} (Unobserved — use Observe to reveal exact stats and gain -2 DR on your next attack).`;
      addCard(`[${idx + 1}] ${e.name}`, e.observed ? 'OBSERVED' : 'UNKNOWN', desc);
    });
  } else if (currentSubmenu === 'omen_arm') {
    addCard('[1] Reduce Damage', '1 OMEN', 'Spend 1 Omen when hit to reduce incoming damage by d6.');
    addCard('[2] Reroll', '1 OMEN', 'Spend 1 Omen to reroll a failed ability test.');
    addCard('[3] Neutralize Crit/Fumble', '1 OMEN', 'Cancel a Defence Fumble or an enemy Critical Hit.');
    addCard('[4] Lower DR by 4', '1 OMEN', 'Lower the DR of your next test by 4.');
  } else if (currentSubmenu === 'move' && state.dungeon) {
    state.dungeon.exits.forEach((ex, idx) => {
      addCard(
        `[${idx + 1}] ${ex.visited ? ex.label : `Unexplored Passage (Room #${ex.roomId + 1})`}`,
        ex.locked ? 'LOCKED' : ex.floorDiff ? `FLOOR ${ex.floor}` : ex.visited ? 'VISITED' : 'NEW',
        `Passage leading from ${state.dungeon.currentRoomLabel} toward ${ex.visited ? ex.label : 'unexplored stone'}.`,
      );
    });
  }

  if (wrap.childElementCount === 0) {
    wrap.append(el('p', 'dim', 'No options available in this category. Press Back or Esc.'));
  }
  els.narrationBody.append(wrap);
}

function renderCenterPane(state) {
  if (creation) {
    renderCreationCenterPane();
    return;
  }

  // Initiative strip in combat
  if (state.mode === 'combat' && state.combat && state.combat.initiativeOrder.length > 0 && !pendingOutcome && !beatQueue) {
    els.initiativeStrip.hidden = false;
    clearEl(els.initiativeStrip);
    els.initiativeStrip.append(el('span', 'dim', `ROUND ${state.combat.round} INITIATIVE:`));
    state.combat.initiativeOrder.forEach((turn) => {
      els.initiativeStrip.append(
        el('span', `init-pill${turn.isActive ? ' active' : ''}`, turn.isActive ? `> ${turn.name}` : turn.name),
      );
    });
  } else {
    els.initiativeStrip.hidden = true;
  }

  clearEl(els.narrationBody);
  clearEl(els.eventsBody);
  els.eventsBody.classList.toggle('rolls-hidden', !showRolls);

  const animTargets = [];
  const beatSuffix = beatQueue && beatQueue.beats.length > 1 ? ` (BEAT ${beatQueue.idx + 1}/${beatQueue.beats.length})` : '';

  // Active step-by-step roll session (when Rolls: On)
  if (rollSession) {
    els.sceneHeader.textContent =
      (rollSession.beatTitle
        ? `${rollSession.beatTitle}${beatSuffix}`
        : rollSession.wasCombatStart
          ? 'AMBUSH / ENCOUNTER — RESOLVING ROLLS'
          : state.mode === 'combat' && state.combat
            ? `VIOLENCE — ROUND ${state.combat.round} | ACTING: ${state.party[state.activePcIndex]?.name ?? 'Party'}`
            : 'RESOLVING FATE');

    for (const para of rollSession.beatParagraphs || []) {
      const p = el('p');
      p.hidden = true;
      els.narrationBody.append(p);
      animTargets.push({ node: p, text: para, isRoll: false });
    }
    for (const ev of rollSession.pre) {
      const row = el('div', `event-line event-${ev.kind}`);
      row.hidden = true;
      els.eventsBody.append(row);
      animTargets.push({ node: row, text: ev.text, isRoll: false });
    }
    if (animTargets.length > 0) {
      runSequenceAnimation(animTargets, () => renderRollPromptBox());
    } else {
      renderRollPromptBox();
    }
    return;
  }

  // CoC Story Beat / Outcome screen pause ("Next")
  if (pendingOutcome) {
    els.sceneHeader.textContent = pendingOutcome.title
      ? `${pendingOutcome.title}${beatSuffix}`
      : pendingOutcome.wasCombatStart
        ? 'AMBUSH / ENCOUNTER BEGINS'
        : state.mode === 'dungeon' && state.dungeon
          ? `${state.dungeon.name} — OUTCOME`
          : `${state.regionName} — OUTCOME`;
    if (pendingOutcome.alreadyRendered) {
      (pendingOutcome.paragraphs || []).forEach((txt) => {
        const p = el('p');
        renderHighlightedInto(p, txt);
        els.narrationBody.append(p);
      });
      if (pendingOutcome.notice) {
        const n = el('div', 'event-line event-notice');
        renderHighlightedInto(n, pendingOutcome.notice);
        els.eventsBody.append(n);
      }
      pendingOutcome.events.forEach((ev) => {
        const row = el('div', `event-line event-${ev.kind}`);
        renderHighlightedInto(row, ev.text);
        els.eventsBody.append(row);
      });
      return;
    }
    (pendingOutcome.paragraphs || []).forEach((txt) => {
      const p = el('p');
      p.hidden = true;
      els.narrationBody.append(p);
      animTargets.push({ node: p, text: txt, isRoll: false });
    });
    if (pendingOutcome.notice) {
      const n = el('div', 'event-line event-notice');
      n.hidden = true;
      els.eventsBody.append(n);
      animTargets.push({ node: n, text: pendingOutcome.notice, isRoll: false });
    }
    pendingOutcome.events.forEach((ev) => {
      const row = el('div', `event-line event-${ev.kind}`);
      row.hidden = true;
      els.eventsBody.append(row);
      animTargets.push({ node: row, text: ev.text, isRoll: ev.kind === 'roll' });
    });
    if (skipNextSceneTypewriter) {
      skipNextSceneTypewriter = false;
      animTargets.forEach((t) => {
        t.node.hidden = false;
        renderHighlightedInto(t.node, t.text);
      });
    } else {
      runSequenceAnimation(animTargets);
    }
    return;
  }

  // Descriptive Submenu Dossier (Skills, Items, Cast, Equip, Targets, Move)
  if (currentSubmenu) {
    renderSubmenuDossier(state);
    return;
  }

  // Ongoing Combat (rolls already settled or Rolls: Off)
  if (state.mode === 'combat' && state.combat) {
    const active = state.party[state.activePcIndex];
    els.sceneHeader.textContent = `VIOLENCE — ROUND ${state.combat.round} | ACTING: ${active?.name ?? 'Party'}`;
    if (lastNotice) {
      const n = el('div', 'event-line event-notice');
      n.hidden = true;
      els.eventsBody.append(n);
      animTargets.push({ node: n, text: lastNotice, isRoll: false });
    }
    if (state.events.length === 0) {
      const p = el('p', 'dim');
      p.hidden = true;
      els.narrationBody.append(p);
      animTargets.push({
        node: p,
        text: 'Steel is drawn. Choose an action below, or click any hostile on the right to view its summary or Observe.',
        isRoll: false,
      });
    } else {
      state.events.forEach((ev) => {
        const row = el('div', `event-line event-${ev.kind}`);
        row.hidden = true;
        els.eventsBody.append(row);
        animTargets.push({ node: row, text: ev.text, isRoll: ev.kind === 'roll' });
      });
    }
    if (skipNextSceneTypewriter) {
      skipNextSceneTypewriter = false;
      animTargets.forEach((t) => {
        t.node.hidden = false;
        renderHighlightedInto(t.node, t.text);
      });
    } else {
      runSequenceAnimation(animTargets);
    }
    return;
  }

  // Standard Scene (Briefing / Overland / Dungeon / Game Over / Title)
  if (!state.hasRun) {
    els.sceneHeader.textContent = 'THE DYING WORLD — AWAITING COMPANY';
  } else if (state.mode === 'game_over') {
    els.sceneHeader.textContent = 'THE END HAS COME';
  } else if (state.mode === 'dungeon' && state.dungeon) {
    const d = state.dungeon;
    const fl = d.floors > 1 ? ` | FLOOR ${d.floor}/${d.floors}` : '';
    const obj = state.contract?.objectiveSecured ? ' | OBJECTIVE SECURED' : '';
    els.sceneHeader.textContent = `${d.name} — ${d.currentRoomLabel}${fl}${obj}`;
  } else {
    els.sceneHeader.textContent = `${state.regionName} — ${state.weather}`;
  }

  const paras =
    state.mode === 'game_over'
      ? [state.gameOverReason || 'All is lost.']
      : state.narrationParagraphs;

  paras.forEach((txt) => {
    const p = el('p');
    p.hidden = true;
    els.narrationBody.append(p);
    animTargets.push({ node: p, text: txt, isRoll: false });
  });

  if (lastNotice) {
    const n = el('div', 'event-line event-notice');
    n.hidden = true;
    els.eventsBody.append(n);
    animTargets.push({ node: n, text: lastNotice, isRoll: false });
  }

  if (skipNextSceneTypewriter) {
    skipNextSceneTypewriter = false;
    animTargets.forEach((t) => {
      t.node.hidden = false;
      renderHighlightedInto(t.node, t.text);
    });
  } else {
    runSequenceAnimation(animTargets);
  }
}

function buildPaginatedChoiceGrid(items, mapItemToBtn, backFn) {
  // Reserve Slot 0 for Roll, Slots 12..14 for Quick Roll PC / Quick Roll Fate / Back (+ Prev/Next on 10..11 if >10 items)
  const perPage = items.length > 10 ? 9 : 11;
  const maxPage = Math.max(0, Math.ceil(items.length / perPage) - 1);
  creation.page = Math.max(0, Math.min(maxPage, creation.page));
  const slice = items.slice(creation.page * perPage, (creation.page + 1) * perPage);

  const slots = new Array(15).fill(null);
  slots[0] = {
    label: 'Roll',
    tooltip: 'Roll randomly on this table using MORK BORG dice.',
    tone: 'accent',
    customClick: () => rollCurrentTableStep(),
  };

  slice.forEach((it, idx) => {
    slots[idx + 1] = mapItemToBtn(it);
  });

  if (items.length > perPage) {
    slots[10] = {
      label: 'Prev Page',
      tooltip: `Previous page (${creation.page + 1}/${maxPage + 1}).`,
      tone: 'muted',
      disabled: creation.page <= 0,
      customClick: () => {
        creation.page = Math.max(0, creation.page - 1);
        renderActionGrid(viewState);
      },
    };
    slots[11] = {
      label: 'Next Page',
      tooltip: `Next page (${creation.page + 1}/${maxPage + 1}).`,
      tone: 'muted',
      disabled: creation.page >= maxPage,
      customClick: () => {
        creation.page = Math.min(maxPage, creation.page + 1);
        renderActionGrid(viewState);
      },
    };
  }

  slots[12] = {
    label: 'Quick Roll PC',
    tooltip: 'Roll all remaining tables for this character and jump to their Bio Summary.',
    tone: 'accent',
    customClick: () => creationQuickRollCurrentPc(),
  };
  slots[13] = {
    label: 'Quick Fate',
    tooltip: 'Roll any remaining traits/party members at random and jump straight into the delve.',
    customClick: () => creationQuickRollFate(),
  };
  slots[14] = {
    label: 'Back',
    tooltip: 'Return to previous step.',
    tone: 'muted',
    customClick: backFn,
  };
  return slots;
}

function buildCreationButtons(state) {
  if (creation.phase === 'size') {
    const btns = [
      {
        label: 'Solo (1)',
        tooltip: 'Play a lone desperate survivor (1 character).',
        tone: 'accent',
        customClick: () => {
          creation.solo = true;
          creation.rolledSizeDie = 0;
          creation.targetCount = 1;
          creation.phase = 'calendar';
          renderAll();
        },
      },
      {
        label: 'Party (d3+1)',
        tooltip: 'Roll d3 + 1 for party size and build each character step-by-step.',
        tone: 'accent',
        customClick: async () => {
          if (busy) return;
          busy = true;
          try {
            const res = await apiPost('/api/chargen/roll-size', {});
            creation.solo = false;
            creation.rolledSizeDie = res.dieRoll;
            creation.targetCount = res.count;
            creation.phase = 'calendar';
            renderAll();
          } finally {
            busy = false;
          }
        },
      },
      {
        label: 'Party of 2',
        tooltip: 'Manually choose a 2-character company.',
        customClick: () => {
          creation.solo = false;
          creation.rolledSizeDie = 1;
          creation.targetCount = 2;
          creation.phase = 'calendar';
          renderAll();
        },
      },
      {
        label: 'Party of 3',
        tooltip: 'Manually choose a 3-character company.',
        customClick: () => {
          creation.solo = false;
          creation.rolledSizeDie = 2;
          creation.targetCount = 3;
          creation.phase = 'calendar';
          renderAll();
        },
      },
      {
        label: 'Party of 4',
        tooltip: 'Manually choose a 4-character company.',
        customClick: () => {
          creation.solo = false;
          creation.rolledSizeDie = 3;
          creation.targetCount = 4;
          creation.phase = 'calendar';
          renderAll();
        },
      },
      {
        label: 'Quick Fate',
        tooltip: 'Roll a full random party on d10 Calendar and jump straight to the briefing.',
        customClick: () => creationQuickRollFate(),
      },
    ];
    if (state.hasSavedRun) {
      btns.push({
        label: 'Resume Save',
        tooltip: 'Resume your last saved delve from disk.',
        customClick: () => resumeSavedRun(),
      });
    }
    if (state.hasRun) {
      btns.push({
        label: 'Cancel',
        tooltip: 'Return to active game.',
        tone: 'muted',
        customClick: () => {
          creation = null;
          renderAll();
        },
      });
    }
    return btns;
  }

  if (creation.phase === 'calendar') {
    const dies = [
      [100, 'Slow decay (~100 days per Misery).'],
      [20, 'Standard bleak campaign cadence (~20 days per Misery).'],
      [10, 'Swift doom (~10 days per Misery — Recommended).'],
      [6, 'Short, brutal run (~6 days per Misery).'],
      [2, 'Imminent apocalypse (1-in-2 chance per dawn).'],
    ];
    const btns = dies.map(([d, tip]) => ({
      label: `d${d}`,
      tooltip: `Calendar of Nechrubel d${d}: ${tip}`,
      tone: d === 10 ? 'accent' : 'default',
      customClick: () => {
        creation.calendarDie = d;
        creation.phase = 'table';
        creation.stepIdx = 0;
        creation.recentRollLine = '';
        renderAll();
      },
    }));
    btns.push({
      label: 'Quick Fate',
      tooltip: 'Use d10 Calendar and randomize all characters immediately.',
      customClick: () => creationQuickRollFate(),
    });
    btns.push({
      label: 'Back',
      tooltip: 'Return to company size selection.',
      tone: 'muted',
      customClick: () => {
        creation.phase = 'size';
        renderAll();
      },
    });
    return btns;
  }

  if (creation.phase === 'table' && chargenTables) {
    const step = getCurrentCreationStepName();
    const d = creation.draft;
    const cls = chargenTables.classes.find((c) => c.id === (d.classId || 'classless')) ?? chargenTables.classes[0];
    const backFn = () => {
      creation.recentRollLine = '';
      creation.page = 0;
      if (creation.stepIdx > 0) {
        creation.stepIdx -= 1;
      } else {
        creation.phase = 'calendar';
      }
      renderAll();
    };

    if (step === 'class') {
      return buildPaginatedChoiceGrid(
        chargenTables.classes,
        (c) => ({
          label: c.name.split(/\s+/).slice(0, 2).join(' '),
          tooltip: `${c.name}: ${c.description}`,
          customClick: () => {
            d.classId = c.id;
            advanceCreationTableStep('');
          },
        }),
        backFn,
      );
    }
    if (step === 'name') {
      return buildPaginatedChoiceGrid(
        chargenTables.names,
        (nm) => ({
          label: nm,
          tooltip: `Name this soul "${nm}".`,
          customClick: () => {
            d.name = nm;
            advanceCreationTableStep('');
          },
        }),
        backFn,
      );
    }
    if (step === 'abilities') {
      const presets = [
        ['Balanced', { strength: 1, agility: 0, presence: 0, toughness: 0 }, '+1 STR, 0 AGI, 0 PRE, 0 TOU'],
        ['Brute', { strength: 2, agility: 0, presence: -1, toughness: 1 }, '+2 STR, 0 AGI, -1 PRE, +1 TOU'],
        ['Agile', { strength: 0, agility: 2, presence: 0, toughness: -1 }, '0 STR, +2 AGI, 0 PRE, -1 TOU'],
        ['Mystic', { strength: -1, agility: 0, presence: 2, toughness: 0 }, '-1 STR, 0 AGI, +2 PRE, 0 TOU'],
        ['Hardy', { strength: 1, agility: -1, presence: 0, toughness: 2 }, '+1 STR, -1 AGI, 0 PRE, +2 TOU'],
      ];
      return buildPaginatedChoiceGrid(
        presets,
        ([lbl, stats, desc]) => ({
          label: lbl,
          tooltip: `${lbl} abilities: ${desc}`,
          customClick: () => {
            d.abilities = stats;
            d.abilityNote = desc;
            advanceCreationTableStep('');
          },
        }),
        backFn,
      );
    }
    if (step === 'hp') {
      const tou = d.abilities?.toughness ?? 0;
      const maxVal = Math.max(1, tou + (cls.hpDie || 8));
      const avgVal = Math.max(1, tou + Math.ceil((cls.hpDie || 8) / 2) + 1);
      const lowVal = Math.max(1, tou + 2);
      return buildPaginatedChoiceGrid(
        [
          [`Max (${maxVal})`, maxVal, `Maximum HP: TOU(${fmtMod(tou)}) + ${cls.hpDie} = ${maxVal} HP`],
          [`Avg (${avgVal})`, avgVal, `Average HP: TOU(${fmtMod(tou)}) + ${avgVal - tou} = ${avgVal} HP`],
          [`Scarred (${lowVal})`, lowVal, `Fragile start: ${lowVal} HP`],
        ],
        ([lbl, val, tip]) => ({
          label: lbl,
          tooltip: tip,
          customClick: () => {
            d.hp = val;
            d.hpNote = `${val} HP (chosen)`;
            advanceCreationTableStep('');
          },
        }),
        backFn,
      );
    }
    if (step === 'weapon') {
      return buildPaginatedChoiceGrid(
        chargenTables.weapons.filter((w) => w.tableRoll && w.tableRoll > 0),
        (w) => ({
          label: w.name.split(/\s+/).slice(0, 2).join(' '),
          tooltip: `${w.name} — Damage ${w.damageDie}${w.ranged ? ' (Ranged)' : ' (Melee)'}${w.twoHanded ? ', Two-Handed' : ''}`,
          customClick: () => {
            d.weaponId = w.id;
            d.weaponName = `${w.name} (${w.damageDie})`;
            advanceCreationTableStep('');
          },
        }),
        backFn,
      );
    }
    if (step === 'armor') {
      return buildPaginatedChoiceGrid(
        chargenTables.armors,
        (a) => ({
          label: `T${a.tier} ${a.name.split(' ')[0]}`,
          tooltip: `${a.name} — Tier ${a.tier} (${a.reductionDie ? `-${a.reductionDie} dmg` : 'no soak'})`,
          customClick: () => {
            d.armorTier = a.tier;
            d.armorName = a.name;
            advanceCreationTableStep('');
          },
        }),
        backFn,
      );
    }
    if (step === 'gear_container') {
      return buildPaginatedChoiceGrid(
        chargenTables.startingContainers,
        (c) => ({
          label: c.name.split(' ')[0],
          tooltip: `${c.name} (+${c.capacityBonus} carry slots)`,
          customClick: () => {
            d.containerRoll = c.rollMin;
            d.containerName = c.name;
            advanceCreationTableStep('');
          },
        }),
        backFn,
      );
    }
    if (step === 'gear_a') {
      return buildPaginatedChoiceGrid(
        chargenTables.startingGearA,
        (g) => ({
          label: g.name.split(/\s+/).slice(0, 2).join(' '),
          tooltip: `${g.name} (${g.kind})`,
          customClick: () => {
            d.gearARoll = g.roll;
            d.gearAName = g.name;
            advanceCreationTableStep('');
          },
        }),
        backFn,
      );
    }
    if (step === 'gear_b') {
      return buildPaginatedChoiceGrid(
        chargenTables.startingGearB,
        (g) => ({
          label: g.name.split(/\s+/).slice(0, 2).join(' '),
          tooltip: `${g.name} (${g.kind})`,
          customClick: () => {
            d.gearBRoll = g.roll;
            d.gearBName = g.name;
            advanceCreationTableStep('');
          },
        }),
        backFn,
      );
    }
    if (step === 'terrible_1' || step === 'terrible_2') {
      const idx = step === 'terrible_1' ? 0 : 1;
      const pool = chargenTables.terribleTraits.filter((t) => idx === 0 || t.roll !== d.terribleRolls[0]);
      return buildPaginatedChoiceGrid(
        pool,
        (t) => ({
          label: `#${t.roll} ${t.text.split(/\s+/)[0]}`,
          tooltip: t.text,
          customClick: () => {
            d.terribleRolls[idx] = t.roll;
            d.terribleTexts[idx] = t.text;
            advanceCreationTableStep('');
          },
        }),
        backFn,
      );
    }
    if (step === 'broken_body') {
      return buildPaginatedChoiceGrid(
        chargenTables.brokenBodies,
        (b) => ({
          label: `#${b.roll} ${b.text.split(/\s+/)[0]}`,
          tooltip: b.text,
          customClick: () => {
            d.brokenBodyRoll = b.roll;
            d.brokenBodyText = b.text;
            advanceCreationTableStep('');
          },
        }),
        backFn,
      );
    }
    if (step === 'bad_habit') {
      return buildPaginatedChoiceGrid(
        chargenTables.badHabits,
        (b) => ({
          label: `#${b.roll} ${b.text.split(/\s+/)[0]}`,
          tooltip: b.text,
          customClick: () => {
            d.badHabitRoll = b.roll;
            d.badHabitText = b.text;
            advanceCreationTableStep('');
          },
        }),
        backFn,
      );
    }
    if (step === 'troubling_tale') {
      return buildPaginatedChoiceGrid(
        chargenTables.troublingTales,
        (t) => ({
          label: `#${t.roll} ${t.text.split(/\s+/)[0]}`,
          tooltip: t.text,
          customClick: () => {
            d.troublingTaleRoll = t.roll;
            d.troublingTaleText = t.text;
            advanceCreationTableStep('');
          },
        }),
        backFn,
      );
    }
    if (step === 'origin') {
      return buildPaginatedChoiceGrid(
        cls.origins,
        (o) => ({
          label: `#${o.rollMin} Origin`,
          tooltip: o.text,
          customClick: () => {
            d.originRoll = o.rollMin;
            d.originText = o.text;
            advanceCreationTableStep('');
          },
        }),
        backFn,
      );
    }
  }

  if (creation.phase === 'reveal') {
    const isLast = creation.members.length + 1 >= creation.targetCount;
    const beats = creation.currentPreview?.bioBeats || [];
    const totalBeats = beats.length > 0 ? beats.length : 1;
    const beatIdx = Math.max(0, Math.min(creation.bioBeatIdx || 0, totalBeats - 1));
    const hasNextBeat = beatIdx < totalBeats - 1;
    const btns = [];

    if (hasNextBeat) {
      btns.push({
        label: 'Next',
        tooltip: `Continue to Story Beat ${beatIdx + 2} of ${totalBeats}: ${beats[beatIdx + 1]?.title || 'Next'}.`,
        tone: 'accent',
        customClick: () => {
          creation.bioBeatIdx = beatIdx + 1;
          renderAll();
          els.prosePane.scrollTop = 0;
        },
      });
    } else {
      btns.push({
        label: isLast ? 'Begin Delve' : 'Accept -> Next',
        tooltip: isLast
          ? 'Finalize your company and face the Blind Seer.'
          : `Confirm ${creation.currentPreview?.name} and proceed to Character #${creation.members.length + 2}.`,
        tone: 'accent',
        customClick: () => creationAcceptCurrentPc(),
      });
    }

    if (beatIdx > 0) {
      btns.push({
        label: 'Prev Beat',
        tooltip: `Re-read Story Beat ${beatIdx} of ${totalBeats}: ${beats[beatIdx - 1]?.title || 'Previous'}.`,
        tone: 'muted',
        customClick: () => {
          creation.bioBeatIdx = beatIdx - 1;
          renderAll();
          els.prosePane.scrollTop = 0;
        },
      });
    }

    if (hasNextBeat) {
      btns.push({
        label: 'Skip Bio',
        tooltip: isLast
          ? `Skip remaining biography beats for ${creation.currentPreview?.name} and begin the delve.`
          : `Skip remaining biography beats and accept ${creation.currentPreview?.name}.`,
        customClick: () => creationAcceptCurrentPc(),
      });
    }

    btns.push(
      {
        label: 'Reroll Bio',
        tooltip: 'Re-roll this character using your selected class.',
        customClick: () => creationQuickRollCurrentPc(),
      },
      {
        label: 'Edit Tables',
        tooltip: 'Step back into table-by-table selection for this character.',
        tone: 'muted',
        customClick: () => {
          creation.phase = 'table';
          creation.stepIdx = 0;
          creation.recentRollLine = '';
          renderAll();
        },
      },
      {
        label: 'Quick Fate',
        tooltip: 'Accept this soul, randomize any remaining members, and begin immediately.',
        customClick: () => creationQuickRollFate(),
      },
    );
    if (state.hasRun) {
      btns.push({
        label: 'Cancel',
        tooltip: 'Abort creation and return to active run.',
        tone: 'muted',
        customClick: () => {
          creation = null;
          renderAll();
        },
      });
    }
    return btns;
  }

  return [];
}

function renderActionGrid(state) {
  clearEl(els.actionGrid);

  let buttons = [];

  if (creation) {
    buttons = buildCreationButtons(state);
  } else if (rollSession && rollSession.queue.length > 0) {
    const nextSeg = rollSession.queue[0];
    buttons = new Array(15).fill(null);
    buttons[0] = {
      label: 'Roll',
      tooltip: `[${nextSeg.label}] "${nextSeg.prompt}" (Hotkey: 1 / Space / Enter)`,
      tone: 'accent',
      customClick: () => advanceRollSession(false),
    };
    buttons[14] = {
      label: 'Skip Rolls',
      tooltip: 'Resolve all remaining queued rolls for this action immediately.',
      tone: 'muted',
      customClick: () => advanceRollSession(true),
    };
  } else if (pendingOutcome) {
    const hasMoreBeats = beatQueue && beatQueue.idx + 1 < beatQueue.beats.length;
    buttons = new Array(15).fill(null);
    buttons[0] = {
      label: 'Next',
      tooltip: hasMoreBeats
        ? `Continue to next beat (${beatQueue.idx + 2}/${beatQueue.beats.length}) (1 / Space / Enter).`
        : 'Continue to the updated scene (1 / Space / Enter).',
      tone: 'accent',
      customClick: () => advanceBeatQueue(false),
    };
    if (hasMoreBeats) {
      buttons[14] = {
        label: 'Skip Beats',
        tooltip: 'Jump straight past remaining narrative/combat beats to the live scene.',
        tone: 'muted',
        customClick: () => advanceBeatQueue(true),
      };
    }
  } else if (!state.hasRun) {
    buttons.push({
      label: 'New Delve',
      tooltip: 'Enter interactive step-by-step character creation.',
      tone: 'accent',
      customClick: () => startCreationFlow(),
    });
    if (state.hasSavedRun) {
      buttons.push({
        label: 'Resume',
        tooltip: 'Resume your saved run from disk.',
        tone: 'default',
        customClick: () => resumeSavedRun(),
      });
    }
  } else if (state.mode === 'game_over') {
    buttons.push({
      label: 'New Delve',
      tooltip: 'Begin a new doomed company.',
      tone: 'accent',
      customClick: () => startCreationFlow(),
    });
    buttons.push({
      label: 'Graveyard',
      tooltip: 'Inspect fallen records from past runs.',
      tone: 'muted',
      customClick: () => openDetailModal('graveyard'),
    });
  } else if (currentSubmenu) {
    buttons = buildSubmenuButtons(state);
    while (buttons.length < 14) buttons.push(null);
    buttons[14] = {
      label: 'Back',
      tooltip: 'Return to primary actions (Esc).',
      tone: 'muted',
      customClick: () => {
        currentSubmenu = null;
        skipNextSceneTypewriter = true;
        renderCenterPane(viewState);
        renderActionGrid(viewState);
        setTooltip('');
      },
    };
  } else {
    buttons = [...state.buttons];
  }

  for (let i = 0; i < 15; i += 1) {
    const b = buttons[i];
    const hk = HOTKEYS[i];
    if (!b) {
      const empty = el('div', 'act-slot-empty');
      empty.append(el('span', 'act-hotkey', hk));
      els.actionGrid.append(empty);
      continue;
    }

    const btn = el('button', `act-btn tone-${b.tone ?? 'default'}`);
    btn.type = 'button';
    btn.disabled = Boolean(b.disabled);
    btn.dataset.slot = String(i);
    btn.title = b.tooltip || b.label;
    btn.append(document.createTextNode(b.label), el('span', 'act-hotkey', hk));

    const tipText = b.tooltip || b.label;
    btn.addEventListener('mouseenter', () => setTooltip(tipText));
    btn.addEventListener('focus', () => setTooltip(tipText));
    btn.addEventListener('mouseleave', () => setTooltip(''));
    btn.addEventListener('click', () => {
      if (b.customClick) {
        b.customClick();
      } else if (b.submenu) {
        currentSubmenu = b.submenu;
        renderCenterPane(viewState);
        renderActionGrid(viewState);
        setTooltip(`Sub-menu: ${b.label}. Review descriptions above, select an option, or press Back / Esc.`);
      } else if (b.action) {
        runAction(b.action);
      }
    });

    els.actionGrid.append(btn);
  }
}

function applyTheme() {
  document.documentElement.dataset.theme = themeMode;
  if (els.btnToggleTheme) {
    els.btnToggleTheme.textContent = themeMode === 'light' ? 'Theme: Light' : 'Theme: Dark';
  }
}

function renderSituationStrip(s) {
  if (!els.situationStrip) return;
  if (creation || !s?.hasRun || !s.situation || s.mode === 'game_over') {
    els.situationStrip.hidden = true;
    return;
  }
  els.situationStrip.hidden = false;
  clearEl(els.situationStrip);
  const items = [
    ['WHERE', s.situation.where],
    ['GOAL', s.situation.goal],
    ['STATUS', s.situation.status],
  ];
  for (const [k, v] of items) {
    const span = el('span', 'sit-item');
    span.append(el('span', 'sit-key', `${k}:`), el('span', 'sit-val', v));
    els.situationStrip.append(span);
  }
}

function renderTopAndSidebarsOnly() {
  if (!viewState) return;
  const currentBeat = beatQueue ? beatQueue.beats[beatQueue.idx] : null;
  const leftState = beatQueue && !beatQueue.vitalsUnlocked ? beatQueue.frozenState : viewState;
  const rightState = beatQueue && currentBeat && !currentBeat.showEnemies ? beatQueue.frozenState : viewState;

  applyTheme();
  els.topLocation.textContent = creation
    ? `Character Creation (PC ${creation.members.length + 1}/${creation.targetCount})`
    : leftState.hasRun
      ? `${leftState.regionName}${leftState.dungeon ? ` / ${leftState.dungeon.name}` : ''} — Day ${leftState.calendar?.day ?? 1}`
      : 'No active delve';
  els.btnMap.disabled = Boolean(creation) || !leftState.dungeon;
  els.btnShop.disabled = Boolean(creation) || !leftState.shop?.available;
  els.btnSave.disabled = Boolean(creation) || !viewState.hasRun || viewState.mode === 'game_over';
  els.btnToggleAnim.textContent = animEnabled ? 'Anim: On' : 'Anim: Off';
  els.btnToggleRolls.textContent = showRolls ? 'Rolls: On' : 'Rolls: Off';

  renderSituationStrip(leftState);
  renderSidebarLeft(leftState);
  renderSidebarRight(rightState);
}

function renderAll() {
  if (!viewState) return;
  renderTopAndSidebarsOnly();
  renderCenterPane(viewState);
  renderActionGrid(viewState);
}

function openEnemyModal(enemy) {
  clearEl(els.detailDialogBody);
  els.detailDialogTitle.textContent = `Hostile — ${enemy.name}`;

  const sec = el('div', 'detail-section');
  sec.append(el('h2', '', enemy.observed ? 'Observed Combat Summary' : 'Rough Impression (Unobserved)'));

  const rows = enemy.observed
    ? [
        ['Status / Condition', `${enemy.status.toUpperCase()} (${enemy.woundTier})`],
        ['Vitality (HP)', `${Math.max(0, enemy.hp ?? 0)} / ${enemy.maxHp ?? '?'}`],
        ['Defense / Attack DR', `Attack DR ${enemy.attackDr} | Defend DR ${enemy.defenceDr}`],
        ['Armor', enemy.armorDie ? `${enemy.armorName} (-${enemy.armorDie})` : 'Unarmored'],
        ['Armament', `${enemy.attackName} (${enemy.damageDie})`],
        ['Behavior & Specials', enemy.special || 'None noted.'],
        ['Bounty', enemy.bounty || 'None'],
      ]
    : [
        ['Condition', enemy.woundTier],
        ['Vitality & DRs', '??? (Observe in combat to gauge exact HP, Armor, and Defense DR)'],
        ['Weapon / Threat', 'Armed and hostile — exact damage die hidden'],
        ['Special Traits', enemy.special],
      ];

  for (const [k, v] of rows) {
    const card = el('div', 'item-card');
    card.append(el('div', 'item-card-title', k), el('div', 'item-card-desc', v));
    sec.append(card);
  }

  if (!enemy.observed && enemy.status === 'active') {
    const acts = el('div', 'item-card-actions');
    const obsBtn = el('button', 'mini-btn mini-btn-accent', 'Observe Enemy (Presence DR10 -> Reveal & -2 DR)');
    obsBtn.type = 'button';
    obsBtn.addEventListener('click', () => runAction({ type: 'command', command: `observe ${enemy.index}` }, true));
    acts.append(obsBtn);
    sec.append(acts);
  } else if (enemy.observedBonus && enemy.status === 'active') {
    const note = el('div', 'item-card');
    note.append(el('div', 'hl-heal', 'Tactical Opening Active: -2 DR on the next strike against this foe!'));
    sec.append(note);
  }

  els.detailDialogBody.append(sec);
  els.detailDialog.showModal();
}

function openDetailModal(kind) {
  if (!viewState) return;
  const s = viewState;
  const pc = creation?.currentPreview ?? s.party[s.activePcIndex] ?? s.party[0];
  clearEl(els.detailDialogBody);

  if (kind === 'character' && pc) {
    els.detailDialogTitle.textContent = `Character — ${pc.name} (${pc.className})`;
    if (Array.isArray(pc.bioBeats) && pc.bioBeats.length > 0) {
      const bioSec = el('div', 'detail-section');
      bioSec.append(el('h2', '', 'Background & Chronicle'));
      const romans = ['I', 'II', 'III'];
      pc.bioBeats.forEach((beat, idx) => {
        const beatCard = el('div', 'item-card');
        beatCard.append(el('div', 'item-card-title', `${romans[idx] || idx + 1}. ${beat.title}`));
        beat.paragraphs.forEach((bp) => {
          const p = el('p', 'item-card-desc');
          renderHighlightedInto(p, bp);
          beatCard.append(p);
        });
        bioSec.append(beatCard);
      });
      els.detailDialogBody.append(bioSec);
    } else if (pc.bioSummary) {
      const bioSec = el('div', 'detail-section');
      bioSec.append(el('h2', '', 'Background & Chronicle'));
      pc.bioSummary.split(/\n+/).filter(Boolean).forEach((bp) => {
        const p = el('p', 'item-card-desc');
        renderHighlightedInto(p, bp);
        bioSec.append(p);
      });
      els.detailDialogBody.append(bioSec);
    }

    const sec1 = el('div', 'detail-section');
    sec1.append(el('h2', '', 'Traits & Vitals'));
    const traitList = [
      ['Origin', pc.traits.origin],
      ['Terrible Traits', pc.traits.terrible.join('; ')],
      ['Broken Body', pc.traits.brokenBody],
      ['Bad Habit', pc.traits.badHabit],
      ['Troubling Tale', pc.traits.troublingTale],
      ['Silver / Pack', `${pc.silver}s | ${pc.containerName} (${pc.carryingCount}/${pc.carryingCapacity}) | Food ${pc.foodDays}d, Water ${pc.waterDays}d`],
    ];
    for (const [k, v] of traitList) {
      const card = el('div', 'item-card');
      card.append(el('div', 'item-card-title', k), el('div', 'item-card-desc', v));
      sec1.append(card);
    }
    els.detailDialogBody.append(sec1);

    if (pc.notes.length > 0) {
      const secN = el('div', 'detail-section');
      secN.append(el('h2', '', 'Scars, Curses & Notes'));
      pc.notes.forEach((n) => secN.append(el('div', 'item-card-desc', `- ${n}`)));
      els.detailDialogBody.append(secN);
    }

    if (s.followers.length > 0) {
      const secF = el('div', 'detail-section');
      secF.append(el('h2', '', 'Outcast Followers'));
      s.followers.forEach((f) => {
        const card = el('div', 'item-card');
        card.append(
          el('div', 'item-card-title', `${f.name} (${f.hp}/${f.maxHp} HP | Morale ${f.morale} | ${f.status})`),
          el('div', 'item-card-desc', `Weapon: ${f.weaponName} | Armor: ${f.armorName} | ${f.specialty}`),
        );
        secF.append(card);
      });
      els.detailDialogBody.append(secF);
    }

    if (s.chronicle.length > 0) {
      const secC = el('div', 'detail-section');
      secC.append(el('h2', '', 'Recent Chronicle'));
      s.chronicle.slice(-10).reverse().forEach((line) => secC.append(el('div', 'item-card-desc', `- ${line}`)));
      els.detailDialogBody.append(secC);
    }
  } else if (kind === 'equipment' && pc) {
    els.detailDialogTitle.textContent = `Equipment & Pack — ${pc.name} (${pc.silver}s)`;
    const equipped = el('div', 'detail-section');
    equipped.append(el('h2', '', 'Equipped'));
    const eqGrid = el('div', 'detail-grid');
    const wCard = el('div', 'item-card');
    wCard.append(
      el('div', 'item-card-title', `Weapon: ${pc.weapon.name}`),
      el('div', 'item-card-desc', `Damage: ${pc.weapon.damageDie}${pc.weapon.ranged ? ` | Ranged (Ammo: ${pc.weapon.ammo})` : ' | Melee'}${pc.weapon.twoHanded ? ' | Two-Handed' : ''}`),
    );
    const aCard = el('div', 'item-card');
    aCard.append(
      el('div', 'item-card-title', `Armor: ${pc.armor.name}`),
      el('div', 'item-card-desc', `Tier ${pc.armor.tier}/${pc.armor.maxTier} (${pc.armor.soakDie ? `-${pc.armor.soakDie} damage` : 'no soak'}) | ${pc.armor.drPenalty}${pc.armor.hasShield ? ' | Shield equipped (-1 dmg or shatter)' : ''}`),
    );
    eqGrid.append(wCard, aCard);
    equipped.append(eqGrid);
    els.detailDialogBody.append(equipped);

    const invSec = el('div', 'detail-section');
    invSec.append(el('h2', '', `Inventory (${pc.carryingCount}/${pc.carryingCapacity} slots)`));
    if (pc.inventory.length === 0) {
      invSec.append(el('p', 'dim', 'Pack is empty.'));
    } else if (!creation) {
      const allies = s.party.filter((m) => m.status === 'alive' && m.index !== pc.index);
      pc.inventory.forEach((it) => {
        const card = el('div', 'item-card');
        const head = el('div', 'item-card-head');
        head.append(
          el('span', 'item-card-title', `${it.name}${it.uses ? ` (${it.uses} uses)` : ''}`),
          el('span', 'dim', `${it.kind}${it.sellValue > 0 ? ` | sells ${it.sellValue}s` : ''}`),
        );
        card.append(head, el('div', 'item-card-desc', it.description));

        const acts = el('div', 'item-card-actions');
        if (it.canUse) {
          const b = el('button', 'mini-btn', 'Use');
          b.type = 'button';
          b.addEventListener('click', () => runAction({ type: 'command', command: `use ${it.index}` }, true));
          acts.append(b);
          if (it.kind === 'medicine') {
            allies.forEach((ally) => {
              const ba = el('button', 'mini-btn', `Use on ${ally.name}`);
              ba.type = 'button';
              ba.addEventListener('click', () => runAction({ type: 'command', command: `use ${it.index} ${ally.index + 1}` }, true));
              acts.append(ba);
            });
          }
        }
        if (it.isScroll && it.scrollIndex) {
          const b = el('button', 'mini-btn', 'Cast');
          b.type = 'button';
          b.addEventListener('click', () => runAction({ type: 'command', command: `cast ${it.scrollIndex}` }, true));
          acts.append(b);
        }
        if (it.canEquip) {
          const b = el('button', 'mini-btn', 'Equip');
          b.type = 'button';
          b.addEventListener('click', () => runAction({ type: 'command', command: `equip ${it.index}` }, true));
          acts.append(b);
        }
        if (s.mode !== 'combat') {
          allies.forEach((ally) => {
            const bg = el('button', 'mini-btn', `Give -> ${ally.name}`);
            bg.type = 'button';
            bg.addEventListener('click', () => runAction({ type: 'command', command: `give ${it.index} ${ally.index + 1}` }, true));
            acts.append(bg);
          });
          const bd = el('button', 'mini-btn', 'Drop');
          bd.type = 'button';
          bd.addEventListener('click', () => runAction({ type: 'command', command: `drop ${it.index}` }, true));
          acts.append(bd);
        }
        card.append(acts);
        invSec.append(card);
      });
    }
    els.detailDialogBody.append(invSec);
  } else if (kind === 'skills' && pc) {
    els.detailDialogTitle.textContent = `Skills & Powers — ${pc.name}`;
    const featSec = el('div', 'detail-section');
    featSec.append(el('h2', '', 'Class Features & Specialties'));
    if (pc.features.length === 0) {
      featSec.append(el('p', 'dim', 'No class specialties (Classless Scvm rely on steel, scrolls, and grit).'));
    } else {
      pc.features.forEach((f) => {
        const card = el('div', 'item-card');
        card.append(el('div', 'item-card-title', f.name), el('div', 'item-card-desc', f.description));
        featSec.append(card);
      });
      if (!creation) {
        const actBtn = el('button', 'mini-btn mini-btn-accent', 'Activate Class Feature');
        actBtn.type = 'button';
        actBtn.addEventListener('click', () => runAction({ type: 'command', command: 'feature' }, true));
        featSec.append(actBtn);
      }
    }
    els.detailDialogBody.append(featSec);

    const scSec = el('div', 'detail-section');
    scSec.append(el('h2', '', `Carried Scrolls (Powers left today: ${pc.powersRemaining}/${pc.powersMaxToday})`));
    if (pc.scrolls.length === 0) {
      scSec.append(el('p', 'dim', 'No scrolls carried.'));
    } else {
      pc.scrolls.forEach((sc) => {
        const card = el('div', 'item-card');
        card.append(el('div', 'item-card-title', `${sc.name} (${sc.kind})`), el('div', 'item-card-desc', sc.description));
        if (!creation) {
          const acts = el('div', 'item-card-actions');
          const b = el('button', 'mini-btn', 'Cast Scroll');
          b.type = 'button';
          b.addEventListener('click', () => runAction({ type: 'command', command: `cast ${sc.scrollIndex}` }, true));
          acts.append(b);
          card.append(acts);
        }
        scSec.append(card);
      });
    }
    els.detailDialogBody.append(scSec);
  } else if (kind === 'map' && s.dungeon) {
    els.detailDialogTitle.textContent = `Dungeon Map — ${s.dungeon.name}`;
    els.detailDialogBody.append(el('pre', 'map-pre', s.dungeon.mapText));
  } else if (kind === 'shop' && pc) {
    els.detailDialogTitle.textContent = `Quartermaster — ${pc.name} (${pc.silver}s)`;
    if (!s.shop.available) {
      els.detailDialogBody.append(el('p', 'dim', 'The Quartermaster is only available while on the surface.'));
    } else {
      const sellSec = el('div', 'detail-section');
      sellSec.append(el('h2', '', 'Sell Trophies & Gear'));
      const sellAllBtn = el('button', 'mini-btn', 'Sell All Treasures & Trophies');
      sellAllBtn.type = 'button';
      sellAllBtn.addEventListener('click', () => runAction({ type: 'command', command: 'sell all' }, true));
      sellSec.append(sellAllBtn);
      els.detailDialogBody.append(sellSec);

      const buySec = el('div', 'detail-section');
      buySec.append(el('h2', '', `Goods & Services${s.shop.inflationStacks > 0 ? ` (Inflation +${s.shop.inflationStacks * 50}%)` : ''}`));
      s.shop.entries.forEach((entry) => {
        const card = el('div', 'item-card');
        const head = el('div', 'item-card-head');
        head.append(el('span', 'item-card-title', entry.label), el('span', 'hl-silver', `${entry.cost}s`));
        const acts = el('div', 'item-card-actions');
        const b = el('button', 'mini-btn', entry.id === 'repair' ? 'Repair' : `Buy (${entry.cost}s)`);
        b.type = 'button';
        b.disabled = !entry.canAfford;
        b.addEventListener('click', () =>
          runAction({ type: 'command', command: entry.id === 'repair' ? 'repair' : `buy ${entry.num}` }, true),
        );
        acts.append(b);
        card.append(head, acts);
        buySec.append(card);
      });
      els.detailDialogBody.append(buySec);
    }
  } else if (kind === 'calendar' && s.calendar) {
    els.detailDialogTitle.textContent = `Calendar of Nechrubel — Day ${s.calendar.day} (d${s.calendar.die})`;
    const mSec = el('div', 'detail-section');
    mSec.append(el('h2', '', `Triggered Miseries (${s.calendar.triggeredCount}/7)`));
    if (s.calendar.miseries.length === 0) {
      mSec.append(el('p', 'dim', 'No Miseries have fallen yet.'));
    } else {
      s.calendar.miseries.forEach((m) => {
        const card = el('div', 'item-card');
        card.append(el('div', 'item-card-title', `Psalm ${m.code}`), el('div', 'item-card-desc', m.text));
        mSec.append(card);
      });
    }
    els.detailDialogBody.append(mSec);

    if (s.calendar.activeRuleSummaries.length > 0) {
      const rSec = el('div', 'detail-section');
      rSec.append(el('h2', '', 'Active World Modifiers'));
      s.calendar.activeRuleSummaries.forEach((sum) => rSec.append(el('div', 'item-card-desc', `- ${sum}`)));
      els.detailDialogBody.append(rSec);
    }
  } else if (kind === 'graveyard') {
    const g = s.graveyard;
    els.detailDialogTitle.textContent = `Graveyard — Runs: ${g.runsPlayed} | Apocalypses: ${g.apocalypses} | Best Day: ${g.bestDayReached}`;
    if (g.history.length === 0) {
      els.detailDialogBody.append(el('p', 'dim', 'No completed or abandoned runs recorded yet.'));
    } else {
      g.history.forEach((h) => {
        const card = el('div', 'item-card');
        card.append(
          el('div', 'item-card-title', `[${h.date.slice(0, 10)}] ${h.outcome.toUpperCase()} — Day ${h.dayReached}, ${h.miseriesTriggered}/7 Miseries`),
          el('div', 'item-card-desc', `Survivors: ${h.survivors.join(', ') || 'None'} | Fallen: ${h.fallen.join(', ') || 'None'}`),
        );
        els.detailDialogBody.append(card);
      });
    }
  }

  els.detailDialog.showModal();
}

// Fallback light-dismiss for browsers without native <dialog closedby="any">
if (!('closedBy' in HTMLDialogElement.prototype)) {
  const outside = (e, dialog) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => {
      pressedOutside = outside(e, dialog);
    });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && outside(e, dialog)) dialog.close();
    });
  }
}

document.querySelectorAll('[data-modal]').forEach((btn) => {
  btn.addEventListener('click', () => openDetailModal(btn.dataset.modal));
});

els.btnToggleTheme.addEventListener('click', () => {
  themeMode = themeMode === 'light' ? 'dark' : 'light';
  localStorage.setItem('mb_theme', themeMode);
  applyTheme();
});

els.btnToggleAnim.addEventListener('click', () => {
  animEnabled = !animEnabled;
  localStorage.setItem('mb_anim_enabled', String(animEnabled));
  if (!animEnabled) skipCurrentAnimation();
  renderAll();
});

els.btnToggleRolls.addEventListener('click', () => {
  showRolls = !showRolls;
  localStorage.setItem('mb_show_rolls', String(showRolls));
  if (!showRolls && rollSession) {
    advanceRollSession(true);
    return;
  }
  renderAll();
});

els.btnSave.addEventListener('click', () => runAction({ type: 'save' }));
els.btnNewRun.addEventListener('click', () => startCreationFlow());
els.prosePane.addEventListener('click', () => skipCurrentAnimation());

// CoC2 keyboard hotkeys (1-5, q-t, a-g), Space/Enter animation skip or Roll/Next, Esc submenu back
document.addEventListener('keydown', (e) => {
  if (els.detailDialog.open) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

  if ((e.key === ' ' || e.key === 'Enter') && skipCurrentAnimation()) {
    e.preventDefault();
    return;
  }

  if ((e.key === ' ' || e.key === 'Enter') && ((rollSession && rollSession.queue.length > 0) || pendingOutcome)) {
    e.preventDefault();
    const slot0 = els.actionGrid.querySelector('button[data-slot="0"]');
    slot0?.click();
    return;
  }

  if (e.key === 'Escape' && currentSubmenu) {
    e.preventDefault();
    currentSubmenu = null;
    skipNextSceneTypewriter = true;
    renderCenterPane(viewState);
    renderActionGrid(viewState);
    setTooltip('');
    return;
  }

  const key = e.key.toLowerCase();
  const idx = HOTKEYS.indexOf(key);
  if (idx >= 0) {
    const btn = els.actionGrid.querySelector(`button[data-slot="${idx}"]`);
    if (btn && !btn.disabled) {
      e.preventDefault();
      btn.click();
    }
  }
});

async function boot() {
  applyTheme();
  const [data, tables] = await Promise.all([apiGet('/api/state'), apiGet('/api/chargen/tables')]);
  viewState = data.state;
  chargenTables = tables;
  if (!viewState.hasRun) {
    startCreationFlow();
  } else {
    renderAll();
  }
}

boot();
