import { BOXES, CROSSED, LOWER, UPPER, getBox, isPossible, isUpper, scoreDice, upperScore } from './rules.js';
import * as store from './store.js';

const $app = document.getElementById('app');
const $entry = document.getElementById('entry');
const $ask = document.getElementById('ask');
const $toast = document.getElementById('toast');

/** Where games are kept; a stand-in if the browser blocks storage, so the app still works. */
let storage;
let warning = '';
try {
  storage = window.localStorage;
  storage.getItem('');
} catch {
  const memory = new Map();
  storage = {
    getItem: (k) => memory.get(k) ?? null,
    setItem: (k, v) => memory.set(k, v),
    removeItem: (k) => memory.delete(k),
  };
  warning = 'Przeglądarka blokuje zapisywanie danych. Wyniki znikną po zamknięciu aplikacji.';
}
const blocked = Boolean(warning);

let state = store.load(storage);
/** 'home', 'game', or a finished game being viewed */
let view = state.current ? 'game' : 'home';
let installPrompt = null;
/** Names being typed, kept when the page is redrawn; null means "suggest the last players" */
let draftNames = null;
let draftJoin = '';
/** The turn last scrolled into view */
let shownTurn = '';

// ---- helpers ----

/** Build an element. Text is always inserted as text, never as markup. */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (typeof value === 'boolean' && !key.startsWith('aria-')) el.toggleAttribute(key, value);
    else if (value !== undefined) el.setAttribute(key, value);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

const btn = (text, onclick, cls = '', props = {}) =>
  h('button', { type: 'button', class: `btn ${cls}`, onclick, ...props }, text);

const num = (n) => String(n).replace('-', '−');
const signed = (n) => (n > 0 ? `+${n}` : num(n));
const date = (ms) => new Date(ms).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' });

const PIPS = { 1: [4], 2: [2, 6], 3: [2, 4, 6], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
/**
 * Dice are bitmaps. Browsers that force their own dark mode (Samsung Internet) recolour
 * the shapes of an SVG one by one, which can leave white pips on a white die.
 */
function drawDie(face) {
  const canvas = h('canvas', { width: 200, height: 200 });
  const c = canvas.getContext('2d');
  c.scale(2, 2);
  c.beginPath();
  c.moveTo(50, 3);
  for (const [x, y, x2, y2] of [[97, 3, 97, 50], [97, 97, 50, 97], [3, 97, 3, 50], [3, 3, 50, 3]]) c.arcTo(x, y, x2, y2, 18);
  c.closePath();
  c.fillStyle = '#fff';
  c.fill();
  c.lineWidth = 3;
  c.strokeStyle = '#3d3d3a';
  c.stroke();
  c.fillStyle = face === 1 ? '#3a6a9c' : '#1f1e1d';
  for (const p of PIPS[face]) {
    c.beginPath();
    c.arc(24 + (p % 3) * 26, 24 + Math.floor(p / 3) * 26, face === 1 ? 12 : 9, 0, 2 * Math.PI);
    c.fill();
  }
  return canvas.toDataURL();
}
const DICE = Object.fromEntries(Object.keys(PIPS).map((face) => [face, drawDie(Number(face))]));
const die = (face) => h('img', { class: 'die', alt: '', draggable: 'false', src: DICE[face] });

let toastTimer;
function toast(text) {
  $toast.textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $toast.textContent = ''; }, 4000);
}

function commit() {
  try {
    store.save(storage, state);
    if (!blocked) warning = '';
  } catch {
    warning = 'Nie udało się zapisać danych na tym urządzeniu. Nie zamykaj aplikacji i zapisz kopię w menu.';
  }
  render();
}

function ask(text, yes, danger = true) {
  return new Promise((resolve) => {
    let answer = false;
    $ask.replaceChildren(
      h('p', { id: 'ask-text' }, text),
      h('div', { class: 'row' },
        btn('Anuluj', () => $ask.close()),
        btn(yes, () => { answer = true; $ask.close(); }, danger ? 'danger' : 'main')),
    );
    $ask.addEventListener('close', () => resolve(answer), { once: true });
    $ask.showModal();
  });
}

