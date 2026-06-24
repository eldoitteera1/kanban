// Action Board — turn meeting notes into kanban cards.
// Zero dependencies, single classic script (no modules, so it works from file://).

// ---- Safe storage ----------------------------------------------------------
// Browsers throw on localStorage under file://; never let that kill the app.
const safeStore = {
  get(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  },
  set(key, val) {
    try { localStorage.setItem(key, val); } catch (e) { /* ignore */ }
  },
};

const STORAGE_KEY = 'kanbanBoard';
const STATUSES = ['todo', 'doing', 'done'];

// ---- State -----------------------------------------------------------------
// card = { id, text, owner: string|null, status, createdAt }
let cards = [];

function load() {
  const raw = safeStore.get(STORAGE_KEY);
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      cards = parsed.filter((c) => c && typeof c.text === 'string' && STATUSES.includes(c.status));
    }
  } catch (e) { /* corrupt store — start fresh */ }
}

function save() {
  safeStore.set(STORAGE_KEY, JSON.stringify(cards));
}

function uid() {
  return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// ---- DOM refs --------------------------------------------------------------
const el = {
  notes: document.getElementById('notes'),
  extract: document.getElementById('extract'),
  clearNotes: document.getElementById('clear-notes'),
  clearBoard: document.getElementById('clear-board'),
  status: document.getElementById('extract-status'),
  cols: {
    todo: document.getElementById('col-todo'),
    doing: document.getElementById('col-doing'),
    done: document.getElementById('col-done'),
  },
  counts: {
    todo: document.getElementById('count-todo'),
    doing: document.getElementById('count-doing'),
    done: document.getElementById('count-done'),
  },
};

// ---- Extraction heuristics -------------------------------------------------
const ACTION_VERBS = [
  'send', 'email', 'call', 'schedule', 'review', 'prepare', 'draft', 'create',
  'update', 'fix', 'write', 'share', 'set up', 'setup', 'follow up', 'followup',
  'investigate', 'confirm', 'finalize', 'finalise', 'contact', 'book', 'organize',
  'organise', 'assign', 'add', 'remove', 'check', 'plan', 'reach out', 'sync',
  'ping', 'collect', 'gather', 'submit', 'deliver', 'present', 'document',
];

const PREFIX_RE = /^(action item|action|todo|to-do|task|ai|follow[- ]?up|next steps?|next step)\s*[:\-]\s*/i;
const CHECKBOX_RE = /^\[\s*[xX]?\s*\]\s*/;
const BULLET_RE = /^(\s*[-*•]\s+|\s*\d+[.)]\s+)/;
const VERB_RE = new RegExp('^(' + ACTION_VERBS.join('|') + ')\\b', 'i');
// "Sam to send…", "Maria will follow up…"
const ASSIGN_RE = /^([A-Z][a-zA-Z]+)\s+(?:to|will|should|needs to|is going to)\s+(.+)/;
const MENTION_RE = /@([A-Za-z][\w.-]*)/;

// Strip a trailing owner marker like "(Sam)" left at the end of a line.
function cleanText(t) {
  return t.replace(/\s+/g, ' ').trim().replace(/[\s,;:.\-]+$/, '').trim();
}

// Decide whether a raw line is an action item; return { text, owner } or null.
function parseLine(rawLine) {
  let line = rawLine.replace(/\t/g, ' ').trim();
  if (!line) return null;

  let owner = null;
  let isAction = false;

  // 1) Strip a leading bullet / number marker (purely cosmetic).
  line = line.replace(BULLET_RE, '');

  // 2) Checkbox markers are a strong signal.
  if (CHECKBOX_RE.test(line)) {
    isAction = true;
    line = line.replace(CHECKBOX_RE, '');
  }

  // 3) Explicit prefixes (Action:, TODO:, Task:, Follow up: …).
  if (PREFIX_RE.test(line)) {
    isAction = true;
    line = line.replace(PREFIX_RE, '');
  }

  // 4) @mention owner anywhere in the line.
  const mention = line.match(MENTION_RE);
  if (mention) {
    owner = mention[1];
    isAction = true;
    line = line.replace(MENTION_RE, '').trim();
  }

  // 5) "Name to/will <verb> …" assignment pattern.
  const assign = line.match(ASSIGN_RE);
  if (assign && VERB_RE.test(assign[2])) {
    owner = owner || assign[1];
    line = assign[2];
    isAction = true;
  }

  // 6) Starts with an action verb.
  if (!isAction && VERB_RE.test(line)) {
    isAction = true;
  }

  if (!isAction) return null;

  const text = cleanText(line);
  if (!text) return null;
  return { text, owner };
}

// Returns { added, duplicates }.
function extractActionItems(text) {
  const lines = String(text).split(/\r?\n/);
  const existing = new Set(cards.map((c) => c.text.toLowerCase()));
  let added = 0;
  let duplicates = 0;

  for (const raw of lines) {
    const item = parseLine(raw);
    if (!item) continue;
    const key = item.text.toLowerCase();
    if (existing.has(key)) { duplicates++; continue; }
    existing.add(key);
    cards.push({
      id: uid(),
      text: item.text,
      owner: item.owner || null,
      status: 'todo',
      createdAt: Date.now(),
    });
    added++;
  }
  return { added, duplicates };
}

