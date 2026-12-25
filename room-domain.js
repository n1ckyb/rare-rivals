import { QUESTIONS, evaluateAnswer, normalizeAnswer } from './questions.js';
import { pickQuestions } from './engine.js';

const ROOM_LIFETIME_MS = 2 * 60 * 60 * 1000;
const TURN_MS = 30_000;
const ROUND_COUNT = 5;

export class DomainError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'DomainError';
    this.status = status;
    this.code = code;
  }
}

function fail(status, code, message) {
  throw new DomainError(status, code, message);
}

function validNow(now) {
  if (typeof now !== 'number' || !Number.isFinite(now) || now < 0) {
    fail(400, 'INVALID_TIME', 'The server time must be a finite timestamp.');
  }
}

function validName(name) {
  if (typeof name !== 'string') fail(400, 'INVALID_NAME', 'Enter a player name.');
  const cleaned = name.trim();
  if (!cleaned || cleaned.length > 20 || /[\u0000-\u001f\u007f]/u.test(cleaned)) {
    fail(400, 'INVALID_NAME', 'Player names must contain 1–20 characters.');
  }
  return cleaned;
}

function validToken(token) {
  if (typeof token !== 'string' || !token || token.length > 256) {
    fail(403, 'UNAUTHORIZED', 'This player session is not valid for this room.');
  }
  return token;
}

function authorize(room, token) {
  validToken(token);
  const index = room.players.findIndex(player => player.token === token);
  if (index === -1) fail(403, 'UNAUTHORIZED', 'This player session is not valid for this room.');
  return index;
}

function questionView(question, includeAnswers = false) {
  const visible = {
    id: question.id,
    prompt: question.prompt,
    category: question.category,
    hint: question.hint ?? '',
  };
  if (includeAnswers) {
    visible.answers = question.answers.map(answer => ({
      label: answer.label,
      aliases: [...(answer.aliases ?? [])],
      points: answer.points,
    }));
  }
  return visible;
}

function selectQuestions(bank, mode, previousIds = []) {
  let pool = bank.filter(question => !previousIds.includes(question.id));
  if (pool.filter(question => mode !== 'world' || question.category === 'World').length < ROUND_COUNT) {
    pool = bank;
  }
  const selected = pickQuestions(pool, { mode, count: ROUND_COUNT });
  if (selected.length !== ROUND_COUNT) {
    fail(500, 'INSUFFICIENT_QUESTIONS', 'Five different questions are required for this game mode.');
  }
  return selected;
}

export function createRoom({ code, name, token, mode = 'mix', timed = true, now = Date.now(), questions = QUESTIONS }) {
  validNow(now);
  if (typeof code !== 'string' || !/^[a-z0-9]{4,12}$/iu.test(code)) {
    fail(400, 'INVALID_CODE', 'Room codes must contain 4–12 letters or numbers.');
  }
  if (mode !== 'mix' && mode !== 'world') fail(400, 'INVALID_MODE', 'Choose mixed trivia or geography.');
  if (typeof timed !== 'boolean') fail(400, 'INVALID_TIMER', 'The timer setting must be true or false.');
  const playerName = validName(name);
  validToken(token);
  if (!Array.isArray(questions)) fail(500, 'INVALID_QUESTIONS', 'The question bank is unavailable.');
  const questionBank = questions.map(question => questionView(question, true));
  return {
    code: code.toUpperCase(),
    generation: 0,
    roundIndex: 0,
    rounds: ROUND_COUNT,
    phase: 'lobby',
    mode,
    timed,
    players: [{ name: playerName, token, score: 0 }],
    ready: [false, false],
    submissions: [null, null],
    history: [],
    questions: selectQuestions(questionBank, mode),
    // The shared production bank is imported, not copied into every stored room.
    // Only injected fixture banks need to survive a serialized room round trip.
    ...(questions === QUESTIONS ? {} : { questionBank }),
    deadline: null,
    expiresAt: now + ROOM_LIFETIME_MS,
  };
}

/** Join retries using the same token retain that player's original seat. */
export function joinRoom(room, { name, token, now = Date.now() }) {
  validNow(now);
  const playerName = validName(name);
  validToken(token);
  advanceTime(room, now);
  if (room.phase === 'closed') fail(410, 'ROOM_CLOSED', room.reason || 'This room has closed.');
  if (room.players.some(player => player.token === token)) return room;
  if (room.players.length >= 2) fail(409, 'ROOM_FULL', 'This room already has two players.');
  room.players.push({ name: playerName, token, score: 0 });
  room.phase = 'ready';
  room.ready = [false, false];
  return room;
}

function beginAnswer(room, now) {
  room.phase = 'answer';
  room.ready = [true, true];
  room.submissions = [null, null];
  room.deadline = room.timed ? now + TURN_MS : null;
}

function reveal(room) {
  const question = room.questions[room.roundIndex];
  const submissions = room.submissions.map((submission, playerIndex) => {
    const answer = submission?.answer ?? '';
    const evaluated = answer ? evaluateAnswer(question, answer) : { valid: false, label: 'Passed', points: 0 };
    return {
      playerIndex,
      answer,
      valid: evaluated.valid === true,
      label: evaluated.label || answer || 'Passed',
      points: evaluated.valid ? evaluated.points : 0,
    };
  });
  const collision = submissions[0].valid && submissions[1].valid
    && normalizeAnswer(submissions[0].label) === normalizeAnswer(submissions[1].label);
  if (collision) submissions.forEach(submission => { submission.points = 0; });
  submissions.forEach(submission => { room.players[submission.playerIndex].score += submission.points; });
  room.history.push({ question: questionView(question, true), submissions, collision, roundIndex: room.roundIndex });
  room.phase = 'reveal';
  room.ready = [false, false];
  room.deadline = null;
}