const warningBar = () => (warning ? h('p', { class: 'warning', role: 'alert' }, warning) : null);

function go(to) {
  view = to;
  render();
}

function render() {
  if (view === 'game' && !state.current) view = 'home';
  if (view === 'home') renderHome();
  else renderGame(view === 'game' ? state.current : view, view !== 'game');
}

// ---- score grid ----

function renderGame(game, readOnly) {
  const old = $app.querySelector('.grid');
  const scroll = old && [old.scrollLeft, old.scrollTop];
  const now = readOnly ? -1 : store.currentPlayer(game);
  const all = game.players.map(store.playerTotals);
  const done = store.isComplete(game);
  const cls = (i, extra = '') => `${i === now ? 'now' : ''} ${extra}`.trim();

  const boxRow = (box, last) => h('tr', { class: last ? 'last' : '' },
    h('th', { class: 'label', scope: 'row', 'aria-label': box.name }, box.label),
    game.players.map((player, i) => {
      const value = player.boxes[box.id]?.value;
      const crossed = value === CROSSED;
      const text = value === undefined ? '' : crossed ? '×' : num(value);
      return h('td', { class: cls(i, crossed ? 'crossed' : '') },
        readOnly ? text : h('button', {
          type: 'button',
          id: `box-${i}-${box.id}`,
          'aria-label': `${player.name}, ${box.name}: ${crossed ? 'skreślone' : text || 'puste'}`,
          onclick: () => openEntry(i, box.id),
        }, text));
    }));

  // Bonuses that can still change are shown in brackets and are not in the total yet.
  const sumRow = (label, name, cell, last) => h('tr', { class: `sum ${last ? 'last' : ''}` },
    h('th', { class: 'label', scope: 'row', 'aria-label': name }, label),
    all.map((t, i) => {
      const [value, final = true, started = true] = cell(t);
      return h('td', { class: cls(i, final ? '' : 'open') }, final ? num(value) : started ? `(${num(value)})` : '');
    }));

  const grid = h('div', { class: 'grid' },
    h('table', { style: `min-width:${60 + game.players.length * 92}px` },
      h('thead', {}, h('tr', {},
        h('th', { class: 'label', scope: 'col' }, 'RAZ'),
        game.players.map((p, i) => h('th', { class: cls(i, 'player'), scope: 'col', title: p.name },
          h('span', { class: 'name' }, p.name),
          h('span', { class: 'total' }, num(all[i].raz)))))),
      h('tbody', {},
        UPPER.map((b, i) => boxRow(b, i === UPPER.length - 1)),
        sumRow('Σ', 'Suma górnej części', (t) => [t.upper]),
        sumRow('PRG', 'Premia za górną część', (t) => [t.prg, t.prgFinal, t.upperCount > 0], true),
        LOWER.map((b, i) => boxRow(b, i === LOWER.length - 1)),
        sumRow('PRD', 'Premia za dolną część bez skreśleń', (t) => [t.prd, t.prdFinal, t.lowerCount > 0]),
        sumRow('DL', 'Dolna część z premią', (t) => [t.dl]))));

  const due = now >= 0 ? store.turnsDue(game) : 1;
  const title = readOnly ? date(game.finishedAt) : done ? 'Koniec gry' : `Kolej: ${game.players[now].name}`;
  $app.replaceChildren(...[
    h('header', { class: 'bar' },
      h('h1', {}, h('span', {}, title), due > 1 && h('span', { class: 'due' }, ` (${due} razy z rzędu)`)),
      readOnly
        ? btn('Usuń', () => deleteGame(game))
        : !done && btn('Pomiń', skip, '', { disabled: !store.canSkip(game) }),
      !readOnly && btn('Cofnij', undoLast, '', { disabled: !game.log.length }),
      btn(readOnly ? 'Wróć' : 'Menu', () => go('home'))),
    warningBar(),
    done && resultBanner(game, readOnly),
    grid,
  ].filter(Boolean));

  if (scroll) [grid.scrollLeft, grid.scrollTop] = scroll;
  // Only when the turn moves, so entering someone else's score does not scroll it away.
  const turn = `${game.id} ${now}`;
  if (now >= 0 && (!old || turn !== shownTurn)) revealColumn(grid, now);
  shownTurn = turn;
}

