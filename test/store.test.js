import test from 'node:test';
import assert from 'node:assert/strict';
import { BOXES } from '../site/js/rules.js';
import * as store from '../site/js/store.js';

function fakeStorage() {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), data };
}

function finishedGame(names, scores, now) {
  const game = store.newGame(names, now);
  names.forEach((_, i) => {
    for (const box of BOXES) store.setBox(game, i, box.id, { value: box.id === 'S' ? scores[i] : 0 });
  });
  return game;
}

test('turns pass in order and survive undo and edits', () => {
  const g = store.newGame(['A', 'B']);
  assert.equal(store.currentPlayer(g), 0);
  store.setBox(g, 0, 'S', { value: 20 });
  assert.equal(store.currentPlayer(g), 1);
  store.setBox(g, 0, 'S', { value: 22 });
  assert.equal(store.currentPlayer(g), 1);
  store.undo(g);
  assert.equal(g.players[0].boxes.S.value, 20);
  store.undo(g);
  assert.deepEqual(g.players[0].boxes, {});
  assert.equal(store.currentPlayer(g), 0);
  assert.equal(store.undo(g), undefined);
});

test('undo restores a cleared box', () => {
  const g = store.newGame(['A']);
  store.setBox(g, 0, 'G', { value: 'x' });
  store.setBox(g, 0, 'G', null);
  store.undo(g);
  assert.equal(g.players[0].boxes.G.value, 'x');
});

test('state round-trips through storage', () => {
  const s = fakeStorage();
  const state = store.emptyState();
  state.current = store.newGame(['A', 'B']);
  store.setBox(state.current, 0, 'para', { value: 24, dice: [6, 6], first: true });
  store.save(s, state);
  assert.deepEqual(store.load(s), state);
});

test('unreadable storage is set aside, not lost', () => {
  const s = fakeStorage();
  s.setItem('kosci.v1', '{oops');
  assert.deepEqual(store.load(s), store.emptyState());
  assert.equal(s.getItem('kosci.v1.uszkodzone'), '{oops');
});

test('winners, ties and standings', () => {
  const state = store.emptyState();
  for (const [names, scores] of [[['A', 'B'], [10, 20]], [['a ', 'B'], [20, 20]]]) {
    state.current = finishedGame(names, scores, 1000);
    assert.ok(store.isComplete(state.current));
    assert.equal(store.currentPlayer(state.current), -1);
    store.archiveCurrent(state, 2000);
  }
  assert.deepEqual(store.winners(state.history[0]), [0, 1]);
  assert.deepEqual(store.winners(state.history[1]), [1]);
  const rows = store.standings(state.history).map(({ name, games, wins }) => [nameOf(name), games, wins]);
  assert.deepEqual(rows, [['b', 2, 2], ['a', 2, 1]]);
});
const nameOf = store.nameKey;

test('backup restores everything on a fresh device', () => {
  const state = store.emptyState();
  state.current = finishedGame(['A', 'B'], [10, 20], 1000);
  store.archiveCurrent(state, 2000);
  state.current = store.newGame(['A', 'B'], 3000);
  store.setBox(state.current, 0, 'G', { value: 'x' });
  state.lastNames = ['A', 'B'];
  const text = store.exportBackup(state);

  const fresh = store.emptyState();
  assert.deepEqual(store.importBackup(fresh, text), { added: 1, restoredCurrent: true, skippedCurrent: false });
  assert.deepEqual(fresh, state);

  // Importing again changes nothing, and an ongoing game is never replaced.
  assert.deepEqual(store.importBackup(fresh, text), { added: 0, restoredCurrent: false, skippedCurrent: true });
  assert.deepEqual(fresh, state);
});

test('invalid backups are rejected without touching the state', () => {
  const good = { app: 'kosci', version: 1, history: [] };
  const game = { id: 'g', startedAt: 1, finishedAt: 2, players: [{ name: 'A', boxes: {} }] };
  const boxes = (b) => ({ ...good, history: [{ ...game, players: [{ name: 'A', boxes: b }] }] });
  for (const bad of [
    'nope', '{}', 'null', JSON.stringify({ ...good, app: 'inne' }),
    JSON.stringify({ ...good, history: [{ ...game, players: [] }] }),
    JSON.stringify(boxes({ 1: { value: 'x' } })),
    JSON.stringify(boxes({ G: { value: '65' } })),
    JSON.stringify(boxes({ zzz: { value: 1 } })),
  ]) {
    const state = store.emptyState();
    assert.throws(() => store.importBackup(state, bad), undefined, bad);
    assert.deepEqual(state, store.emptyState());
  }
});
