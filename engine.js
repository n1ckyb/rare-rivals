import { evaluateAnswer, normalizeAnswer } from './questions.js';

/** Deduplicate both identifiers and wording so a match never repeats a prompt. */
function uniqueQuestions(questions, mode) {
  if (!Array.isArray(questions)) throw new TypeError('Questions must be an array.');
  const seenIds = new Set();
  const seenPrompts = new Set();
  return questions.filter((question) => {
    if (!question || typeof question.prompt !== 'string') return false;
    if (mode === 'world' && question.category?.toLowerCase() !== 'world') return false;
    const prompt = normalizeAnswer(question.prompt);
    const id = question.id == null ? null : String(question.id);
    if (!prompt || seenPrompts.has(prompt) || (id !== null && seenIds.has(id))) return false;
    seenPrompts.add(prompt);
    if (id !== null) seenIds.add(id);
    return true;
  });
}

// Reproducible shuffle for daily sets. This generator is only for game selection.
function seededRandom(seed) {
  let state = 2166136261;
  for (const character of String(seed)) {
    state ^= character.codePointAt(0);
    state = Math.imul(state, 16777619);
  }
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/** Select without replacement. Pass a seed for a reproducible daily match. */
export function pickQuestions(all, { mode = 'mix', count = 5, seed } = {}) {
  const pool = uniqueQuestions(all, mode);
  if (!Number.isInteger(count) || count < 0) {
    throw new RangeError('Question count must be a non-negative integer.');
  }
  const random = seed == null ? Math.random : seededRandom(seed);
  for (let index = pool.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [pool[index], pool[other]] = [pool[other], pool[index]];
  }
  return pool.slice(0, count);
}

/** Keep the supplied question order; call pickQuestions first to shuffle it. */
export function createMatch({
  questions,
  players = ['Player 1', 'Player 2'],
  rounds = 5,
  mode = 'mix',
}) {
  if (!Array.isArray(players) || players.length !== 2) {
    throw new RangeError('A head-to-head match needs exactly two players.');
  }
  if (!Number.isInteger(rounds) || rounds < 1) {
    throw new RangeError('A match needs at least one round.');
  }
  const selectedQuestions = uniqueQuestions(questions, mode).slice(0, rounds);
  if (selectedQuestions.length === 0) {
    throw new RangeError('No questions are available for this match.');
  }
  return {
    players: players.map((name, index) => ({
      name: String(name ?? '').trim() || `Player ${index + 1}`,
      score: 0,
    })),
    questions: selectedQuestions,
    rounds: selectedQuestions.length,
    mode,
    currentRound: 0,
    turn: 0,
    submissions: [],
    history: [],
    phase: 'handoff',
  };
}

function requirePhase(match, expected) {
  if (!match || match.phase !== expected) {
    throw new Error(`This action requires the ${expected} phase.`);
  }
}

/** Only this transition reveals a prompt to the active player. */
export function startTurn(match) {
  requirePhase(match, 'handoff');
  match.phase = 'answer';
  return match;
}

/** A blank answer also represents a pass or an expired timer. */
export function submitAnswer(match, text) {
  requirePhase(match, 'answer');
  const answer = String(text ?? '').trim();
  const evaluated = answer
    ? evaluateAnswer(match.questions[match.currentRound], answer)
    : { valid: false, label: 'Passed', points: 0 };
  const valid = evaluated.valid === true;
  const submission = {
    playerIndex: match.turn,
    answer,
    valid,
    label: evaluated.label || answer || 'Passed',
    points: valid ? Math.max(0, Number(evaluated.points) || 0) : 0,
  };
  match.submissions.push(submission);

  if (match.turn === 0) {
    match.turn = 1;
    match.phase = 'handoff';
    return match;
  }

  const [first, second] = match.submissions;
  const collision = first.valid && second.valid
    && normalizeAnswer(first.label) === normalizeAnswer(second.label);
  if (collision) {
    first.points = 0;
    second.points = 0;
  }
  for (const entry of match.submissions) {
    match.players[entry.playerIndex].score += entry.points;
  }
  match.history.push({
    question: match.questions[match.currentRound],
    submissions: match.submissions.map((entry) => ({ ...entry })),
    collision,
  });
  match.phase = 'reveal';
  return match;
}

/** Advance after both answers have been revealed, or finish the match. */
export function nextRound(match) {
  requirePhase(match, 'reveal');
  if (match.currentRound + 1 >= match.questions.length) {
    match.phase = 'results';
    return match;
  }
  match.currentRound += 1;
  match.turn = 0;
  match.submissions = [];
  match.phase = 'handoff';
  return match;
}