/** Scroll sideways, only if needed, so the current player's column is visible. */
function revealColumn(grid, index) {
  const label = grid.querySelector('thead .label').getBoundingClientRect();
  const col = grid.querySelectorAll('thead .player')[index].getBoundingClientRect();
  const right = grid.getBoundingClientRect().right;
  if (col.left < label.right) grid.scrollLeft -= label.right - col.left;
  else if (col.right > right) grid.scrollLeft += col.right - right;
}

function resultText(game) {
  const won = store.winners(game);
  const score = num(store.playerTotals(game.players[won[0]]).raz);
  const names = won.map((i) => game.players[i].name);
  if (game.players.length === 1) return `Wynik: ${score}`;
  return names.length === 1 ? `Wygrywa ${names[0]}: ${score}` : `Remis: ${names.join(', ')} (${score})`;
}

const resultBanner = (game, readOnly) => h('div', { class: 'result' },
  h('strong', {}, resultText(game)),
  !readOnly && btn('Zapisz w historii', () => {
    store.archiveCurrent(state);
    view = 'home';
    commit();
  }));

function undoLast() {
  const game = state.current;
  const joined = game.players.at(-1).name;
  const step = store.undo(game);
  if (step.added) state.lastNames = game.players.map((p) => p.name);
  commit();
  toast(step.added ? `Cofnięto dodanie: ${joined}`
    : step.skip ? `Cofnięto pominięcie: ${game.players[game.turn.player].name}`
      : `Cofnięto: ${game.players[step.player].name}, ${getBox(step.box).name}`);
}

function skip() {
  const { name } = state.current.players[store.currentPlayer(state.current)];
  store.skipTurn(state.current);
  commit();
  toast(`Pominięto: ${name}. Nadrobi w swojej kolejce.`);
}

async function deleteGame(game) {
  if (!await ask('Usunąć tę grę z historii? Tego nie można cofnąć.', 'Usuń grę')) return;
  state.history = state.history.filter((g) => g.id !== game.id);
  view = 'home';
  commit();
}

// ---- entry panel ----

