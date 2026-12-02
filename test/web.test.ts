import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { startCombat, resolveCombatObserve } from '../src/combat.ts';
import { loadWorldDatabase } from '../src/db/loader.ts';
import { processPlayerInput } from '../src/engine.ts';
import { createInitialGameState } from '../src/rules/chargen.ts';
import { startWebServer } from '../src/web/server.ts';
import { buildActionBeats, capturePreActionSnapshot } from '../src/web/beats.ts';
import { buildWebViewState, type WebCharacterView, type WebViewState } from '../src/web/state_view.ts';
import type { Character } from '../src/types.ts';

test('CoC-Terminal Web UI server serves ANSI assets, per-PC chargen APIs, and drives a full run', async () => {
  const tempSaveDir = mkdtempSync(join(tmpdir(), 'mb-web-test-'));
  const handle = await startWebServer(0, tempSaveDir);
  try {
    // 1. Static assets
    const htmlRes = await fetch(`${handle.url}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes('id="actionGrid"'));
    assert.ok(html.includes('id="situationStrip"'));
    assert.ok(html.includes('id="btnToggleAnim"'));
    assert.ok(html.includes('id="btnToggleTheme"'));
    assert.ok(html.includes('id="detailDialog"'));

    const cssRes = await fetch(`${handle.url}/app.css`);
    assert.equal(cssRes.status, 200);
    const css = await cssRes.text();
    assert.ok(css.includes('--bg: #080808'));
    assert.ok(css.includes("data-theme='light'"));
    assert.ok(css.includes('.ascii-dice-stage'));
    assert.ok(css.includes('Consolas'));

    const jsRes = await fetch(`${handle.url}/app.js`);
    assert.equal(jsRes.status, 200);
    const js = await jsRes.text();
    assert.ok(js.includes('startCreationFlow'));
    assert.ok(js.includes('openEnemyModal'));
    assert.ok(js.includes('renderAsciiDiceArt'));
    assert.ok(js.includes('renderTopAndSidebarsOnly'));
    assert.ok(js.includes('bioBeatIdx'));
    assert.ok(js.includes('Skip Bio'));
    assert.ok(js.includes('beatQueue'));
    assert.ok(js.includes('renderSubmenuDossier'));
    assert.ok(js.includes('Skip Beats'));

    // 2. Initial empty state & chargen tables + rollPrompts
    const emptyJson = (await (await fetch(`${handle.url}/api/state`)).json()) as { state: WebViewState };
    assert.equal(emptyJson.state.hasRun, false);
    assert.equal(emptyJson.state.mode, 'title');
    assert.ok(emptyJson.state.classes.length >= 7);

    const tablesRes = (await (await fetch(`${handle.url}/api/chargen/tables`)).json()) as {
      classes: unknown[];
      names: string[];
      weapons: unknown[];
      armors: unknown[];
      terribleTraits: unknown[];
      brokenBodies: unknown[];
      badHabits: unknown[];
      troublingTales: unknown[];
      rollPrompts: string[];
    };
    assert.equal(tablesRes.names.length, 48);
    assert.equal(tablesRes.terribleTraits.length, 20);
    assert.equal(tablesRes.brokenBodies.length, 20);
    assert.equal(tablesRes.badHabits.length, 20);
    assert.equal(tablesRes.troublingTales.length, 20);
    assert.ok(tablesRes.rollPrompts.length >= 100);

    // 3. Per-PC interactive chargen APIs (roll-size, build-pc manual selection, roll-pc, finalize)
    const builtRes = (await (
      await fetch(`${handle.url}/api/chargen/build-pc`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          index: 1,
          seed: 555,
          choices: {
            classId: 'fanged_deserter',
            name: 'Vorn',
            abilityPreset: 'brute',
            hp: 11,
            weaponId: 'sword',
            armorTier: 1,
            brokenBodyRoll: 3,
          },
        }),
      })
    ).json()) as { member: Character; preview: WebCharacterView };
    assert.equal(builtRes.member.name, 'Vorn');
    assert.equal(builtRes.member.maxHp, 11);
    assert.equal(builtRes.member.abilities.strength, 2);
    assert.ok(
      builtRes.member.weapon.id === 'sword' ||
        builtRes.member.inventory.some((it) => it.name.includes('Sword')),
    );
    assert.equal(builtRes.member.armorTier, 1);
    assert.equal(builtRes.member.bioBeats?.length, 3);
    assert.ok(builtRes.member.bioBeats?.every((b) => b.paragraphs.length === 3));
    assert.ok(builtRes.member.bioSummary && builtRes.member.bioSummary.split(/\n\n/).length === 9);

    const sizeRes = (await (
      await fetch(`${handle.url}/api/chargen/roll-size`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seed: 123 }),
      })
    ).json()) as { dieRoll: number; count: number };
    assert.ok(sizeRes.dieRoll >= 1 && sizeRes.dieRoll <= 3);
    assert.equal(sizeRes.count, sizeRes.dieRoll + 1);

    const pc1Res = (await (
      await fetch(`${handle.url}/api/chargen/roll-pc`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ classId: 'occult_herbmaster', index: 1, seed: 777 }),
      })
    ).json()) as { member: Character; preview: WebCharacterView };
    assert.equal(pc1Res.member.bioBeats?.length, 3);
    assert.equal(pc1Res.preview.bioBeats.length, 3);
    assert.ok(pc1Res.preview.bioBeats.every((b) => b.paragraphs.length === 3));
    assert.ok(pc1Res.member.bioSummary && pc1Res.member.bioSummary.split(/\n\n/).length === 9);
    assert.ok(pc1Res.preview.bioSummary.length > 200);
    assert.ok(pc1Res.preview.features.length > 0 && pc1Res.preview.features[0].description.length > 10);

    const pc2Res = (await (
      await fetch(`${handle.url}/api/chargen/roll-pc`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ classId: 'fanged_deserter', index: 2, seed: 888 }),
      })
    ).json()) as { member: Character; preview: WebCharacterView };

    const finRes = (await (
      await fetch(`${handle.url}/api/chargen/finalize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          members: [pc1Res.member, pc2Res.member],
          solo: false,
          rolledSizeDie: 1,
          calendarDie: 10,
          seed: 7777,
        }),
      })
    ).json()) as { state: WebViewState };
    assert.equal(finRes.state.hasRun, true);
    assert.equal(finRes.state.phase, 'briefing');
    assert.equal(finRes.state.party.length, 2);
    assert.ok(finRes.state.narrationParagraphs.length >= 2);
    assert.ok(!finRes.state.narrationParagraphs.join(' ').includes('(p. 36)'));
    assert.ok(finRes.state.buttons.some((b) => b.label === 'Depart'));
    assert.ok(finRes.state.shop.available && finRes.state.shop.entries.length >= 15);

    // 4. Depart into overland travel -> March to dungeon
    const departBtn = finRes.state.buttons.find((b) => b.label === 'Depart')!;
    const travelRes = (await (
      await fetch(`${handle.url}/api/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(departBtn.action),
      })
    ).json()) as { state: WebViewState };
    assert.equal(travelRes.state.phase, 'travel');
    assert.ok(travelRes.state.buttons.some((b) => b.label === 'Investigate'));
    assert.ok(travelRes.state.buttons.some((b) => b.label === 'March'));

    let cur = travelRes.state;
    let guard = 0;
    while (cur.mode === 'exploration' && guard < 10) {
      guard += 1;
      const march = cur.buttons.find((b) => b.label === 'March');
      if (!march) break;
      cur = (
        (await (
          await fetch(`${handle.url}/api/action`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(march.action),
          })
        ).json()) as { state: WebViewState }
      ).state;
    }

    assert.ok(cur.mode === 'dungeon' || cur.mode === 'combat', `Expected dungeon or combat, got ${cur.mode}`);

    // 5. Save & Resume roundtrip
    const saveRes = (await (
      await fetch(`${handle.url}/api/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'save' }),
      })
    ).json()) as { state: WebViewState; notice: string };
    assert.equal(saveRes.notice, 'Run saved.');

    const resumeRes = (await (
      await fetch(`${handle.url}/api/resume`, { method: 'POST', body: '{}' })
    ).json()) as { state: WebViewState };
    assert.equal(resumeRes.state.hasRun, true);
    assert.equal(resumeRes.state.party.length, 2);
  } finally {
    await handle.close();
    rmSync(tempSaveDir, { recursive: true, force: true });
  }
});

