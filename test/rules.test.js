import test from 'node:test';
import assert from 'node:assert/strict';
import { CROSSED, isPossible, scoreDice, totals, upperBonus, upperScore } from '../site/js/rules.js';

const figures = [
  // dice, box, normal, first roll
  [[3, 3, 3, 3, 3], 'G', 65, 130],
  [[4, 4, 4, 4, 1], 'K', 36, 72],
  [[4, 4, 4, 4, 6], 'K', 36, 72],
  [[5, 5, 5, 2, 2], 'F', 19, 38],
  [[5, 5, 5, 2, 2], '2P', 14, 28],
  [[5, 5, 5, 2, 2], 'trojka', 15, 30],
  [[5, 5, 5, 2, 2], 'para', 10, 20],
  [[4, 4, 4, 4, 4], 'K', 36, 72],
  [[4, 4, 4, 4, 4], 'trojka', 12, 24],
  [[4, 4, 4, 4, 4], 'para', 8, 16],
  [[4, 4, 4, 4, 4], 'F', null, null],
  [[4, 4, 4, 4, 4], '2P', null, null],
  [[4, 4, 4, 4, 1], '2P', null, null],
  [[4, 4, 4, 4, 1], 'F', null, null],
  [[5, 2, 4, 1, 3], 'MS', 15, 30],
  [[2, 3, 4, 5, 6], 'DS', 20, 40],
  [[1, 2, 3, 4, 6], 'MS', null, null],
  [[1, 2, 3, 4, 5], 'DS', null, null],
  [[2, 2, 4, 6, 6], 'parzyste', 20, 40],
  [[2, 2, 4, 6, 5], 'parzyste', null, null],
  [[1, 1, 3, 5, 5], 'nieparzyste', 15, 30],
  [[1, 3, 4, 6, 6], 'S', 20, 40],
  [[2, 2, 6, 6, 1], 'para', 12, 24],
  [[1, 2, 3, 4, 6], 'para', null, null],
  [[3, 3, 3, 3, 1], 'G', null, null],
];

test('lower figures', () => {
  for (const [dice, box, normal, first] of figures) {
    assert.equal(scoreDice(box, dice), normal, `${dice} ${box}`);
    assert.equal(scoreDice(box, dice, true), first, `${dice} ${box} first roll`);
  }
});

test('partial dice count only when the remaining dice cannot matter', () => {
  assert.equal(scoreDice('para', [6, 6]), 12);
  assert.equal(scoreDice('K', [2, 2, 2, 2]), 28);
  for (const box of ['parzyste', 'S', 'F', 'G']) assert.equal(scoreDice(box, [2, 2, 2, 2]), null, box);
});

test('upper section is never doubled', () => {
  assert.equal(upperScore(5, 4), 5);
  assert.equal(upperScore(2, 3), 0);
  assert.equal(upperScore(3, 2), -3);
  assert.equal(upperScore(1, 0), -3);
  assert.equal(upperScore(6, 0), -18);
  assert.equal(scoreDice('5', [5, 5, 5, 5, 1], true), 5);
});

test('PRG boundaries', () => {
  const cases = [[-1, -50], [0, 0], [14, 0], [15, 50], [20, 50], [21, 100]];
  for (const [total, bonus] of cases) assert.equal(upperBonus(total), bonus, String(total));
});

const x = CROSSED;
const A = {
  1: 0, 2: -2, 3: 0, 4: 4, 5: 5, 6: -6, G: x, para: 10, '2P': 18, trojka: 24, K: x, F: 21,
  parzyste: 40, nieparzyste: 22, MS: x, DS: x, S: 50,
};
const B = {
  1: -1, 2: 0, 3: -3, 4: 4, 5: 5, 6: 6, G: 65, para: 24, '2P': 40, trojka: 30, K: x, F: 32,
  parzyste: x, nieparzyste: 34, MS: x, DS: x, S: 44,
};

test('complete columns from the spreadsheet', () => {
  for (const [column, expected] of [
    [A, { upper: 1, prg: 0, prd: 0, dl: 185, raz: 186 }],
    [B, { upper: 11, prg: 0, prd: 0, dl: 269, raz: 280 }],
  ]) {
    const t = totals(column);
    for (const [key, value] of Object.entries(expected)) assert.equal(t[key], value, key);
    for (const [box, value] of Object.entries(column)) {
      if (value !== x) assert.ok(isPossible(box, value), `${box}=${value}`);
    }
  }
});

test('bonuses count only once settled', () => {
  const partial = totals({ 1: -3, G: 65 });
  assert.equal(partial.prg, -50);
  assert.equal(partial.prgFinal, false);
  assert.equal(partial.prdFinal, false);
  assert.equal(partial.raz, 62);

  const clean = totals({
    1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, G: 55, para: 2, '2P': 6, trojka: 3, K: 24, F: 7,
    parzyste: 10, nieparzyste: 5, MS: 15, DS: 20, S: 5,
  });
  assert.equal(clean.prg, 100);
  assert.equal(clean.prd, 50);
  assert.equal(clean.dl, 152 + 50);
  assert.equal(clean.raz, 21 + 100 + 202);
  assert.equal(totals({ G: x }).prdFinal, true);
});

test('impossible typed values are recognised', () => {
  for (const [box, v] of [['para', 13], ['para', 14], ['G', 58], ['MS', 20], ['1', 3], ['K', 25], ['S', 4], ['parzyste', 15]]) {
    assert.equal(isPossible(box, v), false, `${box}=${v}`);
  }
  for (const [box, v] of [['para', 16], ['G', 160], ['MS', 30], ['6', -18], ['K', 88], ['S', 60]]) {
    assert.equal(isPossible(box, v), true, `${box}=${v}`);
  }
});
