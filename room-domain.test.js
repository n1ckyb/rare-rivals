import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DomainError, createRoom, joinRoom, applyRoomAction, advanceTime, roomSnapshot,
} from './room-domain.js';

const HOST = 'host-private-session-token';
const GUEST = 'guest-private-session-token';
const NOW = 1_000;
const bank = Array.from({ length: 12 }, (_, index) => ({
  id: `test-${index}`,
  category: index < 8 ? 'World' : 'Nature',
  prompt: `Private prompt number ${index}.`,
  hint: `Private hint number ${index}.`,
  answers: [
    { label: 'Alpha', points: 20, aliases: ['A'] },
    { label: 'Beta', points: 100, aliases: ['B', 'Béta'] },
  ],
  unrelatedSecret: 'question-metadata-must-not-leak',
}));

function create(options = {}) {
  return createRoom({ code: 'DUEL42', name: 'Alex', token: HOST, now: NOW, questions: bank, timed: false, ...options });
}

function action(room, token, type, answer, now = NOW + 10) {
  return applyRoomAction(room, token, {
    action: type, answer, generation: room.generation, roundIndex: room.roundIndex,
  }, now);
}

function joined(options = {}) {
  const room = create(options);
  joinRoom(room, { name: 'Sam', token: GUEST, now: NOW + 1 });
  return room;
}

function started(options = {}, now = NOW + 2) {
  const room = joined(options);
  action(room, HOST, 'ready', undefined, now);
  action(room, GUEST, 'ready', undefined, now);
  return room;
}

function errorCode(code, status) {
  return error => error instanceof DomainError && error.code === code && (!status || error.status === status);
}

function assertNoSessionSecrets(snapshot) {
  const serialized = JSON.stringify(snapshot);
  assert.ok(!serialized.includes(HOST));
  assert.ok(!serialized.includes(GUEST));
  assert.ok(!serialized.includes('question-metadata-must-not-leak'));
  const walk = value => {
    if (!value || typeof value !== 'object') return;
    assert.ok(!Object.hasOwn(value, 'token'));
    assert.ok(!Object.hasOwn(value, 'questionBank'));
    assert.ok(!Object.hasOwn(value, 'questions'));
    Object.values(value).forEach(walk);
  };
  walk(snapshot);
}

test('lobby and ready snapshots disclose no prompt, answer bank, or session token', () => {
  const room = create();
  const lobby = roomSnapshot(room, HOST, NOW);
  assert.equal(lobby.phase, 'lobby');
  assert.equal(lobby.me, 0);
  assert.equal(lobby.rounds, 5);
  assert.equal(lobby.generation, 0);
  assert.equal(lobby.question, null);
  assert.deepEqual(lobby.history, []);
  assert.deepEqual(lobby.players, [{ name: 'Alex', score: 0 }]);
  assert.deepEqual(lobby.ready, [false, false]);
  assert.deepEqual(lobby.locked, [false, false]);
  assertNoSessionSecrets(lobby);
  for (const question of bank) {
    assert.ok(!JSON.stringify(lobby).includes(question.prompt));
    assert.ok(!JSON.stringify(lobby).includes(question.hint));
  }
  assert.ok(!JSON.stringify(lobby).includes('Alpha'));
  joinRoom(room, { name: 'Sam', token: GUEST, now: NOW + 1 });
  const ready = roomSnapshot(room, GUEST, NOW + 2);
  assert.equal(ready.phase, 'ready');
  assert.equal(ready.me, 1);
  assert.equal(ready.question, null);
  assert.deepEqual(ready.players.map(player => player.score), [0, 0]);
  assertNoSessionSecrets(ready);
});

test('both ready acknowledgments start one shared deadline and only expose the active prompt', () => {
  const room = joined({ timed: true });
  action(room, HOST, 'ready', undefined, 2_000);
  action(room, HOST, 'ready', undefined, 3_000);
  assert.equal(room.phase, 'ready');
  assert.deepEqual(room.ready, [true, false]);
  assert.equal(room.deadline, null);
  action(room, GUEST, 'ready', undefined, 4_000);
  assert.equal(room.phase, 'answer');
  assert.equal(room.deadline, 34_000);
  action(room, GUEST, 'ready', undefined, 4_500);
  assert.equal(room.deadline, 34_000);
  const hostView = roomSnapshot(room, HOST, 5_000);
  const guestView = roomSnapshot(room, GUEST, 5_000);
  assert.deepEqual(hostView.question, guestView.question);
  assert.equal(hostView.deadline, guestView.deadline);
  assert.equal(hostView.serverNow, 5_000);
  assert.deepEqual(Object.keys(hostView.question).sort(), ['category', 'hint', 'id', 'prompt']);
  assertNoSessionSecrets(hostView);
  for (const question of room.questions.slice(1)) {
    assert.ok(!JSON.stringify(hostView).includes(question.prompt));
  }
});

