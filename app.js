import { QUESTIONS } from './questions.js';
import { createMatch, pickQuestions, startTurn, submitAnswer, nextRound } from './engine.js';
import { createOnlineController } from './online.js';

const app = document.querySelector('#app');
const help = document.querySelector('#help-dialog');
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon = (name) => {
  const paths = {
    globe:'<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18M5 6.5h14M5 17.5h14"/>',
    mix:'<path d="m7 3 2 4 4 2-4 2-2 4-2-4-4-2 4-2ZM18 12l1.5 3.5L23 17l-3.5 1.5L18 22l-1.5-3.5L13 17l3.5-1.5ZM18 2v5M15.5 4.5h5"/>',
    clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/>',
    trophy:'<path d="M7 3h10v6a5 5 0 0 1-10 0ZM7 5H3v3a5 5 0 0 0 5 5M17 5h4v3a5 5 0 0 1-5 5M12 14v6M7 21h10"/>',
    arrow:'<path d="M5 19 19 5M5 5h14v14"/>',
  };
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.mix}</svg>`;
};
function mascot(purple = false) {
  return `<div class="mascot ${purple ? 'lilac' : 'mint'}" aria-hidden="true"><svg viewBox="0 0 130 130"><path d="${purple ? 'M65 6 79 21 99 17 106 38 124 48 116 69 123 89 103 100 96 121 74 117 56 128 41 110 20 109 18 86 4 70 17 51 18 29 40 27Z' : 'M65 10C87 10 119 23 119 47v45c0 25-35 29-56 29S12 108 12 86V43C12 18 43 10 65 10Z'}" fill="${purple ? '#d9cbe9' : '#c4dac8'}" stroke="#738064" stroke-width="1.2"/><path d="M44 55v10M75 55v10" stroke="#374831" stroke-width="3.5" stroke-linecap="round"/><path d="M46 81q15 16 31-2" stroke="#374831" stroke-width="2" stroke-linecap="round" fill="none"/><path d="M18 82 0 92m108-10 18 9M46 118l-6 10m45-10 5 10" stroke="#738064" stroke-width="1.4" stroke-linecap="round"/></svg></div>`;
}

let prefs = { players: ['Player 1', 'Player 2'], mode: 'mix', timed: true };
try {
  const saved = JSON.parse(localStorage.getItem('outlier-preferences'));
  if (saved && Array.isArray(saved.players) && saved.players.length === 2) {
    prefs.players = saved.players.map((name,i) => typeof name === 'string' ? name.slice(0,20) : `Player ${i+1}`);
    prefs.mode = saved.mode === 'world' ? 'world' : 'mix';
    prefs.timed = typeof saved.timed === 'boolean' ? saved.timed : true;
  }
} catch {}
let match = null;
let clockInterval;
let deadline = 0;
let matchTimed = true;
let lastQuestionIds = [];
let pausedAt = 0;
let latestOnTimeAnswer = '';

function stopClock() { clearInterval(clockInterval); }
function focusScreen() { app.focus({ preventScroll: true }); window.scrollTo({ top: 0, behavior: 'instant' }); }
function savePreferences() { try { localStorage.setItem('outlier-preferences', JSON.stringify(prefs)); } catch {} }
function renderHome() {
  stopClock(); match = null; pausedAt = 0;
  setLocalHelp();
  document.querySelector('.footer-mode').innerHTML = '<span class="status-dot"></span> TWO PLAYERS · ONE DEVICE';
  app.innerHTML = `<section class="hero entrance">
    <div class="hero-copy">
      <div class="eyebrow"><span class="status-dot"></span> HEAD-TO-HEAD TRIVIA</div>
      <h1>Great minds<br>think <em>differently.</em></h1>
      <p class="hero-description">The obvious answer won’t get you far.<br>Find a correct answer your rival won’t think of.<br><strong>Same question. Rarer answer. One winner.</strong></p>
      <div class="rivalry-illustration"><div class="bubble">“I knew you’d say that.”</div>${mascot()}${mascot(true)}<span class="spark">✳</span></div>
    </div>
    <form class="setup-card" id="setup-form">
      <div class="card-top"><span class="eyebrow">THE MATCHUP</span><span class="pill"><span class="status-dot"></span> Local duel</span></div>
      <h2>A little friendly competition.</h2><p class="subcopy">Grab a friend. Settle who knows the less obvious.</p>
      <div class="players-setup">
        <div class="player-field"><label for="player-1"><span class="player-dot"></span> PLAYER ONE</label><input id="player-1" name="player1" maxlength="20" autocomplete="off" placeholder="Your name" value="${esc(prefs.players[0])}"></div><span class="vs">vs.</span>
        <div class="player-field purple"><label for="player-2"><span class="player-dot purple"></span> PLAYER TWO</label><input id="player-2" name="player2" maxlength="20" autocomplete="off" placeholder="Your rival’s name" value="${esc(prefs.players[1])}"></div>
      </div>
      <span class="field-title" id="mode-label">PICK YOUR PLAYGROUND</span>
      <div class="mode-options" role="group" aria-labelledby="mode-label">
        <button type="button" class="mode-option" data-action="mode" data-mode="mix" aria-pressed="${prefs.mode !== 'world'}">${icon('mix')}<span><strong>The mixed bag</strong><small>A bit of everything</small></span></button>
        <button type="button" class="mode-option" data-action="mode" data-mode="world" aria-pressed="${prefs.mode === 'world'}">${icon('globe')}<span><strong>World wanderer</strong><small>Geography & places</small></span></button>
      </div>
      <div class="settings-row"><span class="settings-label">${icon('clock')} Time to think</span><div class="timer-options" role="group" aria-label="Time per turn"><button class="timer-option" type="button" data-action="timer" data-timed="true" aria-pressed="${prefs.timed}">30 seconds</button><button class="timer-option" type="button" data-action="timer" data-timed="false" aria-pressed="${!prefs.timed}">Untimed</button></div></div>
      <button type="submit" class="button primary wide">Let’s duel ${icon('arrow')}</button>
      <div class="card-footnote"><span>5 rounds</span><span class="tiny-line"></span><span>Secret answers</span><span class="tiny-line"></span><span>Unlimited rematches</span></div>
      <button type="button" class="text-button wide" data-action="online-home">Play on separate devices instead</button>
    </form>
  </section>
  <section class="rules-strip" aria-label="The rules in three steps"><article class="rule"><span class="rule-number">01</span><div><h3>Same question. Different thinking.</h3><p>Take turns answering the same prompt.<br>Your answers stay under wraps.</p></div></article><article class="rule"><span class="rule-number">02</span><div><h3>Be right. Be a little unexpected.</h3><p>Harder answers earn more points.<br>Match your rival? You both get zero.</p></div></article><article class="rule"><span class="rule-number">03</span><div><h3>Five rounds. One bragging right.</h3><p>The highest total takes the crown.<br>Rematch? That’s between you two.</p></div></article></section>`;
}

function newMatch() {
  stopClock(); pausedAt = 0;
  let pool = QUESTIONS.filter(q => !lastQuestionIds.includes(q.id));
  if (pool.filter(q => prefs.mode !== 'world' || q.category === 'World').length < 5) pool = QUESTIONS;
  const questions = pickQuestions(pool, { mode: prefs.mode, count: 5 });
  match = createMatch({ questions, players: prefs.players, rounds: 5, mode: prefs.mode });
  lastQuestionIds = questions.map(q => q.id);
  matchTimed = prefs.timed;
  renderMatch();
}

function scoreboard() {
  return `<div class="scoreboard" aria-label="Current scores">${match.players.map((p, i) => `${i ? '<span class="score-vs">vs.</span>' : ''}<div class="score-player ${i ? 'purple' : ''}"><span class="score-name">${esc(p.name)}</span><span class="score-value">${p.score}</span></div>`).join('')}</div>`;
}
function renderMatch() {
  stopClock();
  const progress = match.questions.map((_, i) => `<span class="round-dot ${i < match.currentRound ? 'done' : i === match.currentRound ? 'active' : ''}"></span>`).join('');
  let content = '';
  if (match.phase === 'handoff') content = handoffScreen();
  else if (match.phase === 'answer') content = questionScreen();
  else if (match.phase === 'reveal') content = revealScreen();
  else content = resultsScreen();
  app.innerHTML = `<section class="play-layout entrance"><div class="match-topline"><button class="text-button" data-action="exit">${match.phase === 'results' ? 'Back to the clubhouse' : 'Leave duel'}</button><span class="eyebrow">${match.phase === 'results' ? 'THE FINAL WORD' : `ROUND ${match.currentRound + 1} OF ${match.rounds}`}</span><div class="round-dots" aria-hidden="true">${progress}</div></div>${match.phase !== 'results' ? scoreboard() : ''}${content}</section>`;
  focusScreen();
  if (match.phase === 'answer') {
    latestOnTimeAnswer = '';
    document.querySelector('#answer').focus({ preventScroll: true });
    if (matchTimed) { deadline = Date.now() + 30_000; tick(); clockInterval = setInterval(tick, 150); }
  }
}
function handoffScreen() {
  const name = esc(match.players[match.turn].name);
  return `<div class="game-card handoff">${mascot(match.turn === 1)}<span class="eyebrow">${match.turn === 1 ? 'FIRST ANSWER LOCKED' : 'A FRESH CHANCE TO SURPRISE'}</span><h1>Your move, ${name}.</h1><p>${match.turn === 1 ? 'Pass the device. No peeking, no hints.<br>You’ll get the same prompt and your own turn.' : 'Make sure your rival looks away.<br>Your answer stays secret until you’ve both played.'}</p><button class="button primary" data-action="ready">${match.turn === 1 ? 'I’ve got the device' : 'I’m ready'} ${icon('arrow')}</button><div class="privacy-note">${icon('lock')} ${matchTimed ? 'Your 30 seconds start when you’re ready.' : 'Untimed. Take a breath and think differently.'}</div></div>`;
}
function questionScreen() {
  const q = match.questions[match.currentRound];
  return `<div class="game-card"><div class="question-topline"><span class="category-tag">${esc(q.category)}</span><span class="timer-display" id="timer-display" aria-label="Time remaining">${icon('clock')}<span id="timer-text">${matchTimed ? '30s' : 'Untimed'}</span></span></div>${matchTimed ? '<div class="timer-track"><div class="timer-fill" id="timer-fill"></div></div>' : ''}<h1 class="question-title">${esc(q.prompt)}</h1><p class="question-hint">${esc(q.hint)}</p><form id="answer-form"><label for="answer" class="answer-label">${esc(match.players[match.turn].name).toUpperCase()}’S SECRET ANSWER</label><input class="answer-input" id="answer" name="answer" maxlength="100" placeholder="Think beyond the first thing…" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"><div class="answer-actions"><button class="button primary" type="submit">Lock my answer ${icon('arrow')}</button><button class="text-button" type="button" data-action="pass">Pass</button></div></form><div class="turn-notice">${icon('lock')} ${match.turn === 0 ? 'Your answer will be hidden before you pass the device.' : 'Both answers will be revealed when you lock in.'}</div></div>`;
}
function tick() {
  if (pausedAt) return;
  if (!match || match.phase !== 'answer') { stopClock(); return; }
  const remaining = Math.max(0, deadline - Date.now());
  const text = document.querySelector('#timer-text');
  if (!text) { stopClock(); return; }
  const seconds = Math.ceil(remaining / 1000);
  text.textContent = `${seconds}s`;
  document.querySelector('#timer-fill').style.width = `${remaining / 300}%`;
  document.querySelector('#timer-fill').classList.toggle('urgent', seconds <= 8);
  document.querySelector('#timer-display').classList.toggle('urgent', seconds <= 8);
  if (remaining === 0) lockAnswer(latestOnTimeAnswer);
}
function lockAnswer(text) {
  if (!match || match.phase !== 'answer') return;
  if (matchTimed && !pausedAt && Date.now() >= deadline) text = latestOnTimeAnswer;
  stopClock(); submitAnswer(match, text); renderMatch();
}
function pauseClock() {
  if (!matchTimed || match?.phase !== 'answer' || pausedAt) return;
  if (Date.now() >= deadline) { lockAnswer(latestOnTimeAnswer); return; }
  pausedAt = Date.now();
  stopClock();
}
function resumeClock() {
  if (!pausedAt) return;
  deadline += Date.now() - pausedAt;
  pausedAt = 0;
  if (matchTimed && match?.phase === 'answer') { tick(); clockInterval = setInterval(tick, 150); }
}
function rarity(points) { return points >= 90 ? 'Rare gem' : points >= 65 ? 'Deep cut' : points >= 40 ? 'Nice find' : points > 0 ? 'Familiar face' : 'No points'; }
function revealScreen() {
  const row = match.history.at(-1);
  const high = Math.max(...row.submissions.map(s => s.points));
  const tied = row.submissions[0].points === row.submissions[1].points;
  let title = row.collision ? 'A meeting of the minds.' : high === 0 ? 'A tricky one, that.' : tied ? 'Perfectly matched.' : 'One step less obvious.';
  const subtitle = row.collision ? 'Same correct answer. You both get zero this round.' : high === 0 ? 'No points this time. The next prompt is a fresh start.' : tied ? 'Different answers. The very same points.' : `${esc(match.players[row.submissions[0].points > row.submissions[1].points ? 0 : 1].name)} takes this round.`;
  const alternatives = [...row.question.answers].sort((a,b) => b.points - a.points).filter(a => !row.submissions.some(s => s.label === a.label)).slice(0,3);
  return `<div class="game-card"><div class="reveal-intro"><span class="eyebrow">THE BIG REVEAL</span><h1>${title}</h1><p>${subtitle}</p></div><p class="reveal-prompt">${esc(row.question.prompt)}</p><div class="answer-cards">${row.submissions.map((s, i) => `<article class="answer-card ${i ? 'purple' : ''}"><p class="answer-owner">${esc(match.players[i].name)} went with</p><h2 class="answer-text">${esc(s.answer ? s.valid ? s.label : s.answer : 'Passed')}</h2><div class="answer-points"><span>+${s.points}</span><span class="rarity-label">${row.collision ? 'Same answer' : rarity(s.points)}</span></div>${!s.valid ? `<p class="answer-feedback">${s.answer ? 'Not in this prompt’s answer set.' : 'No answer locked in.'}</p>` : ''}</article>`).join('')}</div><div class="alternatives"><strong>OTHER GOOD FINDS</strong>${alternatives.map(a => `<span class="alternative">${esc(a.label)} <b>${a.points}</b></span>`).join('')}</div><button class="button primary wide" data-action="next">${match.currentRound + 1 === match.rounds ? 'See who takes the crown' : 'On to the next round'} ${icon('arrow')}</button><p class="score-note">Points reflect hand-rated difficulty for this prototype.</p></div>`;
}
function resultsScreen() {
  const [a,b] = match.players;
  const tied = a.score === b.score;
  const winner = a.score > b.score ? a : b;
  return `<div class="game-card"><div class="result-heading"><div class="trophy">${icon('trophy')}</div><span class="eyebrow">BRAGGING RIGHTS, EARNED</span><h1>${tied ? 'Two uncommon minds.<br>One very fair draw.' : `${esc(winner.name)} takes<br>the less obvious crown.`}</h1><p>${tied ? 'Great rivals really do think alike. Settle it with a rematch?' : 'A little knowledge. A little nerve. A lot to brag about.'}</p></div><div class="final-scores">${match.players.map((p,i) => `<div class="final-score ${i ? 'purple' : ''}"><span class="name">${esc(p.name)}</span><span class="number">${p.score}</span><small>${!tied && p === winner ? 'RARE RIVAL' : 'POINTS'}</small></div>`).join('')}</div><table class="results-table"><caption class="field-title" style="text-align:left">YOUR DUEL, ROUND BY ROUND</caption><thead><tr><th scope="col">PROMPT</th>${match.players.map(p => `<th scope="col">${esc(p.name)}</th>`).join('')}</tr></thead><tbody>${match.history.map((row,i) => `<tr><td>${i+1}. ${esc(row.question.prompt)}</td>${row.submissions.map(s => `<td><span class="result-answer">${esc(s.answer ? s.valid ? s.label : s.answer : 'Passed')}</span><strong>+${s.points}</strong></td>`).join('')}</tr>`).join('')}</tbody></table><div class="results-actions"><button class="button primary" data-action="rematch">Demand a rematch ${icon('arrow')}</button><button class="button secondary" data-action="share">Copy scorecard ${icon('mix')}</button></div><div class="copy-status" id="copy-status" role="status"></div></div>`;
}