function openEntry(player, id) {
  const box = getBox(id);
  const upper = isUpper(id);
  const old = state.current.players[player].boxes[id];

  let dice = old?.dice ? [...old.dice] : old ? [] : [...(box.preset ?? [])];
  let first = old?.first ?? false;
  /** Text typed by hand; null while the dice decide the score. */
  let typed = old && !old.dice && old.value !== CROSSED ? String(old.value) : null;
  // In the upper section "no matching dice" is a real score, so it needs its own flag.
  let counted = Boolean(old?.dice);

  function readScore() {
    if (typed !== null) {
      const text = typed.trim().replace('−', '-');
      return /^-?\d{1,3}$/.test(text) ? Number(text) + 0 : null;
    }
    if (upper) return counted ? upperScore(box.face, dice.length) : null;
    return scoreDice(id, dice, first);
  }

  function finish(entry) {
    store.setBox(state.current, player, id, entry);
    $entry.close();
    commit();
    document.getElementById(`box-${player}-${id}`)?.focus({ preventScroll: true });
  }

  const slots = h('div', { class: 'slots' });
  const faces = h('div', { class: 'faces' }, [1, 2, 3, 4, 5, 6].map((face) =>
    h('button', {
      type: 'button', 'aria-label': `Dodaj kostkę ${face}`,
      onclick: () => { typed = null; dice.push(face); update(); },
    }, die(face))));
  const counts = h('div', { class: 'counts' }, [0, 1, 2, 3, 4, 5].map((n) =>
    h('button', {
      type: 'button',
      onclick: () => { typed = null; counted = true; dice = Array(n).fill(box.face); update(); },
    }, String(n), h('span', {}, signed(upperScore(box.face ?? 1, n))))));
  const firstBtn = h('button', {
    type: 'button', class: 'first',
    onclick: () => { first = !first; update(); },
  }, 'Z pierwszego rzutu (×2)');

  const input = h('input', {
    id: 'score', type: 'text', inputmode: 'numeric', autocomplete: 'off', maxlength: '4', enterkeyhint: 'done',
    onkeydown: (e) => {
      // Enter must not slip an impossible score past the warning.
      const score = readScore();
      if (e.key === 'Enter' && score && !isPossible(id, score)) { e.preventDefault(); input.blur(); }
    },
    oninput: () => { typed = input.value; dice = []; counted = false; first = false; update(); },
  });
  const minus = btn('±', () => {
    const text = input.value.replace('−', '-');
    typed = text.startsWith('-') ? text.slice(1) : `-${text}`;
    dice = []; counted = false;
    update();
    input.focus();
  }, '', { 'aria-label': 'Zmień znak' });
  const msg = h('p', { class: 'msg', role: 'status' });
  const saveBtn = h('button', { type: 'submit', class: 'btn main' });

  function update() {
    const score = readScore();
    if (upper) {
      [...counts.children].forEach((b, n) =>
        b.setAttribute('aria-pressed', String(typed === null && counted && dice.length === n)));
    } else {
      slots.replaceChildren(...[0, 1, 2, 3, 4].map((i) => dice[i]
        ? h('button', {
          type: 'button', 'aria-label': `Usuń kostkę ${dice[i]}`,
          onclick: () => { dice.splice(i, 1); update(); },
        }, die(dice[i]))
        : h('i')));
      for (const b of faces.children) b.disabled = dice.length === 5;
      firstBtn.setAttribute('aria-pressed', String(first));
      firstBtn.disabled = typed !== null && typed !== '';
    }

    if (typed === null) input.value = score === null ? '' : String(score);
    else if (input.value !== typed) input.value = typed;

    // A typed 0 in the lower section can only mean a crossed-out box.
    const crossing = !upper && score === 0;
    const impossible = score !== null && !crossing && !isPossible(id, score);
    let text = '';
    if (impossible) text = `${num(score)}: taki wynik nie jest tu możliwy. Sprawdź, czy to nie pomyłka.`;
    else if (crossing) text = '0 oznacza skreślenie pola.';
    else if (typed === null && !upper && dice.length === 5 && score === null) text = 'Te kostki nie pasują do tego pola.';
    else if (typed !== null && !upper) text = 'Wpisz wynik końcowy, już podwojony, jeśli był z pierwszego rzutu.';
    msg.textContent = text;
    msg.classList.toggle('bad', impossible || (typed === null && text !== ''));

    saveBtn.disabled = score === null;
    saveBtn.textContent = score === null ? 'Zapisz'
      : crossing ? 'Skreśl pole'
        : impossible ? `Zapisz ${num(score)} mimo to` : `Zapisz ${num(score)}`;
  }

  function submit(event) {
    event.preventDefault();
    const value = readScore();
    if (value === null) return;
    if (!upper && value === 0) finish({ value: CROSSED });
    else finish(typed === null ? { value, dice, first } : { value });
  }

  $entry.replaceChildren(h('form', { class: 'entry', onsubmit: submit, novalidate: true },
    h('header', {},
      h('div', {},
        h('h2', { id: 'entry-title' }, `${box.name}: ${state.current.players[player].name}`),
        h('p', { class: 'soft' }, upper ? `Ile kostek z liczbą ${box.face}?` : box.hint)),
      btn('✕', () => $entry.close(), 'close', { 'aria-label': 'Zamknij' })),
    upper ? counts : [slots, faces, firstBtn],
    h('div', { class: 'typed' }, h('label', { for: 'score' }, 'albo wpisz wynik'), upper && minus, input),
    msg,
    h('div', { class: 'actions' },
      !upper && btn('Skreśl', () => finish({ value: CROSSED }), 'danger'),
      old && btn('Wyczyść', () => finish(null)),
      saveBtn)));
  update();
  $entry.showModal();
  // Do not let the first control grab focus: on a tablet that could open the keyboard.
  $entry.querySelector('.close').focus();
  $entry.scrollTop = 0;
}

