// Scoring rules. Pure functions, no DOM and no storage.

export const CROSSED = 'x';

export const UPPER = [1, 2, 3, 4, 5, 6].map((face) => ({
  id: String(face),
  label: String(face),
  name: ['Jedynki', 'Dwójki', 'Trójki', 'Czwórki', 'Piątki', 'Szóstki'][face - 1],
  hint: `(liczba kostek − 3) × ${face}`,
  face,
}));

export const LOWER = [
  { id: 'G', label: 'G', name: 'Generał', hint: 'Pięć takich samych. Suma + 50' },
  { id: 'para', label: 'P', name: 'Para', hint: 'Dwie takie same. Suma pary' },
  { id: '2P', label: '2P', name: 'Dwie pary', hint: 'Dwie różne pary. Suma obu par' },
  { id: 'trojka', label: '3', name: 'Trójka', hint: 'Trzy takie same. Suma trójki' },
  { id: 'K', label: 'K', name: 'Kareta', hint: 'Cztery takie same. Suma karety + 20' },
  { id: 'F', label: 'F', name: 'Full', hint: 'Trójka i para. Suma kostek' },
  { id: 'parzyste', label: 'P', name: 'Parzyste', hint: 'Wszystkie parzyste. Suma kostek' },
  { id: 'nieparzyste', label: 'N', name: 'Nieparzyste', hint: 'Wszystkie nieparzyste. Suma kostek' },
  { id: 'MS', label: 'MS', name: 'Mały strit', hint: '1-2-3-4-5. Zawsze 15', preset: [1, 2, 3, 4, 5] },
  { id: 'DS', label: 'DS', name: 'Duży strit', hint: '2-3-4-5-6. Zawsze 20', preset: [2, 3, 4, 5, 6] },
  { id: 'S', label: 'S', name: 'Szansa', hint: 'Dowolne kostki. Suma kostek' },
];

export const BOXES = [...UPPER, ...LOWER];
const BY_ID = new Map(BOXES.map((b) => [b.id, b]));
export const getBox = (id) => BY_ID.get(id);
export const isUpper = (id) => getBox(id).face !== undefined;

export const upperScore = (face, count) => (count - 3) * face;

/** Base score of a lower figure, or null if the dice do not form it. */
function figureScore(id, dice) {
  const count = (face) => dice.filter((d) => d === face).length;
  const sum = dice.reduce((a, b) => a + b, 0);
  const all = dice.length === 5;
  // Faces appearing at least n times, highest first.
  const atLeast = (n) => [6, 5, 4, 3, 2, 1].filter((f) => count(f) >= n);
  const sorted = [...dice].sort().join('');

  switch (id) {
    case 'G': return atLeast(5).length ? sum + 50 : null;
    case 'para': return atLeast(2).length ? atLeast(2)[0] * 2 : null;
    case '2P': {
      const [a, b] = atLeast(2);
      return b ? (a + b) * 2 : null;
    }
    case 'trojka': return atLeast(3).length ? atLeast(3)[0] * 3 : null;
    case 'K': return atLeast(4).length ? atLeast(4)[0] * 4 + 20 : null;
    case 'F': return all && atLeast(3).length && atLeast(2).length === 2 ? sum : null;
    case 'parzyste': return all && dice.every((d) => d % 2 === 0) ? sum : null;
    case 'nieparzyste': return all && dice.every((d) => d % 2 === 1) ? sum : null;
    case 'MS': return sorted === '12345' ? 15 : null;
    case 'DS': return sorted === '23456' ? 20 : null;
    case 'S': return all ? sum : null;
    default: throw new Error(`Unknown box: ${id}`);
  }
}

/**
 * Score of the dice in a box, or null if they do not fit it.
 * Fewer than five dice are accepted where the rest cannot matter,
 * e.g. two dice are enough for a pair.
 */
export function scoreDice(id, dice, firstRoll = false) {
  const box = getBox(id);
  if (box.face) return upperScore(box.face, dice.filter((d) => d === box.face).length);
  const base = figureScore(id, dice);
  return base === null ? null : base * (firstRoll ? 2 : 1);
}

function* allRolls(dice = []) {
  if (dice.length === 5) yield dice;
  else for (let d = dice.at(-1) ?? 1; d <= 6; d++) yield* allRolls([...dice, d]);
}

const POSSIBLE = new Map(BOXES.map((b) => [b.id, new Set()]));
for (const dice of allRolls()) {
  for (const [id, values] of POSSIBLE) {
    for (const first of [false, true]) {
      const score = scoreDice(id, dice, first);
      if (score !== null) values.add(score);
    }
  }
}

/** Can this final (already doubled) score occur in this box? */
export const isPossible = (id, value) => POSSIBLE.get(id).has(value);

export function upperBonus(total) {
  if (total < 0) return -50;
  if (total < 15) return 0;
  return total < 21 ? 50 : 100;
}

/**
 * Totals for one player. `values` maps box id to a number or CROSSED.
 * `prg` and `prd` are what the bonuses would be if the section ended now;
 * they count towards `dl` and `raz` only once `prgFinal` / `prdFinal`.
 */
export function totals(values) {
  const filled = (boxes) => boxes.filter((b) => values[b.id] !== undefined);
  const sum = (boxes) =>
    filled(boxes).reduce((a, b) => a + (values[b.id] === CROSSED ? 0 : values[b.id]), 0);

  const upper = sum(UPPER);
  const upperCount = filled(UPPER).length;
  const lowerCount = filled(LOWER).length;
  const crossed = LOWER.some((b) => values[b.id] === CROSSED);

  const prg = upperBonus(upper);
  const prgFinal = upperCount === UPPER.length;
  const prd = crossed ? 0 : 50;
  const prdFinal = crossed || lowerCount === LOWER.length;

  const dl = sum(LOWER) + (prdFinal ? prd : 0);
  return {
    upper, prg, prgFinal, prd, prdFinal, dl,
    raz: upper + (prgFinal ? prg : 0) + dl,
    upperCount, lowerCount,
    count: upperCount + lowerCount,
  };
}