// ---- Rendering -------------------------------------------------------------
function statusIndex(status) { return STATUSES.indexOf(status); }

function makeCard(card) {
  const node = document.createElement('div');
  node.className = 'card';
  node.draggable = true;
  node.dataset.id = card.id;

  const text = document.createElement('div');
  text.className = 'card-text';
  text.textContent = card.text;
  node.appendChild(text);

  if (card.owner) {
    const owner = document.createElement('span');
    owner.className = 'owner';
    owner.textContent = '@' + card.owner;
    node.appendChild(owner);
  }

  const actions = document.createElement('div');
  actions.className = 'card-actions';
  const idx = statusIndex(card.status);

  const left = document.createElement('button');
  left.textContent = '◀';
  left.title = 'Move left';
  left.style.visibility = idx > 0 ? 'visible' : 'hidden';
  left.addEventListener('click', () => moveCard(card.id, -1));

  const right = document.createElement('button');
  right.textContent = '▶';
  right.title = 'Move right';
  right.style.visibility = idx < STATUSES.length - 1 ? 'visible' : 'hidden';
  right.addEventListener('click', () => moveCard(card.id, +1));

  const spacer = document.createElement('span');
  spacer.className = 'spacer';

  const del = document.createElement('button');
  del.className = 'del';
  del.textContent = '✕';
  del.title = 'Delete';
  del.addEventListener('click', () => deleteCard(card.id));

  actions.append(left, right, spacer, del);
  node.appendChild(actions);

  // Drag handlers.
  node.addEventListener('dragstart', (e) => {
    node.classList.add('dragging');
    e.dataTransfer.setData('text/plain', card.id);
    e.dataTransfer.effectAllowed = 'move';
  });
  node.addEventListener('dragend', () => node.classList.remove('dragging'));

  // Inline edit: double-click the text.
  text.addEventListener('dblclick', () => startEdit(text, card.id));

  return node;
}

function render() {
  for (const status of STATUSES) {
    const col = el.cols[status];
    col.innerHTML = '';
    const items = cards.filter((c) => c.status === status);
    for (const card of items) col.appendChild(makeCard(card));
    el.counts[status].textContent = items.length;
  }
}

// ---- Card mutations --------------------------------------------------------
function findCard(id) { return cards.find((c) => c.id === id); }

function moveCard(id, dir) {
  const card = findCard(id);
  if (!card) return;
  const next = statusIndex(card.status) + dir;
  if (next < 0 || next >= STATUSES.length) return;
  card.status = STATUSES[next];
  save();
  render();
}

function setStatus(id, status) {
  const card = findCard(id);
  if (!card || !STATUSES.includes(status) || card.status === status) return;
  card.status = status;
  save();
  render();
}

function deleteCard(id) {
  cards = cards.filter((c) => c.id !== id);
  save();
  render();
}

function startEdit(textEl, id) {
  textEl.contentEditable = 'true';
  textEl.focus();
  // Place caret at end.
  const range = document.createRange();
  range.selectNodeContents(textEl);
  range.collapse(false);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);

  const commit = () => {
    textEl.contentEditable = 'false';
    const card = findCard(id);
    if (!card) return;
    const val = cleanText(textEl.textContent);
    if (val) { card.text = val; } else { textEl.textContent = card.text; }
    save();
    render();
  };

  textEl.addEventListener('blur', commit, { once: true });
  textEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); textEl.blur(); }
    if (e.key === 'Escape') { textEl.textContent = findCard(id).text; textEl.blur(); }
  });
}

// ---- Column drop targets ---------------------------------------------------
for (const status of STATUSES) {
  const col = el.cols[status];
  col.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    col.classList.add('drag-over');
  });
  col.addEventListener('dragleave', () => col.classList.remove('drag-over'));
  col.addEventListener('drop', (e) => {
    e.preventDefault();
    col.classList.remove('drag-over');
    const id = e.dataTransfer.getData('text/plain');
    if (id) setStatus(id, status);
  });
}

// ---- Intake actions --------------------------------------------------------
el.extract.addEventListener('click', () => {
  const { added, duplicates } = extractActionItems(el.notes.value);
  save();
  render();
  if (added === 0 && duplicates === 0) {
    el.status.textContent = 'No action items found. Try lines like "Action: …" or "@name to send …".';
  } else {
    let msg = `Added ${added} action item${added === 1 ? '' : 's'}.`;
    if (duplicates) msg += ` Skipped ${duplicates} duplicate${duplicates === 1 ? '' : 's'}.`;
    el.status.textContent = msg;
  }
});

el.clearNotes.addEventListener('click', () => {
  el.notes.value = '';
  el.status.textContent = '';
  el.notes.focus();
});

el.clearBoard.addEventListener('click', () => {
  if (cards.length === 0) return;
  if (!confirm('Delete all cards on the board? This cannot be undone.')) return;
  cards = [];
  save();
  render();
  el.status.textContent = 'Board cleared.';
});

// ---- Init ------------------------------------------------------------------
load();
render();