// Tapping outside the panel closes it.
$entry.addEventListener('click', (e) => {
  if (e.target !== $entry) return;
  const r = $entry.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) $entry.close();
});

// ---- start page ----

function renderHome() {
  const { current, history } = state;
  $app.replaceChildren(
    h('header', { class: 'bar' }, h('h1', {}, 'Kości')),
    warningBar() ?? '',
    h('main', { class: 'page' }, h('div', { class: 'cols' },
      h('div', {},
        installNotice(),
        damagedNotice(),
        current && h('section', {},
          h('h2', {}, store.isComplete(current) ? 'Gra czeka na zapisanie' : 'Gra w toku'),
          h('p', {}, current.players.map((p) => `${p.name} ${num(store.playerTotals(p).raz)}`).join(', ')),
          h('div', { class: 'row' },
            btn('Wróć do gry', () => go('game'), 'main'),
            !store.isComplete(current) && btn('Porzuć grę', abandon, 'danger')),
          !store.isComplete(current) && joinForm(current)),
        // During a game this list would look like the players of that game.
        (!current || store.isComplete(current)) && setupSection()),
      h('div', {},
        historySection(history),
        lookSection(),
        backupSection()))),
  );
}

async function abandon() {
  const { id } = state.current;
  if (!await ask('Porzucić grę w toku? Jej wyniki przepadną.', 'Porzuć grę')) return;
  if (state.current?.id !== id) return;
  draftJoin = '';
  state.current = null;
  commit();
}

/** Add a player to the game in progress. */
function joinForm(game) {
  const input = h('input', {
    id: 'join', type: 'text', placeholder: 'Imię', maxlength: '30',
    autocomplete: 'off', autocapitalize: 'words', enterkeyhint: 'done',
    value: draftJoin, oninput: () => { draftJoin = input.value; },
  });
  const error = h('p', { class: 'error', role: 'alert' });

  function join(event) {
    event.preventDefault();
    const name = input.value.trim();
    if (!name) { error.textContent = 'Wpisz imię gracza.'; return; }
    if (game.players.some((p) => store.nameKey(p.name) === store.nameKey(name))) {
      error.textContent = 'Gracz o tym imieniu już gra. Wpisz inne imię.';
      return;
    }
    store.addPlayer(game, name);
    draftJoin = '';
    state.lastNames = game.players.map((p) => p.name);
    view = 'game';
    commit();
    toast(`${name} dołącza do gry i nadrobi w swojej kolejce.`);
  }

  return h('form', { class: 'join', onsubmit: join, novalidate: true },
    h('label', { for: 'join' }, 'Dodaj gracza do tej gry'),
    h('div', { class: 'row' }, input, h('button', { type: 'submit', class: 'btn' }, 'Dodaj')),
    error);
}

