// Game state, history and backups. No DOM; storage is passed in.
import { BOXES, CROSSED, getBox, isUpper, totals } from './rules.js';

const KEY = 'kosci.v1';
const APP = 'kosci';

export const emptyState = () => ({ current: null, history: [], lastNames: [] });

// ---- games ----
// game = { id, startedAt, finishedAt, players: [{ name, boxes: { [id]: entry } }], log }
// entry = { value: number | 'x', dice?: number[], first?: boolean }
// log = [{ player, box, prev }] with everything needed to undo

export function newGame(names, now = Date.now()) {
  return {
    id: `${now.toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
    startedAt: now,
    finishedAt: null,
    players: names.map((name) => ({ name, boxes: {} })),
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

/** Fill, change or (with entry = null) clear a box. */
export function setBox(game, player, box, entry) {
  game.log.push({ player, box, prev: game.players[player].boxes[box] ?? null });
  put(game, player, box, entry);
}

export function undo(game) {
  const last = game.log.pop();
  if (last) put(game, last.player, last.box, last.prev);
  return last;
}

export const isComplete = (game) =>
  game.players.every((p) => Object.keys(p.boxes).length === BOXES.length);

/** Index of the player to move: the first one with the fewest filled boxes. */
export function currentPlayer(game) {
  if (isComplete(game)) return -1;
  const counts = game.players.map((p) => Object.keys(p.boxes).length);
  return counts.indexOf(Math.min(...counts));
}

/** Indexes of the winners; more than one on a tie. */
export function winners(game) {
  const scores = game.players.map((p) => playerTotals(p).raz);
  const best = Math.max(...scores);
  return scores.flatMap((s, i) => (s === best ? [i] : []));
}

export function archiveCurrent(state, now = Date.now()) {
  const { log, ...game } = state.current;
  state.history.unshift({ ...game, finishedAt: now });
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
  out.log = (Array.isArray(game.log) ? game.log : []).map((l) => {
    if (!isObject(l) || !players[l.player] || !getBox(l.box)) throw new Error('bad log');
    return { player: l.player, box: l.box, prev: l.prev ? cleanEntry(l.box, l.prev) : null };
  });
  return out;
}

export function cleanState(raw) {
  if (!isObject(raw) || !Array.isArray(raw.history)) throw new Error('bad state');
  return {
    current: raw.current ? cleanGame(raw.current, false) : null,
    history: raw.history.map((g) => cleanGame(g, true)),
    lastNames: (Array.isArray(raw.lastNames) ? raw.lastNames : []).filter((n) => typeof n === 'string'),
  };
}

// ---- persistence ----

export function load(storage) {
  const text = storage.getItem(KEY);
  if (!text) return emptyState();
  try {
    return cleanState(JSON.parse(text));
  } catch {
    // Keep unreadable data aside instead of overwriting it.
    storage.setItem(`${KEY}.uszkodzone`, text);
    return emptyState();
  }
}

export const save = (storage, state) => storage.setItem(KEY, JSON.stringify(state));
export const isOurKey = (key) => key === KEY || key === null;

// ---- backup ----

export const exportBackup = (state, now = Date.now()) =>
  JSON.stringify({ app: APP, version: 1, exportedAt: now, ...state }, null, 1);

/**
 * Merge a backup into the state. Nothing already on the device is lost:
 * known games are skipped, and an ongoing game is restored only if there is none.
 */
export function importBackup(state, text) {
  const raw = JSON.parse(text);
  if (raw?.app !== APP || raw.version !== 1) throw new Error('not a backup');
  const backup = cleanState(raw);

  const known = new Set(state.history.map((g) => g.id));
  const added = backup.history.filter((g) => !known.has(g.id) && known.add(g.id));
  state.history = [...state.history, ...added].sort((a, b) => b.finishedAt - a.finishedAt);

  const restoredCurrent = Boolean(backup.current && !state.current && !known.has(backup.current.id));
  if (restoredCurrent) state.current = backup.current;
  if (!state.lastNames.length) state.lastNames = backup.lastNames;
  return { added: added.length, restoredCurrent, skippedCurrent: Boolean(backup.current) && !restoredCurrent };
}