function openExitDialog() {
  if (online.isActive()) { online.home(); return; }
  if (!match || match.phase === 'results') { renderHome(); focusScreen(); return; }
  let dialog = document.querySelector('#exit-dialog');
  if (!dialog) {
    dialog = document.createElement('dialog'); dialog.id = 'exit-dialog'; dialog.setAttribute('aria-labelledby','exit-title');
    dialog.innerHTML = '<span class="eyebrow">CALLING IT A DAY?</span><h2 id="exit-title">Leave this duel?</h2><p>Your current scores will be lost.</p><div class="exit-buttons"><button class="button secondary" data-action="cancel-exit">Keep playing</button><button class="button primary" data-action="confirm-exit">Leave duel</button></div>';
    document.body.append(dialog);
  }
  pauseClock();
  dialog.showModal();
}
function scorecardText() {
  const [a,b] = match.players;
  const rows = match.history.map(row => row.collision ? '🟰' : row.submissions[0].points > row.submissions[1].points ? '🟩' : row.submissions[0].points < row.submissions[1].points ? '🟪' : '🟰').join(' ');
  return `RARE RIVALS · Head-to-head trivia\n${a.name} ${a.score} — ${b.score} ${b.name}\n${rows}\n${prefs.mode === 'world' ? 'World wanderer' : 'The mixed bag'} · 5 rounds\nSame question. Rarer answer. One winner.`;
}
async function copyScorecard() {
  const summary = scorecardText();
  try { await navigator.clipboard.writeText(summary); document.querySelector('#copy-status').textContent = 'Scorecard copied. Brag responsibly.'; }
  catch {
    let dialog = document.querySelector('#share-dialog');
    if (!dialog) {
      dialog = document.createElement('dialog'); dialog.id = 'share-dialog'; dialog.setAttribute('aria-labelledby','share-title');
      dialog.innerHTML = '<button class="dialog-close" data-action="close-share" aria-label="Close scorecard">×</button><h2 id="share-title">Your scorecard.</h2><p>Select and copy your result to share it.</p><textarea id="share-text" class="answer-input" rows="6" readonly aria-label="Scorecard text"></textarea>';
      document.body.append(dialog);
    }
    dialog.querySelector('textarea').value = summary; dialog.showModal(); dialog.querySelector('textarea').select();
  }
}