function setupSection() {
  const list = h('ol', { class: 'names' });
  const error = h('p', { class: 'error', role: 'alert' });

  /** After any change: remember what is typed; the first player cannot move up. */
  function changed() {
    const rows = [...list.children];
    draftNames = rows.map((r) => r.querySelector('input').value);
    rows.forEach((r, i) => { r.querySelector('.up').disabled = i === 0; });
  }

  function addRow(name = '', focus = false) {
    const input = h('input', {
      type: 'text', 'aria-label': 'Imię gracza', placeholder: 'Imię', maxlength: '30',
      autocomplete: 'off', autocapitalize: 'words', enterkeyhint: 'next', value: name,
      oninput: changed,
      onkeydown: (e) => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        const next = row.nextElementSibling?.querySelector('input');
        if (next) next.focus();
        else if (input.value.trim()) addRow('', true);
      },
    });
    const row = h('li', {},
      input,
      btn('↑', () => { row.previousElementSibling?.before(row); changed(); }, 'up', { 'aria-label': 'Przesuń wyżej' }),
      btn('✕', () => { row.remove(); if (!list.children.length) addRow(); changed(); }, '', { 'aria-label': 'Usuń gracza' }));
    list.append(row);
    changed();
    if (focus) input.focus();
  }

  const typed = draftNames?.some((n) => n.trim()) ? draftNames : null;
  const names = typed ?? (state.lastNames.length ? state.lastNames : ['', '']);
  names.forEach((n) => addRow(n));

  function start() {
    const entered = [...list.querySelectorAll('input')].map((i) => i.value.trim()).filter(Boolean);
    if (!entered.length) { error.textContent = 'Wpisz imię co najmniej jednego gracza.'; return; }
    if (new Set(entered.map(store.nameKey)).size < entered.length) {
      error.textContent = 'Dwóch graczy ma to samo imię. Zmień jedno z nich.';
      return;
    }
    // This form is offered only when there is no game or it is finished.
    if (state.current) store.archiveCurrent(state);
    state.current = store.newGame(entered);
    state.lastNames = entered;
    draftNames = null;
    view = 'game';
    commit();
    navigator.storage?.persist?.().catch(() => {});
  }

  return h('section', {},
    h('h2', {}, 'Nowa gra'),
    h('p', { class: 'soft' }, 'Wpisz graczy w kolejności rzucania.'),
    list, error,
    h('div', { class: 'row' },
      btn('Dodaj gracza', () => addRow('', true)),
      btn('Zacznij grę', start, state.current ? '' : 'main')));
}

function historySection(history) {
  if (!history.length) {
    return h('section', {}, h('h2', {}, 'Historia'),
      h('p', { class: 'soft' }, 'Tu pojawią się skończone gry i liczba wygranych.'));
  }
  return h('section', {},
    h('h2', {}, 'Wygrane'),
    h('table', { class: 'wins' },
      h('thead', {}, h('tr', {}, ['Gracz', 'Wygrane', 'Gry', 'Rekord'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, store.standings(history).map((r) =>
        h('tr', {}, h('td', {}, r.name), h('td', {}, String(r.wins)), h('td', {}, String(r.games)), h('td', {}, num(r.best)))))),
    h('h2', {}, 'Historia'),
    h('ul', { class: 'games' }, history.map((g) => h('li', {},
      h('button', { type: 'button', onclick: () => go(g) }, resultText(g), h('span', {}, date(g.finishedAt)))))));
}

// ---- look ----

function lookSection() {
  const { get, set } = window.kosciTheme;
  const options = [['auto', 'Jak w tablecie'], ['light', 'Jasny'], ['dark', 'Ciemny']];
  const buttons = options.map(([value, text]) => btn(text, () => { set(value); mark(); }));
  const mark = () => buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(options[i][0] === get())));
  mark();
  return h('section', {},
    h('h2', { id: 'look' }, 'Wygląd'),
    h('div', { class: 'choice', role: 'group', 'aria-labelledby': 'look' }, buttons));
}

// ---- backup ----

const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const stamp = () => new Date().toLocaleString('sv-SE').slice(0, 16).replace(' ', '-').replace(':', '');

const exportBackup = () => shareFile(
  new File([store.exportBackup(state)], `kosci-kopia-${stamp()}.json`, { type: 'application/json' }));

