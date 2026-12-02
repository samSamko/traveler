import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CalendarDie, Character, ClassId, GameState } from '../types.ts';
import { loadWorldDatabase, type WorldDatabase } from '../db/loader.ts';
import { initializeOpeningScene, processPlayerInput } from '../engine.ts';
import { rollDie } from '../dice.ts';
import {
  buildCharacterFromChoices,
  createGameStateFromMembers,
  createInitialGameState,
  generateCharacter,
  rollPartySize,
  type CustomCharacterChoices,
} from '../rules/chargen.ts';
import { DEFAULT_SAVE_DIR, loadGame, recordRunCompletion, saveGame } from '../save.ts';
import { buildActionBeats, capturePreActionSnapshot } from './beats.ts';
import {
  buildEmptyWebViewState,
  buildWebViewState,
  toWebCharacterView,
  type WebActionPayload,
} from './state_view.ts';

function loadAllRollPrompts(): string[] {
  try {
    const raw = readFileSync(join(process.cwd(), 'data', 'roll_prompts.json'), 'utf8');
    const parsed = JSON.parse(raw) as { prompts?: string[] };
    if (Array.isArray(parsed.prompts) && parsed.prompts.length > 0) return parsed.prompts;
  } catch {
    // Fallback
  }
  return ['The dice rattle like teeth in a skull...'];
}

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(__dirname, 'public');

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > 64 * 1024) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>);
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

export interface WebServerHandle {
  server: Server;
  port: number;
  url: string;
  close: () => Promise<void>;
}