test('Enemy summary masks vitals until combat Observe reveals stats and grants -2 DR opening', () => {
  const world = loadWorldDatabase();
  const state = createInitialGameState(world, { seed: 303, solo: true, classChoices: ['esoteric_hermit'] });
  state.party.members[0].abilities.presence = 4;
  state.party.members[0].hp = 20;
  state.party.members[0].maxHp = 20;

  const combat = startCombat(state, world, ['crooked_guard'], false);
  const maskedView = buildWebViewState(state, world, false);
  assert.ok(maskedView.combat);
  const enemyBefore = maskedView.combat.enemies[0];
  assert.equal(enemyBefore.observed, false);
  assert.equal(enemyBefore.hp, null);
  assert.equal(enemyBefore.attackDr, null);
  assert.equal(enemyBefore.woundTier, 'Unscathed');
  assert.ok(maskedView.buttons.some((b) => b.label === 'Observe'));

  // Observe command reveals stats cleanly
  const obsLogs = resolveCombatObserve(state, 0, 0);
  assert.ok(obsLogs[0].startsWith('[Roll]'));
  assert.equal(combat.enemies[0].observed, true);
  assert.equal(combat.enemies[0].observedBonus, true);

  const revealedView = buildWebViewState(state, world, false);
  const enemyAfter = revealedView.combat!.enemies[0];
  assert.equal(enemyAfter.observed, true);
  assert.equal(enemyAfter.hp, combat.enemies[0].hp);
  assert.equal(enemyAfter.attackDr, combat.enemies[0].attackDr);
  assert.equal(enemyAfter.observedBonus, true);

  // Also works via processPlayerInput('observe 1')
  combat.enemies[0].observed = false;
  combat.enemies[0].observedBonus = false;
  processPlayerInput(state, world, 'observe 1', true);
  assert.equal(combat.enemies[0].observed, true);
});