document.addEventListener('submit', event => {
  if (event.target.id === 'setup-form') {
    event.preventDefault();
    const form = new FormData(event.target);
    prefs.players = [form.get('player1').trim() || 'Player 1', form.get('player2').trim() || 'Player 2'];
    savePreferences(); newMatch();
  } else if (event.target.id === 'answer-form') {
    event.preventDefault();
    lockAnswer(new FormData(event.target).get('answer'));
  }
});
document.addEventListener('click', event => {
  if (event.target.closest('.wordmark')) { event.preventDefault(); openExitDialog(); return; }
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const action = button.dataset.action;
  if (action === 'help') {
    if (!online.isActive()) { pauseClock(); setLocalHelp(); }
    else setOnlineHelp();
    help.showModal();
  }
  if (action === 'close-help') help.close();
  if (action === 'mode' || action === 'timer') {
    if (action === 'mode') prefs.mode = button.dataset.mode;
    else prefs.timed = button.dataset.timed === 'true';
    button.parentElement.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === button));
  }
  if (action === 'ready' && match?.phase === 'handoff') { startTurn(match); renderMatch(); }
  if (action === 'pass') lockAnswer('');
  if (action === 'next' && match?.phase === 'reveal') { nextRound(match); renderMatch(); }
  if (action === 'rematch') newMatch();
  if (action === 'exit') openExitDialog();
  if (action === 'cancel-exit') document.querySelector('#exit-dialog').close();
  if (action === 'confirm-exit') { document.querySelector('#exit-dialog').close(); renderHome(); focusScreen(); }
  if (action === 'share') copyScorecard();
  if (action === 'close-share') document.querySelector('#share-dialog').close();
  if (action === 'online-home') { stopClock(); match = null; online.start(); setOnlineHelp(); }
});
// Catch up immediately if a timed turn was left in a background tab.
document.addEventListener('visibilitychange', () => { if (!document.hidden && match?.phase === 'answer' && matchTimed) tick(); });
document.addEventListener('input', event => {
  if (event.target.id !== 'answer' || match?.phase !== 'answer') return;
  if (matchTimed && !pausedAt && Date.now() >= deadline) { lockAnswer(latestOnTimeAnswer); return; }
  latestOnTimeAnswer = event.target.value;
});
document.addEventListener('close', event => { if (['help-dialog','exit-dialog'].includes(event.target.id)) resumeClock(); }, true);
function setLocalHelp() {
  const steps = help.querySelectorAll('.help-steps li');
  steps[0].innerHTML = '<strong>Take a turn.</strong> Read the prompt and enter one correct answer. You get 30 seconds, or choose untimed.';
  steps[1].innerHTML = '<strong>Keep it secret.</strong> Lock your answer and pass the device. Your rival answers the very same prompt.';
  document.querySelector('#help-note').textContent = 'Prototype scoring uses hand-rated difficulty, not live player popularity. Each prompt has a fixed answer set. A blank answer is a pass. The clock pauses while this guide is open.';
}
function setOnlineHelp() {
  const steps = help.querySelectorAll('.help-steps li');
  steps[0].innerHTML = '<strong>Meet your rival.</strong> Create a room and share its link or six-character code. Each player joins on their own device.';
  steps[1].innerHTML = '<strong>Keep it secret.</strong> Both players answer the same prompt. Answers stay hidden until both are locked in or the shared timer ends.';
  document.querySelector('#help-note').textContent = 'Prototype scoring uses hand-rated difficulty, not live player popularity. Each prompt has a fixed answer set. A blank answer is a pass. Online clocks keep running while this guide is open.';
  document.querySelector('.footer-mode').innerHTML = '<span class="status-dot"></span> TWO PLAYERS · TWO DEVICES';
}
const online = createOnlineController({app,esc,icon,mascot,onLocal:renderHome});
setOnlineHelp();
online.start();
