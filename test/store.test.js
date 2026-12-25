import test from 'node:test';
import assert from 'node:assert/strict';
import { BOXES } from '../site/js/rules.js';
import * as store from '../site/js/store.js';

function fakeStorage() {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k), data };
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

/** Play the current player's next free box; returns who played. */
function play(g) {
  const i = store.currentPlayer(g);
  store.setBox(g, i, BOXES.find((b) => !g.players[i].boxes[b.id]).id, { value: 0 });
  return g.players[i].name;
}
const playMany = (g, n) => Array.from({ length: n }, () => play(g)).join('');

test('a skipped player catches up when their turn comes back', () => {
  for (const [skipped, expected] of [['A', 'BCAABC'], ['B', 'CABBCA'], ['C', 'ABCCAB']]) {
    const g = store.newGame(['A', 'B', 'C']);
    while (g.players[store.currentPlayer(g)].name !== skipped) play(g);
    store.skipTurn(g);
    assert.equal(playMany(g, 6), expected, skipped);
  }
});

test('skipping twice and skipping while catching up', () => {
  const g = store.newGame(['A', 'B']);
  store.skipTurn(g);
  assert.equal(play(g), 'B');
  store.skipTurn(g);
  assert.equal(play(g), 'B');
  assert.equal(store.turnsDue(g), 3);
  assert.equal(play(g), 'A');
  assert.equal(store.turnsDue(g), 2);
  store.skipTurn(g);
  assert.equal(playMany(g, 5), 'BAAAB');
});

test('when everyone is skipped nobody has to catch up', () => {
  const g = store.newGame(['A', 'B']);
  store.skipTurn(g);
  store.skipTurn(g);
  assert.equal(store.turnsDue(g), 1);
  assert.equal(playMany(g, 4), 'ABAB');
});

test('a late player goes last and catches up', () => {
  const g = store.newGame(['A', 'B']);
  assert.equal(playMany(g, 5), 'ABABA');
  store.addPlayer(g, 'C');
  assert.equal(playMany(g, 7), 'BCCCABC');
});

test('playing out of turn does not move the turn or cost a round', () => {
  const g = store.newGame(['A', 'B', 'C']);
  store.setBox(g, 2, 'S', { value: 20 });
  assert.equal(playMany(g, 5), 'ABABC');
});

test('games with random skips and late players always finish', () => {
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let n = 0; n < 200; n++) {
    const g = store.newGame(['A', 'B', 'C'].slice(0, 1 + Math.floor(random() * 3)));
    const start = JSON.stringify(g);
    let steps = 0;
    while (!store.isComplete(g)) {
      assert.ok(++steps < 2000);
      const i = store.currentPlayer(g);
      assert.ok(Object.keys(g.players[i].boxes).length < BOXES.length);
      const r = random();
      if (r < 0.2 && store.canSkip(g)) {
        store.skipTurn(g);
        assert.notEqual(store.currentPlayer(g), i);
      } else if (r > 0.9) {
        // Out of turn: fill or clear any box of any player.
        const p = Math.floor(random() * g.players.length);
        const { id } = BOXES[Math.floor(random() * BOXES.length)];
        store.setBox(g, p, id, g.players[p].boxes[id] && random() < 0.5 ? null : { value: 1 });
      }
      else if (r < 0.23 && g.players.length < 6) store.addPlayer(g, `P${g.players.length}`);
      else play(g);
      const state = { current: g, history: [], lastNames: [] };
      assert.deepEqual(store.cleanState(JSON.parse(JSON.stringify(state))), state);
    }
    while (store.undo(g));
    assert.equal(JSON.stringify(g), start);
  }
});

test('a skip moves on even when the others are ahead', () => {
  const g = store.newGame(['A', 'B']);
  store.setBox(g, 1, 'S', { value: 20 });
  store.skipTurn(g);
  assert.equal(store.currentPlayer(g), 1);
  assert.equal(playMany(g, 5), 'BAAAB');
});

test('clearing a box after the end gives the turn to its player', () => {
  const g = store.newGame(['A', 'B', 'C']);
  playMany(g, 51);
  store.setBox(g, 0, 'S', null);
  assert.equal(store.currentPlayer(g), 0);
  store.addPlayer(g, 'D');
  assert.equal(playMany(g, 3), 'ADD');
});

test('the finish time is when the last box was filled', () => {
  const state = store.emptyState();
  const g = state.current = store.newGame(['A'], 1);
  BOXES.forEach((b, i) => store.setBox(g, 0, b.id, { value: 0 }, 100 + i));
  assert.equal(g.finishedAt, 116);
  assert.equal(store.cleanState(state).current.finishedAt, 116);
  store.archiveCurrent(state, 9999);
  assert.equal(state.history[0].finishedAt, 116);
});

test('saving the same score again is not an undo step', () => {
  const g = store.newGame(['A']);
  store.setBox(g, 0, 'S', { value: 20 });
  store.setBox(g, 0, 'S', { value: 20 });
  assert.equal(g.log.length, 1);
});

test('a backup never puts the same game in the history twice', () => {
  const old = store.emptyState();
  old.current = store.newGame(['A'], 1);
  const ongoing = store.exportBackup(old);
  while (!store.isComplete(old.current)) play(old.current);
  store.archiveCurrent(old);
  const finished = store.exportBackup(old);

  const state = store.emptyState();
  store.importBackup(state, ongoing);
  const { conflict, added } = store.importBackup(state, finished);
  assert.deepEqual([conflict, added, state.history.length, Boolean(state.current)], [true, 0, 0, true]);
  assert.equal(store.importBackup(state, finished, true).added, 1);
  assert.deepEqual([state.history.length, state.current], [1, null]);
});

test('readable games survive damage to another one', () => {
  const s = fakeStorage();
  const state = store.emptyState();
  for (const t of [1, 2]) {
    state.current = finishedGame(['A'], [10], t);
    store.archiveCurrent(state, t);
  }
  const raw = JSON.parse(JSON.stringify(state));
  raw.history[0].players = 'zepsute';
  s.setItem('kosci.v1', JSON.stringify(raw));
  assert.deepEqual(store.load(s).history, [state.history[1]]);
  assert.deepEqual(store.load(s).history, [state.history[1]]);
  assert.equal(store.damagedCopies(s).length, 1);
  s.setItem('kosci.v1', '{oops');
  store.load(s);
  assert.equal(store.damagedCopies(s).length, 2);
  store.dropDamagedCopies(s);
  assert.equal(store.damagedCopies(s).length, 0);
});

test('games saved before turns were stored continue at the right player', () => {
  const g = store.newGame(['A', 'B']);
  playMany(g, 3);
  delete g.turn;
  g.log.forEach((l) => delete l.turn);
  const { current } = store.cleanState({ current: g, history: [], lastNames: [] });
  assert.equal(store.currentPlayer(current), 1);
  store.undo(current);
  assert.equal(store.currentPlayer(current), 0);
  assert.equal(playMany(current, 3), 'ABA');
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
  assert.deepEqual(store.importBackup(fresh, text), { added: 1, restoredCurrent: true, skippedCurrent: false, conflict: false });
  assert.deepEqual(fresh, state);

  // Importing again changes nothing, and an ongoing game is never replaced.
  assert.deepEqual(store.importBackup(fresh, text), { added: 0, restoredCurrent: false, skippedCurrent: true, conflict: false });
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