/** Polling and actions both enforce the same absolute server deadline. */
export function advanceTime(room, now = Date.now()) {
  validNow(now);
  if (room.phase === 'closed') return room;
  if (now >= room.expiresAt) {
    room.phase = 'closed';
    room.reason = 'This room expired after two hours.';
    room.closedByIndex = null;
    room.deadline = null;
    return room;
  }
  if (room.phase === 'answer' && room.deadline !== null && now >= room.deadline) {
    room.submissions = room.submissions.map((submission, playerIndex) => submission ?? { playerIndex, answer: '' });
    reveal(room);
  }
  return room;
}

function requireRevision(room, generation, roundIndex) {
  if (!Number.isInteger(generation) || !Number.isInteger(roundIndex) || generation < 0 || roundIndex < 0) {
    fail(400, 'MISSING_REVISION', 'Send the current game generation and round index.');
  }
  if (generation !== room.generation || roundIndex !== room.roundIndex) {
    fail(409, 'STALE_ACTION', 'This game has moved on. Refresh the room before playing.');
  }
}

function requirePhase(room, phase) {
  if (room.phase !== phase) fail(409, 'WRONG_PHASE', `This action is only available during ${phase}.`);
}

/**
 * Mutates one authoritative room. The store must serialize concurrent updates.
 * Save deadline transitions even when a later action is rejected with DomainError.
 */
export function applyRoomAction(room, token, payload, now = Date.now()) {
  validNow(now);
  const playerIndex = authorize(room, token);
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    fail(400, 'INVALID_ACTION', 'Send a valid room action.');
  }
  const { action, generation, roundIndex } = payload;
  if (!['ready', 'answer', 'next', 'rematch', 'leave'].includes(action)) {
    fail(400, 'INVALID_ACTION', 'That room action is not recognized.');
  }
  if (action !== 'leave') requireRevision(room, generation, roundIndex);
  advanceTime(room, now);
  if (action === 'leave') {
    if (room.phase !== 'closed') {
      room.phase = 'closed';
      room.reason = `${room.players[playerIndex].name} left the duel.`;
      room.closedByIndex = playerIndex;
      room.deadline = null;
    }
    return room;
  }
  if (room.phase === 'closed') fail(410, 'ROOM_CLOSED', room.reason || 'This room has closed.');

  if (action === 'ready') {
    // Initial readiness can be retried after the first round has already revealed.
    if (room.roundIndex === 0 && ['answer', 'reveal'].includes(room.phase)) return room;
    requirePhase(room, 'ready');
    room.ready[playerIndex] = true;
    if (room.ready.every(Boolean)) beginAnswer(room, now);
    return room;
  }

  if (action === 'answer') {
    if (typeof payload.answer !== 'string' || payload.answer.length > 100) {
      fail(400, 'INVALID_ANSWER', 'Answers must be text of at most 100 characters.');
    }
    const answer = payload.answer.trim();
    const previous = room.submissions[playerIndex];
    if (previous) {
      if (previous.answer === answer) return room;
      fail(409, 'ANSWER_LOCKED', 'Your answer is already locked and cannot be changed.');
    }
    requirePhase(room, 'answer');
    room.submissions[playerIndex] = { playerIndex, answer };
    if (room.submissions.every(Boolean)) reveal(room);
    return room;
  }

  if (action === 'next') {
    // The final acknowledgement can be safely retried after results appeared.
    if (room.phase === 'results') return room;
    requirePhase(room, 'reveal');
    room.ready[playerIndex] = true;
    if (room.ready.every(Boolean)) {
      if (room.roundIndex + 1 === room.rounds) {
        room.phase = 'results';
        room.ready = [false, false];
      } else {
        room.roundIndex += 1;
        beginAnswer(room, now);
      }
    }
    return room;
  }

  requirePhase(room, 'results');
  room.ready[playerIndex] = true;
  if (room.ready.every(Boolean)) {
    room.questions = selectQuestions(room.questionBank ?? QUESTIONS, room.mode, room.questions.map(question => question.id));
    room.generation += 1;
    room.roundIndex = 0;
    room.phase = 'ready';
    room.ready = [false, false];
    room.submissions = [null, null];
    room.history = [];
    room.deadline = null;
    room.players.forEach(player => { player.score = 0; });
  }
  return room;
}

/** Explicit whitelist: never serialize the room object directly to a client. */
export function roomSnapshot(room, token, now = Date.now()) {
  const me = authorize(room, token);
  advanceTime(room, now);
  const snapshot = {
    code: room.code,
    mode: room.mode,
    timed: room.timed,
    generation: room.generation,
    roundIndex: room.roundIndex,
    rounds: room.rounds,
    phase: room.phase,
    players: room.players.map(player => ({ name: player.name, score: player.score })),
    me,
    ready: [...room.ready],
    locked: room.submissions.map(Boolean),
    serverNow: now,
    deadline: room.deadline,
    question: room.phase === 'answer' ? questionView(room.questions[room.roundIndex]) : null,
    history: room.history.map(row => ({
      question: questionView(row.question, true),
      submissions: row.submissions.map(submission => ({
        playerIndex: submission.playerIndex,
        answer: submission.answer,
        valid: submission.valid,
        label: submission.label,
        points: submission.points,
      })),
      collision: row.collision,
      roundIndex: row.roundIndex,
    })),
  };
  if (room.phase === 'closed') {
    snapshot.reason = room.reason;
    snapshot.closedByIndex = room.closedByIndex;
  }
  return snapshot;
}