test('Skills opens submenu, situation strip is populated, and combat/room actions split into paced beats', () => {
  const world = loadWorldDatabase();
  const state = createInitialGameState(world, { seed: 404, solo: true, classChoices: ['esoteric_hermit'] });
  state.party.members[0].hp = 20;
  state.party.members[0].maxHp = 20;

  // Situation strip populated on exploration & Skills opens submenu
  const expView = buildWebViewState(state, world, false);
  assert.ok(expView.situation && expView.situation.where.length > 0 && expView.situation.goal.length > 0);
  const expSkillsBtn = expView.buttons.find((b) => b.label === 'Skills');
  assert.ok(expSkillsBtn && expSkillsBtn.submenu === 'skills' && !expSkillsBtn.action);

  // Combat Skills button opens submenu instead of firing immediately
  startCombat(state, world, ['crooked_guard', 'goblin'], false);
  const combatView = buildWebViewState(state, world, false);
  const combatSkillsBtn = combatView.buttons.find((b) => b.label === 'Skills');
  assert.ok(combatSkillsBtn && combatSkillsBtn.submenu === 'skills' && !combatSkillsBtn.action);

  // Beat splitter separates player action, companions, and enemy turns into discrete beats
  const pre = capturePreActionSnapshot(state);
  state.lastEvents = [
    'Vagal summons temporary unclean scroll: Te-le-kin-esis (turns to ash at sunrise).',
    "Vagal's monkeys swarm Crooked Guard #1 for 3 bite/scratch dmg!",
    'Crooked Guard #1 collapses under feral monkeys!',
    '[Roll] Vagal Defend vs Goblin #2: d20(4) + 0 = 4 vs DR12 -> FAIL',
    'Goblin #2 strikes Vagal for 4 dmg!',
  ];
  const beats = buildActionBeats(pre, state, world, 'feature', null);
  assert.equal(beats.length, 3);
  assert.equal(beats[0].kind, 'player_action');
  assert.equal(beats[0].revealVitals, false);
  assert.equal(beats[1].kind, 'companion');
  assert.equal(beats[1].revealVitals, false);
  assert.equal(beats[2].kind, 'enemy_turn');
  assert.equal(beats[2].revealVitals, true);
});