test('first answer stays private and unscored until the rival locks in', () => {
  const room = started();
  action(room, HOST, 'answer', 'Béta');
  const hostView = roomSnapshot(room, HOST, NOW + 11);
  const guestView = roomSnapshot(room, GUEST, NOW + 11);
  assert.deepEqual(hostView.locked, [true, false]);
  assert.deepEqual(guestView.locked, [true, false]);
  assert.deepEqual(guestView.players.map(player => player.score), [0, 0]);
  assert.deepEqual(guestView.history, []);
  assert.ok(!JSON.stringify(guestView).includes('Béta'));
  assert.ok(!JSON.stringify(hostView).includes('Beta'));
  action(room, GUEST, 'answer', 'Alpha');
  assert.equal(room.phase, 'reveal');
  const reveal = roomSnapshot(room, GUEST, NOW + 12);
  assert.equal(reveal.question, null);
  assert.deepEqual(reveal.players.map(player => player.score), [100, 20]);
  assert.equal(reveal.history.length, 1);
  assert.deepEqual(reveal.history[0].submissions.map(answer => answer.label), ['Beta', 'Alpha']);
  assert.equal(reveal.history[0].question.answers.length, 2);
  assert.deepEqual(reveal.ready, [false, false]);
  assertNoSessionSecrets(reveal);
});

test('canonical aliases collide and both scores are cancelled', () => {
  const room = started();
  action(room, HOST, 'answer', 'B');
  action(room, GUEST, 'answer', 'Béta');
  assert.equal(room.history[0].collision, true);
  assert.deepEqual(room.players.map(player => player.score), [0, 0]);
  assert.deepEqual(room.history[0].submissions.map(answer => answer.points), [0, 0]);
  assert.ok(room.history[0].submissions.every(answer => answer.valid));
  action(room, HOST, 'ready');
  assert.equal(room.history.length, 1);
  assert.equal(room.phase, 'reveal');
});

test('production rooms store only selected questions and rematch from the shared bank', () => {
  const room = started({ questions: undefined });
  assert.ok(!Object.hasOwn(room, 'questionBank'));
  assert.equal(room.questions.length, 5);
  for (let round = 0; round < 5; round += 1) {
    action(room, HOST, 'answer', '');
    action(room, GUEST, 'answer', '');
    action(room, HOST, 'next');
    action(room, GUEST, 'next');
  }
  action(room, HOST, 'rematch');
  action(room, GUEST, 'rematch');
  assert.ok(!Object.hasOwn(room, 'questionBank'));
  assert.equal(room.generation, 1);
  assert.equal(room.questions.length, 5);
});

test('answer retries are idempotent while attempts to change a locked answer are rejected', () => {
  const room = started();
  action(room, HOST, 'answer', ' Beta ');
  action(room, HOST, 'answer', 'Beta');
  assert.equal(room.phase, 'answer');
  assert.throws(() => action(room, HOST, 'answer', 'Alpha'), errorCode('ANSWER_LOCKED', 409));
  action(room, GUEST, 'answer', 'Alpha');
  const scores = room.players.map(player => player.score);
  action(room, GUEST, 'answer', 'Alpha');
  assert.deepEqual(room.players.map(player => player.score), scores);
  assert.equal(room.history.length, 1);
});

test('server deadline supplies blank answers, preserves locked answers, and reveals only once', () => {
  const room = started({ timed: true }, 2_000);
  action(room, HOST, 'answer', 'Beta', 31_999);
  advanceTime(room, 31_999);
  assert.equal(room.phase, 'answer');
  advanceTime(room, 32_000);
  assert.equal(room.phase, 'reveal');
  assert.deepEqual(room.players.map(player => player.score), [100, 0]);
  assert.equal(room.history[0].submissions[1].answer, '');
  assert.equal(room.history[0].submissions[1].label, 'Passed');
  assert.equal(room.history[0].collision, false);
  advanceTime(room, 40_000);
  assert.equal(room.history.length, 1);
  assert.deepEqual(room.players.map(player => player.score), [100, 0]);
  assert.throws(() => action(room, GUEST, 'answer', 'Alpha', 40_000), errorCode('ANSWER_LOCKED', 409));
});

test('an answer arriving exactly at the deadline cannot replace a timeout pass', () => {
  const room = started({ timed: true }, 2_000);
  assert.throws(() => action(room, GUEST, 'answer', 'Beta', 32_000), errorCode('ANSWER_LOCKED', 409));
  assert.equal(room.phase, 'reveal');
  assert.deepEqual(room.players.map(player => player.score), [0, 0]);
  assert.ok(room.history[0].submissions.every(submission => submission.answer === ''));
});