export function createWebAppServer(options?: {
  saveDir?: string;
  world?: WorldDatabase;
}): { server: Server; getState: () => GameState | null } {
  const world = options?.world ?? loadWorldDatabase();
  const saveDir = options?.saveDir ?? DEFAULT_SAVE_DIR;
  let activeState: GameState | null = loadGame(saveDir);

  const hasSavedRun = (): boolean => loadGame(saveDir) !== null;

  const currentView = () =>
    activeState
      ? buildWebViewState(activeState, world, hasSavedRun())
      : buildEmptyWebViewState(world, hasSavedRun());

  const server = createServer(async (req, res) => {
    const urlPath = (req.url ?? '/').split('?')[0];
    const method = req.method ?? 'GET';

    try {
      if (method === 'GET' && urlPath === '/api/state') {
        sendJson(res, 200, { state: currentView() });
        return;
      }

      if (method === 'GET' && urlPath === '/api/chargen/tables') {
        sendJson(res, 200, {
          classes: [
            {
              id: 'classless',
              name: 'Classless Scvm',
              description: 'Unbound wretch: 4d6-drop-lowest on 2 random abilities, d8 HP, d10 weapon, d4 armor.',
              weaponDie: 10,
              armorDie: 4,
              hpDie: 8,
              originsTitle: 'Origin',
              origins: [{ rollMin: 1, rollMax: 1, text: 'Drifter of the Dying World' }],
            },
            ...world.classes.map((c) => ({
              id: c.id,
              name: c.name,
              description: c.description,
              weaponDie: c.weaponDie,
              armorDie: c.armorDie,
              hpDie: c.hpDie,
              originsTitle: c.originsTitle,
              origins: c.origins,
            })),
          ],
          names: world.names.map((n) => n.name),
          weapons: world.weapons.filter((w) => w.id !== 'unarmed'),
          armors: world.armors,
          startingContainers: world.startingContainers,
          startingGearA: world.startingGearA,
          startingGearB: world.startingGearB,
          terribleTraits: world.terribleTraits,
          brokenBodies: world.brokenBodies,
          badHabits: world.badHabits,
          troublingTales: world.troublingTales,
          rollPrompts: loadAllRollPrompts(),
        });
        return;
      }

      if (method === 'POST' && urlPath === '/api/new-run') {
        const body = await readJsonBody(req);
        const solo = Boolean(body.solo);
        const rawClass = typeof body.classId === 'string' ? body.classId : 'random';
        const validClasses = new Set<string>([
          'classless',
          'fanged_deserter',
          'gutterborn_scum',
          'esoteric_hermit',
          'wretched_royalty',
          'heretical_priest',
          'occult_herbmaster',
        ]);
        const classChoices: ClassId[] | undefined = validClasses.has(rawClass)
          ? [rawClass as ClassId]
          : undefined;
        const validDies = new Set<number>([100, 20, 10, 6, 2]);
        const calendarDie: CalendarDie =
          typeof body.calendarDie === 'number' && validDies.has(body.calendarDie)
            ? (body.calendarDie as CalendarDie)
            : 10;
        const seed =
          typeof body.seed === 'number' && Number.isFinite(body.seed)
            ? Math.floor(body.seed)
            : undefined;

        activeState = createInitialGameState(world, { solo, classChoices, calendarDie, seed });
        initializeOpeningScene(activeState, world);
        saveGame(activeState, saveDir);
        sendJson(res, 200, { state: currentView(), notice: 'New delve begun.' });
        return;
      }

      if (method === 'POST' && urlPath === '/api/chargen/roll-size') {
        const body = await readJsonBody(req);
        const seed =
          typeof body.seed === 'number' && Number.isFinite(body.seed)
            ? Math.floor(body.seed)
            : Date.now();
        const rng = { rngState: seed >>> 0 };
        const rolled = rollPartySize(rng);
        sendJson(res, 200, rolled);
        return;
      }

      if (method === 'POST' && urlPath === '/api/chargen/roll-pc') {
        const body = await readJsonBody(req);
        const rawClass = typeof body.classId === 'string' ? body.classId : 'random';
        const validClasses: ClassId[] = [
          'classless',
          'fanged_deserter',
          'gutterborn_scum',
          'esoteric_hermit',
          'wretched_royalty',
          'heretical_priest',
          'occult_herbmaster',
        ];
        const index =
          typeof body.index === 'number' && Number.isFinite(body.index)
            ? Math.max(1, Math.floor(body.index))
            : 1;
        const seed =
          typeof body.seed === 'number' && Number.isFinite(body.seed)
            ? Math.floor(body.seed)
            : Date.now() + index * 97;
        const rng = { rngState: seed >>> 0 };
        const classId: ClassId = validClasses.includes(rawClass as ClassId)
          ? (rawClass as ClassId)
          : validClasses[rollDie(validClasses.length, rng) - 1];
        const customName = typeof body.customName === 'string' ? body.customName : undefined;
        const pc = generateCharacter(world, classId, rng, index, { customName });
        sendJson(res, 200, {
          member: pc,
          preview: toWebCharacterView(pc, index - 1, world, null),
        });
        return;
      }

      if (method === 'POST' && urlPath === '/api/chargen/build-pc') {
        const body = await readJsonBody(req);
        const index =
          typeof body.index === 'number' && Number.isFinite(body.index)
            ? Math.max(1, Math.floor(body.index))
            : 1;
        const seed =
          typeof body.seed === 'number' && Number.isFinite(body.seed)
            ? Math.floor(body.seed)
            : Date.now() + index * 131;
        const rng = { rngState: seed >>> 0 };
        const choices = (body.choices ?? {}) as CustomCharacterChoices;
        const pc = buildCharacterFromChoices(world, index, choices, rng);
        sendJson(res, 200, {
          member: pc,
          preview: toWebCharacterView(pc, index - 1, world, null),
        });
        return;
      }

      if (method === 'POST' && urlPath === '/api/chargen/finalize') {
        const body = await readJsonBody(req);
        const rawMembers = Array.isArray(body.members) ? (body.members as Character[]) : [];
        if (rawMembers.length === 0) {
          sendJson(res, 400, { error: 'At least one party member is required.' });
          return;
        }
        const solo = Boolean(body.solo);
        const validDies = new Set<number>([100, 20, 10, 6, 2]);
        const calendarDie: CalendarDie =
          typeof body.calendarDie === 'number' && validDies.has(body.calendarDie)
            ? (body.calendarDie as CalendarDie)
            : 10;
        const rolledSizeDie =
          typeof body.rolledSizeDie === 'number' && Number.isFinite(body.rolledSizeDie)
            ? Math.floor(body.rolledSizeDie)
            : solo
              ? 0
              : Math.max(1, rawMembers.length - 1);
        const seed =
          typeof body.seed === 'number' && Number.isFinite(body.seed)
            ? Math.floor(body.seed)
            : undefined;

        activeState = createGameStateFromMembers(world, rawMembers, {
          solo,
          rolledSizeDie,
          calendarDie,
          seed,
        });
        initializeOpeningScene(activeState, world);
        saveGame(activeState, saveDir);
        sendJson(res, 200, { state: currentView(), notice: null });
        return;
      }

      if (method === 'POST' && urlPath === '/api/resume') {
        const loaded = loadGame(saveDir);
        if (!loaded) {
          sendJson(res, 404, { error: 'No saved run found.', state: currentView() });
          return;
        }
        activeState = loaded;
        sendJson(res, 200, { state: currentView(), notice: 'Resumed saved run.' });
        return;
      }

      if (method === 'POST' && urlPath === '/api/action') {
        if (!activeState) {
          sendJson(res, 400, { error: 'No active run. Start a new delve first.', state: currentView() });
          return;
        }
        const payload = (await readJsonBody(req)) as unknown as WebActionPayload;
        if (payload.type === 'save') {
          saveGame(activeState, saveDir);
          sendJson(res, 200, { state: currentView(), notice: 'Run saved.' });
          return;
        }

        let inputCmd = '';
        if (payload.type === 'choice' && typeof payload.index === 'number') {
          inputCmd = String(Math.floor(payload.index));
        } else if (payload.type === 'command' && typeof payload.command === 'string') {
          inputCmd = payload.command.trim();
        } else {
          sendJson(res, 400, { error: 'Invalid action payload.', state: currentView() });
          return;
        }

        const wasGameOver = activeState.mode === 'game_over';
        const pre = capturePreActionSnapshot(activeState);
        const out = processPlayerInput(activeState, world, inputCmd, true);
        const beats = buildActionBeats(pre, activeState, world, inputCmd, out.immediateText ?? null);

        if (!wasGameOver && activeState.mode === 'game_over') {
          const outcome = activeState.calendar.worldEnded ? 'apocalypse' : 'tpk';
          recordRunCompletion(activeState, outcome, saveDir);
        } else if (activeState.mode !== 'game_over') {
          saveGame(activeState, saveDir);
        }

        sendJson(res, 200, {
          state: currentView(),
          notice: out.immediateText ?? null,
          beats,
        });
        return;
      }

      // Static frontend assets
      if (method === 'GET') {
        const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
        if (rel.includes('..') || rel.includes('\\')) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }
        const filePath = join(PUBLIC_DIR, rel);
        try {
          const content = readFileSync(filePath);
          const mime = MIME_TYPES[extname(filePath)] ?? 'application/octet-stream';
          res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-store' });
          res.end(content);
          return;
        } catch {
          res.writeHead(404);
          res.end('Not Found');
          return;
        }
      }

      res.writeHead(405);
      res.end('Method Not Allowed');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Internal Server Error';
      sendJson(res, 500, { error: message });
    }
  });

  return { server, getState: () => activeState };
}

export async function startWebServer(port = 3477, saveDir?: string): Promise<WebServerHandle> {
  const { server } = createWebAppServer({ saveDir });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  return {
    server,
    port: actualPort,
    url: `http://127.0.0.1:${actualPort}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

// Run directly when executed via `node src/web/server.ts`
const isDirectEntry =
  process.argv[1] &&
  (process.argv[1].endsWith('server.ts') || process.argv[1].replace(/\\/g, '/').endsWith('src/web/server.ts'));

if (isDirectEntry) {
  const portFlagIdx = process.argv.indexOf('--port');
  const cliPort =
    portFlagIdx >= 0 && process.argv[portFlagIdx + 1]
      ? Number.parseInt(process.argv[portFlagIdx + 1], 10)
      : Number.parseInt(process.env.PORT ?? '3477', 10);
  const port = Number.isFinite(cliPort) && cliPort > 0 ? cliPort : 3477;

  startWebServer(port).then((handle) => {
    console.log(`MORK BORG CoC-Terminal Web UI listening at ${handle.url}`);
    console.log('Press Ctrl+C to stop.');
  });
}