async function shareFile(file) {
  // Home-screen apps on iPad handle downloads poorly; the share sheet can save to Files.
  if (isIOS && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(file);
  const link = h('a', { href: url, download: file.name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function importFile(file) {
  let result;
  let text;
  try {
    text = await file.text();
    result = store.importBackup(state, text);
  } catch {
    toast('To nie jest poprawna kopia zapasowa. Nic nie zmieniono.');
    return;
  }
  commit();
  if (result.conflict && await ask('Kopia zawiera skończoną wersję gry, która tu jest w toku. Zastąpić ją wersją z kopii?', 'Zastąp')) {
    const { added } = result;
    result = store.importBackup(state, text, true);
    result.added += added;
    commit();
  }
  toast([
    `Dodane gry: ${result.added}.`,
    result.restoredCurrent && 'Przywrócono grę w toku.',
    result.skippedCurrent && 'Gra w toku z kopii została pominięta.',
  ].filter(Boolean).join(' '));
}

function backupSection() {
  const picker = h('input', {
    type: 'file', accept: '.json,application/json', hidden: true, id: 'backup-file',
    onchange: () => {
      const [file] = picker.files;
      picker.value = ''; // so that the same file can be chosen again
      if (file) importFile(file);
    },
  });
  return h('section', {},
    h('h2', {}, 'Kopia zapasowa'),
    h('p', { class: 'soft' }, 'Wyniki są tylko na tym urządzeniu. Co jakiś czas zapisz kopię do pliku. Wczytanie kopii dodaje brakujące gry i niczego nie usuwa.'),
    h('div', { class: 'row' }, btn('Zapisz kopię', exportBackup), btn('Wczytaj kopię', () => picker.click()), picker));
}

function damagedNotice() {
  const copies = store.damagedCopies(storage);
  if (!copies.length) return null;
  return h('div', { class: 'notice' },
    h('p', {}, 'Części zapisanych danych nie udało się odczytać. Aplikacja zachowała to, co się dało, a oryginał możesz zapisać do pliku.'),
    h('div', { class: 'row' },
      btn('Zapisz oryginał', () => shareFile(
        new File([copies.join('\n\n')], `kosci-uszkodzone-${stamp()}.txt`, { type: 'text/plain' }))),
      btn('Usuń oryginał', async () => {
        if (!await ask('Usunąć nieodczytane dane? Tego nie można cofnąć.', 'Usuń')) return;
        store.dropDamagedCopies(storage);
        render();
      }, 'danger')));
}

// ---- install ----

const installed = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

function installNotice() {
  if (installed()) return null;
  if (isIOS) {
    return h('p', { class: 'notice' },
      h('strong', {}, 'Dodaj Kości do ekranu początkowego, zanim zaczniesz grać. '),
      'W Safari stuknij Udostępnij, potem „Do ekranu początkowego”, i otwieraj grę z ikony. Bez tego iPad może skasować wyniki po około tygodniu bez gry. Aplikacja z ikony ma osobne dane, więc wcześniejsze wyniki przenieś kopią zapasową.');
  }
  if (!installPrompt) return null;
  return h('div', { class: 'notice row' },
    h('p', {}, 'Zainstaluj Kości na ekranie głównym, żeby grać na pełnym ekranie i bez internetu.'),
    btn('Zainstaluj', async () => {
      const prompt = installPrompt;
      installPrompt = null;
      await prompt.prompt();
      if (view === 'home') render();
    }, 'main'));
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  // Do not redraw over names being typed.
  if (view === 'home' && document.activeElement?.tagName !== 'INPUT') render();
});

// Another tab changed the data: follow it instead of overwriting it later.
window.addEventListener('storage', (e) => {
  if (!store.isOurKey(e.key)) return;
  if ($entry.open) $entry.close();
  // An open question may be about a game that is no longer there.
  if ($ask.open) $ask.close();
  state = store.load(storage);
  render();
});

navigator.serviceWorker?.register('sw.js').catch(() => {});
render();
