// Game state, history and backups. No DOM; storage is passed in.
import { BOXES, CROSSED, getBox, isUpper, totals } from './rules.js';

const KEY = 'kosci.v1';
const APP = 'kosci';

export const emptyState = () => ({ current: null, history: [], lastNames: [] });

// ---- games ----
// game = { id, startedAt, finishedAt, players: [{ name, boxes: { [id]: entry } }], turn, log }
// entry = { value: number | 'x', dice?: number[], first?: boolean }
// turn = { player, round }: whose turn it is, and how many boxes they should have after it
// log = undo steps: { player, box, prev } | { skip: true } | { added: true }, each with the turn before it

export function newGame(names, now = Date.now()) {
  return {
    id: `${now.toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
    startedAt: now,
    finishedAt: null,
    players: names.map((name) => ({ name, boxes: {} })),
    turn: { player: 0, round: 1 },
    log: [],
  };
}

const values = (player) =>
  Object.fromEntries(Object.entries(player.boxes).map(([id, e]) => [id, e.value]));

export const playerTotals = (player) => totals(values(player));

function put(game, player, box, entry) {
  if (entry) game.players[player].boxes[box] = entry;
  else delete game.players[player].boxes[box];
}

const filledCount = (player) => Object.keys(player.boxes).length;

/** Turn for games saved before turns were stored: the first player with the fewest boxes. */
function guessTurn(game) {
  const counts = game.players.map(filledCount);
  const least = Math.min(...counts);
  return { player: counts.indexOf(least), round: Math.min(least + 1, BOXES.length) };
}

/** Pass the turn to the next player who still owes a box in this round, never to `skipped`. */
function advance(game, skipped = -1) {
  if (isComplete(game)) return;
  const counts = game.players.map(filledCount);
  let { player, round } = game.turn;
  do {
    player += 1;
    if (player === counts.length) {
      player = 0;
      // If everyone was skipped, nobody has to catch up.
      round = Math.min(round + 1, Math.max(...counts) + 1, BOXES.length);
    }
  } while (player === skipped || counts[player] >= round);
  game.turn = { player, round };
}

/** Keep the turn off players with no empty boxes, and note when the game ends. */
function settle(game, now = Date.now()) {
  if (isComplete(game)) {
    game.finishedAt ??= now;
    return;
  }
  game.finishedAt = null;
  if (filledCount(game.players[game.turn.player]) === BOXES.length) advance(game);
}

/**
 * Fill, change or (with entry = null) clear a box. The turn passes on only when the
 * current player fills an empty box and is level; until then they play again.
 */
export function setBox(game, player, box, entry, now = Date.now()) {
  const prev = game.players[player].boxes[box] ?? null;
  if (prev?.value === entry?.value) {
    // Same score, perhaps from other dice: nothing the player could see to undo.
    put(game, player, box, entry);
    return;
  }
  game.log.push({ player, box, prev, turn: game.turn });
  put(game, player, box, entry);
  const played = entry && !prev && player === game.turn.player;
  if (played && filledCount(game.players[player]) >= game.turn.round) advance(game);
  settle(game, now);
}

/** Pass the turn on. The player catches up when it comes back to them. */
export function skipTurn(game) {
  if (!canSkip(game)) return;
  game.log.push({ skip: true, turn: game.turn });
  advance(game, game.turn.player);
}

/** Skipping makes sense only while someone else can still play. */
export const canSkip = (game) =>
  game.players.filter((p) => filledCount(p) < BOXES.length).length > 1;

/** A late player goes last and catches up on their first turn. */
export function addPlayer(game, name) {
  game.log.push({ added: true, turn: game.turn });
  game.players.push({ name, boxes: {} });
}

export function undo(game) {
  const last = game.log.pop();
  if (!last) return undefined;
  if (last.added) game.players.pop();
  else if (!last.skip) put(game, last.player, last.box, last.prev);
  game.turn = last.turn ?? guessTurn(game);
  settle(game);
  return last;
}

export const isComplete = (game) =>
  game.players.every((p) => filledCount(p) === BOXES.length);

/** Index of the player to move, or -1 once the game is complete. */
export const currentPlayer = (game) => (isComplete(game) ? -1 : game.turn.player);

/** How many boxes in a row the current player has to fill now. */
export const turnsDue = (game) =>
  Math.max(1, game.turn.round - filledCount(game.players[game.turn.player]));

/** Indexes of the winners; more than one on a tie. */
export function winners(game) {
  const scores = game.players.map((p) => playerTotals(p).raz);
  const best = Math.max(...scores);
  return scores.flatMap((s, i) => (s === best ? [i] : []));
}

export function archiveCurrent(state, now = Date.now()) {
  const { log, turn, ...game } = state.current;
  const others = state.history.filter((g) => g.id !== game.id);
  state.history = [{ ...game, finishedAt: game.finishedAt ?? now }, ...others];
  state.current = null;
}

export const nameKey = (name) => name.trim().toLocaleLowerCase('pl');

/** [{ name, games, wins, best }], most wins first. */
export function standings(history) {
  const byName = new Map();
  for (const game of history) {
    const won = winners(game);
    game.players.forEach((player, i) => {
      const key = nameKey(player.name);
      const row = byName.get(key) ?? { name: player.name, games: 0, wins: 0, best: -Infinity };
      row.games += 1;
      row.wins += won.includes(i) ? 1 : 0;
      row.best = Math.max(row.best, playerTotals(player).raz);
      byName.set(key, row);
    });
  }
  return [...byName.values()].sort((a, b) => b.wins - a.wins || b.best - a.best);
}

// ---- validation: storage and backup files may hold anything ----

const isObject = (x) => typeof x === 'object' && x !== null && !Array.isArray(x);

function cleanEntry(id, entry) {
  if (!getBox(id) || !isObject(entry)) throw new Error('bad entry');
  const crossed = entry.value === CROSSED && !isUpper(id);
  if (!crossed && !Number.isSafeInteger(entry.value)) throw new Error('bad value');
  const out = { value: entry.value };
  if (Array.isArray(entry.dice)) {
    if (entry.dice.length > 5 || !entry.dice.every((d) => Number.isInteger(d) && d >= 1 && d <= 6)) {
      throw new Error('bad dice');
    }
    out.dice = [...entry.dice];
    out.first = entry.first === true;
  }
  return out;
}

function cleanTurn(turn, players) {
  const valid = isObject(turn) && Number.isInteger(turn.player) && players[turn.player]
    && Number.isInteger(turn.round) && turn.round >= 1 && turn.round <= BOXES.length;
  if (!valid) throw new Error('bad turn');
  return { player: turn.player, round: turn.round };
}

function cleanStep(step, players) {
  if (!isObject(step)) throw new Error('bad log');
  const turn = step.turn ? { turn: cleanTurn(step.turn, players) } : {};
  if (step.skip) return { skip: true, ...turn };
  if (step.added) return { added: true, ...turn };
  if (!players[step.player] || !getBox(step.box)) throw new Error('bad log');
  return { player: step.player, box: step.box, prev: step.prev ? cleanEntry(step.box, step.prev) : null, ...turn };
}

function cleanGame(game, finished) {
  if (!isObject(game) || typeof game.id !== 'string' || !Number.isFinite(game.startedAt)) {
    throw new Error('bad game');
  }
  if (!Array.isArray(game.players) || !game.players.length) throw new Error('bad players');
  const players = game.players.map((p) => {
    if (!isObject(p) || typeof p.name !== 'string' || !isObject(p.boxes)) throw new Error('bad player');
    const boxes = Object.entries(p.boxes).map(([id, e]) => [id, cleanEntry(id, e)]);
    return { name: p.name, boxes: Object.fromEntries(boxes) };
  });
  const out = { id: game.id, startedAt: game.startedAt, finishedAt: null, players };
  if (finished) {
    if (!Number.isFinite(game.finishedAt)) throw new Error('bad date');
    out.finishedAt = game.finishedAt;
    return out;
  }
  // Games saved by older versions have no turn.
  out.turn = game.turn ? cleanTurn(game.turn, players) : guessTurn(out);
  out.log = (Array.isArray(game.log) ? game.log : []).map((step) => cleanStep(step, players));
  if (Number.isFinite(game.finishedAt)) out.finishedAt = game.finishedAt;
  settle(out);
  return out;
}

const cleanNames = (names) => (Array.isArray(names) ? names : []).filter((n) => typeof n === 'string');

export function cleanState(raw) {
  if (!isObject(raw) || !Array.isArray(raw.history)) throw new Error('bad state');
  return {
    current: raw.current ? cleanGame(raw.current, false) : null,
    history: raw.history.map((g) => cleanGame(g, true)),
    lastNames: cleanNames(raw.lastNames),
  };
}

// ---- persistence ----

export function load(storage) {
  const text = storage.getItem(KEY);
  if (!text) return emptyState();
  try {
    return cleanState(JSON.parse(text));
  } catch {
    const state = salvage(text);
    try {
      // Keep the unreadable original aside instead of overwriting it.
      storage.setItem(damagedKey(damagedCopies(storage).length), text);
      save(storage, state);
    } catch { /* storage full: the original stays until the next save */ }
    return state;
  }
}

/** Everything that can still be read from damaged data. */
function salvage(text) {
  const attempt = (f, fallback) => {
    try {
      return f();
    } catch {
      return fallback;
    }
  };
  const raw = attempt(() => JSON.parse(text), null);
  if (!isObject(raw)) return emptyState();
  const games = Array.isArray(raw.history) ? raw.history : [];
  return {
    current: raw.current ? attempt(() => cleanGame(raw.current, false), null) : null,
    history: games.flatMap((g) => attempt(() => [cleanGame(g, true)], [])),
    lastNames: cleanNames(raw.lastNames),
  };
}

const damagedKey = (i) => `${KEY}.uszkodzone${i ? `.${i + 1}` : ''}`;

export function damagedCopies(storage) {
  const copies = [];
  for (let text; (text = storage.getItem(damagedKey(copies.length))) !== null;) copies.push(text);
  return copies;
}

export function dropDamagedCopies(storage) {
  damagedCopies(storage).forEach((_, i) => storage.removeItem(damagedKey(i)));
}

export const save = (storage, state) => storage.setItem(KEY, JSON.stringify(state));
export const isOurKey = (key) => key === KEY || key === null;

// ---- backup ----

export const exportBackup = (state, now = Date.now()) =>
  JSON.stringify({ app: APP, version: 1, exportedAt: now, ...state }, null, 1);

/**
 * Merge a backup into the state. Nothing already on the device is lost:
 * known games are skipped, and an ongoing game is restored only if there is none.
 * If the backup holds the finished version of the ongoing game, that version is taken
 * only with `replaceCurrent`; otherwise it is skipped and reported as `conflict`.
 */
export function importBackup(state, text, replaceCurrent = false) {
  const raw = JSON.parse(text);
  if (raw?.app !== APP || raw.version !== 1) throw new Error('not a backup');
  const backup = cleanState(raw);

  const finished = Boolean(state.current) && backup.history.some((g) => g.id === state.current.id);
  if (finished && replaceCurrent) state.current = null;
  const conflict = finished && !replaceCurrent;

  const known = new Set(state.history.map((g) => g.id));
  if (conflict) known.add(state.current.id);
  const added = backup.history.filter((g) => !known.has(g.id) && known.add(g.id));
  state.history = [...state.history, ...added].sort((a, b) => b.finishedAt - a.finishedAt);

  const restoredCurrent = Boolean(backup.current && !state.current && !known.has(backup.current.id));
  if (restoredCurrent) state.current = backup.current;
  if (!state.lastNames.length) state.lastNames = backup.lastNames;
  return { added: added.length, restoredCurrent, skippedCurrent: Boolean(backup.current) && !restoredCurrent, conflict };
}