test('untimed rooms have no turn deadline and accept answers until room expiry', () => {
  const room = started({ timed: false });
  assert.equal(room.deadline, null);
  advanceTime(room, 3_600_000);
  assert.equal(room.phase, 'answer');
  action(room, HOST, 'answer', 'Alpha', 3_600_001);
  action(room, GUEST, 'answer', '', 3_600_002);
  assert.deepEqual(room.players.map(player => player.score), [20, 0]);
});

test('next acknowledgments wait for both players and stale messages cannot affect a new round', () => {
  const room = started({ timed: true }, 2_000);
  action(room, HOST, 'answer', 'Beta', 3_000);
  action(room, GUEST, 'answer', 'Alpha', 3_000);
  action(room, HOST, 'next', undefined, 4_000);
  action(room, HOST, 'next', undefined, 4_500);
  assert.equal(room.phase, 'reveal');
  assert.deepEqual(room.ready, [true, false]);
  action(room, GUEST, 'next', undefined, 5_000);
  assert.equal(room.phase, 'answer');
  assert.equal(room.roundIndex, 1);
  assert.equal(room.deadline, 35_000);
  assert.deepEqual(room.submissions, [null, null]);
  for (const staleAction of ['answer', 'next', 'ready', 'rematch']) {
    assert.throws(() => applyRoomAction(room, HOST, {
      action: staleAction, answer: 'Beta', generation: 0, roundIndex: 0,
    }, 5_100), errorCode('STALE_ACTION', 409));
  }
  assert.deepEqual(room.submissions, [null, null]);
  assert.equal(room.history.length, 1);
  const snapshot = roomSnapshot(room, HOST, 5_200);
  assert.equal(snapshot.history.length, 1);
  assert.equal(snapshot.question.id, room.questions[1].id);
  assert.ok(!Object.hasOwn(snapshot.question, 'answers'));
});

test('five rounds finish, rematch requires both players, and generation prevents old-game replays', () => {
  const room = started();
  const previousIds = room.questions.map(question => question.id);
  for (let round = 0; round < 5; round += 1) {
    assert.equal(room.roundIndex, round);
    action(room, HOST, 'answer', 'Beta');
    action(room, GUEST, 'answer', 'Alpha');
    action(room, HOST, 'next');
    action(room, GUEST, 'next');
  }
  assert.equal(room.phase, 'results');
  assert.equal(room.history.length, 5);
  assert.deepEqual(room.players.map(player => player.score), [500, 100]);
  action(room, GUEST, 'next');
  assert.equal(room.phase, 'results');
  action(room, HOST, 'rematch');
  action(room, HOST, 'rematch');
  assert.equal(room.phase, 'results');
  assert.deepEqual(room.ready, [true, false]);
  action(room, GUEST, 'rematch');
  assert.equal(room.phase, 'ready');
  assert.equal(room.generation, 1);
  assert.equal(room.roundIndex, 0);
  assert.deepEqual(room.players.map(player => player.score), [0, 0]);
  assert.deepEqual(room.history, []);
  assert.deepEqual(room.submissions, [null, null]);
  assert.ok(room.questions.every(question => !previousIds.includes(question.id)));
  assert.throws(() => applyRoomAction(room, HOST, {
    action: 'rematch', generation: 0, roundIndex: 4,
  }, NOW + 20), errorCode('STALE_ACTION', 409));
  const snapshot = roomSnapshot(room, HOST, NOW + 21);
  assert.equal(snapshot.question, null);
  assertNoSessionSecrets(snapshot);
});

test('world matches and rematches remain in category even when the pool must be reused', () => {
  const room = started({ mode: 'world' });
  assert.equal(room.questions.length, 5);
  assert.ok(room.questions.every(question => question.category === 'World'));
  for (let round = 0; round < 5; round += 1) {
    action(room, HOST, 'answer', '');
    action(room, GUEST, 'answer', '');
    action(room, HOST, 'next');
    action(room, GUEST, 'next');
  }
  action(room, HOST, 'rematch');
  action(room, GUEST, 'rematch');
  assert.equal(room.questions.length, 5);
  assert.ok(room.questions.every(question => question.category === 'World'));
  assert.equal(new Set(room.questions.map(question => question.id)).size, 5);
});

