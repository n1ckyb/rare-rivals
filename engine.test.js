import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createMatch, startTurn, submitAnswer, nextRound, pickQuestions,
} from './engine.js';

const questions = [
  {
    id: 'south-america', category: 'World',
    prompt: 'Name a present-day country in South America.',
    answers: [
      { label: 'Brazil', aliases: ['Brasil'], points: 20 },
      { label: 'Suriname', aliases: ['Republic of Suriname'], points: 100 },
    ],
  },
  {
    id: 'mammals', category: 'Nature',
    prompt: 'Name one of the two egg-laying mammal groups.',
    answers: [
      { label: 'Platypus', aliases: ['duck-billed platypus'], points: 40 },
      { label: 'Echidna', aliases: ['spiny anteater'], points: 80 },
    ],
  },
];

function match(rounds = 2) {
  return createMatch({ questions, players: ['Alex', 'Sam'], rounds });
}

function playRound(game, first, second) {
  startTurn(game);
  submitAnswer(game, first);
  startTurn(game);
  submitAnswer(game, second);
  return game;
}

test('keeps the first answer unscored until both players submit', () => {
  const game = match();
  assert.equal(game.phase, 'handoff');
  assert.equal(game.turn, 0);
  startTurn(game);
  submitAnswer(game, 'Brazil');
  assert.equal(game.phase, 'handoff');
  assert.equal(game.turn, 1);
  assert.deepEqual(game.players.map((player) => player.score), [0, 0]);
  assert.equal(game.history.length, 0);
  startTurn(game);
  submitAnswer(game, 'Suriname');
  assert.equal(game.phase, 'reveal');
  assert.deepEqual(game.players.map((player) => player.score), [20, 100]);
  assert.equal(game.history.length, 1);
  assert.equal(game.history[0].collision, false);
});

test('cancels both scores when different aliases resolve to one answer', () => {
  const game = playRound(match(), 'Brazil', 'Brasil');
  assert.equal(game.history[0].collision, true);
  assert.deepEqual(game.players.map((player) => player.score), [0, 0]);
  assert.deepEqual(game.submissions.map((entry) => entry.points), [0, 0]);
  assert.equal(game.submissions[0].valid, true);
});

test('invalid answers and blank timeouts score zero without collision', () => {
  const game = playRound(match(), 'Atlantis', '   ');
  assert.deepEqual(game.players.map((player) => player.score), [0, 0]);
  assert.equal(game.history[0].collision, false);
  assert.equal(game.submissions[0].valid, false);
  assert.equal(game.submissions[1].label, 'Passed');
});

test('advances rounds and retains independent history and cumulative scores', () => {
  const game = playRound(match(), 'Brazil', 'Suriname');
  nextRound(game);
  assert.equal(game.currentRound, 1);
  assert.equal(game.turn, 0);
  assert.equal(game.phase, 'handoff');
  assert.deepEqual(game.submissions, []);
  playRound(game, 'spiny anteater', 'Platypus');
  assert.deepEqual(game.players.map((player) => player.score), [100, 140]);
  assert.equal(game.history[0].submissions[0].label, 'Brazil');
  assert.equal(game.history[1].submissions[0].label, 'Echidna');
  nextRound(game);
  assert.equal(game.phase, 'results');
  assert.equal(game.history.length, 2);
});

test('rejects duplicate submits and out-of-order transitions', () => {
  const game = match(1);
  assert.throws(() => submitAnswer(game, 'Brazil'), /answer phase/);
  assert.throws(() => nextRound(game), /reveal phase/);
  startTurn(game);
  assert.throws(() => startTurn(game), /handoff phase/);
  submitAnswer(game, 'Brazil');
  assert.throws(() => submitAnswer(game, 'Suriname'), /answer phase/);
  startTurn(game);
  submitAnswer(game, 'Suriname');
  assert.throws(() => submitAnswer(game, 'Brazil'), /answer phase/);
  nextRound(game);
  assert.throws(() => nextRound(game), /reveal phase/);
});

test('seeded selection is reproducible and never repeats ids or prompts', () => {
  const pool = Array.from({ length: 15 }, (_, index) => ({
    ...questions[index % 2], id: `question-${index}`, prompt: `Original prompt ${index}`,
  }));
  pool.push({ ...pool[0] });
  pool.push({ ...pool[1], id: 'different-id-same-prompt' });
  const first = pickQuestions(pool, { count: 99, seed: '2026-12-25' });
  const second = pickQuestions(pool, { count: 99, seed: '2026-12-25' });
  assert.deepEqual(first, second);
  assert.equal(first.length, 15);
  assert.equal(new Set(first.map((question) => question.id)).size, 15);
  assert.equal(new Set(first.map((question) => question.prompt)).size, 15);
  assert.deepEqual(pickQuestions(pool, { count: 0 }), []);
  assert.deepEqual(pool[0], { ...questions[0], id: 'question-0', prompt: 'Original prompt 0' });
});

test('world mode filters before selecting and creating a match', () => {
  const selected = pickQuestions(questions, { mode: 'world', count: 5, seed: 'world' });
  assert.equal(selected.length, 1);
  assert.equal(selected[0].category, 'World');
  const game = createMatch({ questions, players: ['  ', 'Sam'], mode: 'world' });
  assert.equal(game.questions.length, 1);
  assert.equal(game.players[0].name, 'Player 1');
  assert.equal(game.rounds, 1);
});

test('rejects unusable match configuration', () => {
  assert.throws(() => createMatch({ questions: [] }), /No questions/);
  assert.throws(() => createMatch({ questions, players: ['Solo'] }), /exactly two/);
  assert.throws(() => createMatch({ questions, rounds: 0 }), /at least one/);
  assert.throws(() => pickQuestions(questions, { count: -1 }), /non-negative/);
});