test('reconnect snapshots and same-token join retries retain the original player seat', () => {
  let room = started();
  action(room, HOST, 'answer', 'Alpha');
  room = JSON.parse(JSON.stringify(room));
  joinRoom(room, { name: 'New display name', token: GUEST, now: NOW + 12 });
  assert.equal(room.players.length, 2);
  assert.equal(room.players[1].name, 'Sam');
  const reconnect = roomSnapshot(room, GUEST, NOW + 13);
  assert.equal(reconnect.me, 1);
  assert.equal(reconnect.phase, 'answer');
  assert.deepEqual(reconnect.locked, [true, false]);
  action(room, GUEST, 'answer', 'Beta');
  assert.deepEqual(room.players.map(player => player.score), [20, 100]);
  assert.throws(() => joinRoom(room, { name: 'Third', token: 'third-token', now: NOW + 14 }), errorCode('ROOM_FULL', 409));
});

test('unauthorized callers cannot read secrets, submit answers, close the room, or advance its timer', () => {
  const room = started({ timed: true }, 2_000);
  const before = JSON.stringify(room);
  assert.throws(() => roomSnapshot(room, 'not-a-player', 32_001), errorCode('UNAUTHORIZED', 403));
  assert.throws(() => applyRoomAction(room, 'not-a-player', { action: 'leave' }, 32_001), errorCode('UNAUTHORIZED', 403));
  assert.throws(() => applyRoomAction(room, null, { action: 'answer', answer: 'Beta' }, 32_001), errorCode('UNAUTHORIZED', 403));
  assert.equal(JSON.stringify(room), before);
});

test('leaving closes both players views and expiry has a fixed two-hour lifetime', () => {
  const room = started();
  action(room, GUEST, 'leave');
  const snapshot = roomSnapshot(room, HOST, NOW + 11);
  assert.equal(snapshot.phase, 'closed');
  assert.equal(snapshot.closedByIndex, 1);
  assert.match(snapshot.reason, /Sam left/);
  assert.equal(snapshot.question, null);
  action(room, GUEST, 'leave');
  assert.throws(() => action(room, HOST, 'ready'), errorCode('ROOM_CLOSED', 410));
  assert.throws(() => joinRoom(room, { name: 'Sam', token: GUEST, now: NOW + 12 }), errorCode('ROOM_CLOSED', 410));
  const expiring = started();
  assert.equal(expiring.expiresAt, NOW + 7_200_000);
  const expired = roomSnapshot(expiring, HOST, NOW + 7_200_000);
  assert.equal(expired.phase, 'closed');
  assert.equal(expired.closedByIndex, null);
  assert.match(expired.reason, /expired/);
  assert.equal(expired.deadline, null);
  assert.equal(expired.question, null);
});

test('snapshots are detached copies and cannot mutate private room state', () => {
  const room = started();
  action(room, HOST, 'answer', 'Alpha');
  action(room, GUEST, 'answer', 'Beta');
  const snapshot = roomSnapshot(room, HOST, NOW + 11);
  snapshot.players[0].score = 9999;
  snapshot.players[0].name = 'Changed';
  snapshot.ready[0] = true;
  snapshot.history[0].submissions[0].points = 9999;
  snapshot.history[0].question.answers[0].label = 'Changed';
  assert.equal(room.players[0].score, 20);
  assert.equal(room.players[0].name, 'Alex');
  assert.equal(room.ready[0], false);
  assert.equal(room.history[0].submissions[0].points, 20);
  assert.equal(room.history[0].question.answers[0].label, 'Alpha');
  assert.equal(room.questions[0].answers[0].label, 'Alpha');
});

test('validates names, timer, mode, payloads, answer bounds, and required revisions', () => {
  for (const name of ['', ' ', 12, 'x'.repeat(21), 'line\nbreak']) {
    assert.throws(() => create({ name }), errorCode('INVALID_NAME', 400));
  }
  assert.throws(() => create({ timed: 'false' }), errorCode('INVALID_TIMER', 400));
  assert.throws(() => create({ mode: 'unknown' }), errorCode('INVALID_MODE', 400));
  assert.throws(() => create({ code: '!!' }), errorCode('INVALID_CODE', 400));
  assert.throws(() => create({ questions: bank.slice(0, 4) }), errorCode('INSUFFICIENT_QUESTIONS', 500));
  const room = started();
  for (const payload of [null, [], 'answer', { action: 'cheat' }]) {
    assert.throws(() => applyRoomAction(room, HOST, payload, NOW + 10), errorCode('INVALID_ACTION', 400));
  }
  for (const type of ['ready', 'answer', 'next', 'rematch']) {
    assert.throws(() => applyRoomAction(room, HOST, { action: type }, NOW + 10), errorCode('MISSING_REVISION', 400));
  }
  for (const answer of [null, 42, {}, 'x'.repeat(101)]) {
    assert.throws(() => action(room, HOST, 'answer', answer), errorCode('INVALID_ANSWER', 400));
  }
  action(room, HOST, 'answer', 'x'.repeat(100));
  action(room, GUEST, 'answer', 'Atlantis');
  assert.deepEqual(room.players.map(player => player.score), [0, 0]);
});
