/** Own-device multiplayer UI. The room service is authoritative for all play. */
export function createOnlineController({ app, esc, icon, mascot, onLocal }) {
  const sessionKey = 'rare-rivals-online-session';
  let active = false;
  let session = null;
  let room = null;
  let pollTimer;
  let clockTimer;
  let polling = false;
  let pending = false;
  let epoch = 0;
  let mutation = 0;
  let signature = '';
  let offset = 0;
  let draft = '';
  let draftRound = '';
  let errorMessage = '';
  let failedAction = null;
  const settings = { tab: 'create', name: '', code: '', mode: 'mix', timed: true };

  const myIndex = () => typeof room?.me === 'number' ? room.me : room?.me?.index ?? 0;
  const player = index => room?.players?.[index] || null;
  const ownReady = () => Boolean(room?.ready?.[myIndex()]);
  const ownLocked = () => Boolean(room?.locked?.[myIndex()]);
  const disabled = value => value ? ' disabled' : '';
  const roundKey = value => `${value.generation}:${value.roundIndex}`;
  const number = value => Number.isFinite(Number(value)) ? Number(value) : 0;

  function randomToken() {
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_');
  }
  function randomCode() {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    return Array.from(crypto.getRandomValues(new Uint8Array(6)), byte => alphabet[byte % alphabet.length]).join('');
  }

  function saveSession() {
    try {
      if (session) sessionStorage.setItem(sessionKey, JSON.stringify(session));
      else sessionStorage.removeItem(sessionKey);
    } catch {}
  }
  function inviteUrl(code = session?.code || room?.code) {
    const url = new URL(location.href);
    url.searchParams.set('room', code || '');
    url.hash = '';
    return url.toString();
  }
  function setRoomUrl(code) {
    const url = new URL(location.href);
    if (code) url.searchParams.set('room', code);
    else url.searchParams.delete('room');
    history.replaceState(null, '', url);
  }
  function stopTimers() {
    clearTimeout(pollTimer);
    clearInterval(clockTimer);
  }
  function focusScreen() {
    app.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
  function feedbackMarkup() {
    return '<div class="online-feedback" id="online-feedback" hidden><p id="online-error" role="alert"></p><button class="text-button" type="button" data-online="retry">Retry connection</button></div><p class="online-action-status" id="online-action-status" role="status"></p>';
  }
  function copyMarkup() {
    return '<p id="online-copy-status" class="copy-status" role="status"></p><div id="online-copy-fallback" class="online-copy-fallback" hidden><label class="answer-label" for="online-copy-text">SELECT AND COPY</label><textarea id="online-copy-text" class="answer-input" rows="3" readonly></textarea></div>';
  }
  function showError(message, action = null) {
    errorMessage = message;
    failedAction = action;
    updateFeedback();
  }
  function updateFeedback() {
    const box = app.querySelector('#online-feedback');
    if (!box) return;
    box.hidden = !errorMessage;
    box.querySelector('#online-error').textContent = errorMessage;
    box.querySelector('button').textContent = session ? 'Retry connection' : 'Try again';
  }
  function updatePending(message = '') {
    const status = app.querySelector('#online-action-status');
    if (status) status.textContent = message;
    app.querySelectorAll('[data-online-command]').forEach(button => {
      button.disabled = pending || button.dataset.unavailable === 'true';
    });
    // An unresolved create/join keeps its original identity and request body.
    // Keep setup choices fixed until that seat is recovered or the user leaves.
    app.querySelectorAll('#online-room-form input, [data-online="tab"], #online-room-form [data-online="mode"], #online-room-form [data-online="timer"]').forEach(field => {
      field.disabled = pending || Boolean(session?.intent);
    });
  }
  function command(action, text, unavailable = false, extra = '') {
    return `<button type="button" class="button primary wide" data-online="${action}" data-online-command data-unavailable="${unavailable}"${disabled(pending || unavailable)} ${extra}>${text} ${icon('arrow')}</button>`;
  }

  async function request(body, identity = session) {
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), 12000);
    const started = Date.now();
    try {
      const headers = { Accept: 'application/json' };
      if (identity?.token) headers.Authorization = `Bearer ${identity.token}`;
      if (body) headers['Content-Type'] = 'application/json';
      const url = body ? '/api/rooms' : `/api/rooms?code=${encodeURIComponent(identity.code)}`;
      const response = await fetch(url, {
        method: body ? 'POST' : 'GET', headers,
        body: body ? JSON.stringify(body) : undefined,
        credentials: 'same-origin', cache: 'no-store', signal: abort.signal,
      });
      let result;
      try { result = await response.json(); }
      catch { throw new Error('The room service did not respond correctly. Please try again.'); }
      if (!response.ok || result.error) {
        const error = new Error(result.error?.message || 'The room could not be updated. Please try again.');
        error.status = response.status;
        error.code = result.error?.code;
        throw error;
      }
      return { ...result, receivedAt: Date.now(), startedAt: started };
    } catch (error) {
      if (error.name === 'AbortError' || error instanceof TypeError) {
        throw new Error('Connection interrupted. Your room and any unsent answer are still here. We’re reconnecting.');
      }
      throw error;
    } finally { clearTimeout(timeout); }
  }

  function adopt(result) {
    const next = result.room;
    if (!next) throw new Error('The room response was incomplete. Please try again.');
    if (room && number(next.serverNow) < number(room.serverNow)) return;
    const previousPhase = room?.phase;
    const previousRound = room ? roundKey(room) : null;
    const serverTime = number(next.serverNow);
    if (serverTime) offset = serverTime - (result.receivedAt + result.startedAt) / 2;
    room = next;
    if (draftRound !== roundKey(room)) { draft = ''; draftRound = roundKey(room); }
    const { serverNow, ...meaningful } = room;
    const nextSignature = JSON.stringify(meaningful);
    if (nextSignature !== signature) {
      signature = nextSignature;
      renderRoom(previousPhase === room.phase && previousRound === roundKey(room));
    }
    errorMessage = '';
    failedAction = null;
    updateFeedback();
    updateCountdown();
    if (room.phase === 'closed') {
      stopTimers();
      session = null;
      saveSession();
    }
  }
  function schedulePoll(delay = 1000) {
    clearTimeout(pollTimer);
    if (active && session && room?.phase !== 'closed') pollTimer = setTimeout(poll, delay);
  }
  async function poll() {
    if (!active || !session || polling) return;
    if (pending) { schedulePoll(); return; }
    polling = true;
    const identity = session;
    const requestEpoch = epoch;
    const requestMutation = mutation;
    try {
      const result = await request(null, identity);
      if (active && session === identity && requestEpoch === epoch && requestMutation === mutation) adopt(result);
    } catch (error) {
      if (active && session === identity && requestEpoch === epoch && requestMutation === mutation) {
        if ([401, 403, 404, 410].includes(error.status)) {
          room = { ...(room || {}), code: identity.code, phase: 'closed', closeReason: error.message };
          session = null; saveSession(); stopTimers(); renderRoom(false);
        } else showError(error.message);
      }
    } finally { polling = false; schedulePoll(); }
  }

  function homeForm() {
    const join = settings.tab === 'join';
    return `<section class="hero online-home entrance"><div class="hero-copy"><div class="eyebrow"><span class="status-dot"></span> HEAD-TO-HEAD · ON YOUR OWN DEVICES</div><h1>Great minds<br>think <em>differently.</em></h1><p class="hero-description">Invite a friend. Find the answer they won’t.<br>Play together, wherever you are.<br><strong>Same question. Rarer answer. One winner.</strong></p><div class="rivalry-illustration"><div class="bubble">“I knew you’d say that.”</div>${mascot()}${mascot(true)}<span class="spark">✳</span></div></div><div class="setup-card online-setup"><div class="card-top"><span class="eyebrow">THE MATCHUP</span><span class="pill"><span class="status-dot"></span> Online duel</span></div><div class="online-tabs" role="group" aria-label="Create or join a room"><button type="button" data-online="tab" data-tab="create" aria-pressed="${!join}">Create a room</button><button type="button" data-online="tab" data-tab="join" aria-pressed="${join}">Join a room</button></div><h2>${join ? 'Your rival is waiting.' : 'A little friendly competition.'}</h2><p class="subcopy">${join ? 'Enter their room code and make yourself known.' : 'Create a private room. Send your friend the invite.'}</p><form id="online-room-form"><div class="online-fields"><div class="player-field"><label for="online-name">YOUR NAME</label><input id="online-name" name="name" maxlength="20" autocomplete="nickname" placeholder="What should we call you?" value="${esc(settings.name)}" required></div>${join ? `<div class="player-field"><label for="online-code">ROOM CODE</label><input class="online-code-input" id="online-code" name="code" maxlength="6" minlength="6" pattern="[A-Za-z0-9]{6}" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABC123" value="${esc(settings.code)}" required aria-describedby="online-code-hint"><small id="online-code-hint">Ask your friend for their six-character code.</small></div>` : ''}</div>${!join ? `<span class="field-title" id="online-mode-label">PICK YOUR PLAYGROUND</span><div class="mode-options" role="group" aria-labelledby="online-mode-label"><button type="button" class="mode-option" data-online="mode" data-mode="mix" aria-pressed="${settings.mode === 'mix'}">${icon('mix')}<span><strong>The mixed bag</strong><small>A bit of everything</small></span></button><button type="button" class="mode-option" data-online="mode" data-mode="world" aria-pressed="${settings.mode === 'world'}">${icon('globe')}<span><strong>World wanderer</strong><small>Geography & places</small></span></button></div><div class="settings-row"><span class="settings-label">${icon('clock')} Time per question</span><div class="timer-options" role="group" aria-label="Time per question"><button class="timer-option" type="button" data-online="timer" data-timed="true" aria-pressed="${settings.timed}">30 seconds</button><button class="timer-option" type="button" data-online="timer" data-timed="false" aria-pressed="${!settings.timed}">Untimed</button></div></div>` : ''}${feedbackMarkup()}<button type="submit" class="button primary wide" data-online-command${disabled(pending)}>${join ? 'Join the rivalry' : 'Create my room'} ${icon('arrow')}</button><div class="card-footnote"><span>Private room</span><span class="tiny-line"></span><span>5 rounds</span><span class="tiny-line"></span><span>No account needed</span></div></form><button class="text-button online-local-link" type="button" data-online="local">Together in person? Play on one device →</button></div></section><section class="rules-strip" aria-label="How online duels work"><article class="rule"><span class="rule-number">01</span><div><h3>Two devices. One rivalry.</h3><p>Create a room and share its invite.<br>Your friend joins on their own device.</p></div></article><article class="rule"><span class="rule-number">02</span><div><h3>Same prompt. Secret answers.</h3><p>Answer at the same time.<br>Reveal only when both answers are locked.</p></div></article><article class="rule"><span class="rule-number">03</span><div><h3>Find the less obvious.</h3><p>Harder correct answers score more.<br>Match your rival and you both get zero.</p></div></article></section>`;
  }
  function renderHome() {
    signature = '';
    app.innerHTML = homeForm();
    updateFeedback();
    if (pending) updatePending('Connecting to your room…');
  }
  function playerSlots() {
    return `<div class="online-player-slots">${[0, 1].map(index => {
      const entry = player(index);
      return `<div class="online-player-slot ${index ? 'purple' : ''}"><span class="player-dot ${index ? 'purple' : ''}"></span><div><strong>${entry ? esc(entry.name) : 'Waiting for your rival…'}${entry && index === myIndex() ? ' <small>(you)</small>' : ''}</strong><span>${!entry ? 'Share the room invite' : room.ready?.[index] ? 'Ready to play' : 'In the room'}</span></div>${entry && room.ready?.[index] ? '<span class="online-check" aria-label="Ready">✓</span>' : ''}</div>`;
    }).join('')}</div>`;
  }
  function lobbyScreen() {
    const joined = Boolean(player(1));
    return `<div class="game-card online-lobby"><span class="eyebrow">YOUR PRIVATE LITTLE RIVALRY</span><h1>${joined ? 'The rivals have arrived.' : 'One invite. One worthy rival.'}</h1><p>${joined ? 'Get comfortable. The first prompt appears when you’re both ready.' : 'Send this room to a friend. They join on their own phone, tablet or computer.'}</p><div class="online-room-code"><span class="field-title">ROOM CODE</span><strong>${esc(room.code)}</strong><button class="button secondary" type="button" data-online="copy-invite">Copy invite link ${icon('arrow')}</button></div>${copyMarkup()}${playerSlots()}<div class="online-room-settings"><span>${room.mode === 'world' ? 'World wanderer' : 'The mixed bag'}</span><span>5 rounds</span><span>${room.timed ? '30 seconds per question' : 'Untimed'}</span></div>${command('ready', ownReady() ? 'Ready. Waiting for your rival…' : joined ? 'I’m ready to play' : 'Waiting for your rival to join…', !joined || ownReady())}<p class="score-note">${room.timed ? 'Both players share one clock. Opening help does not pause it.' : 'Take your time. Answers stay hidden until you both lock in.'} Rooms expire after two hours.</p></div>`;
  }
  function scoreboard() {
    return `<div class="scoreboard" aria-label="Current scores">${[0, 1].map(index => `${index ? '<span class="score-vs">vs.</span>' : ''}<div class="score-player ${index ? 'purple' : ''}"><span class="score-name">${esc(player(index)?.name || 'Your rival')}${index === myIndex() ? ' (you)' : ''}</span><span class="score-value">${number(player(index)?.score)}</span></div>`).join('')}</div>`;
  }
  function answerScreen() {
    const q = room.question;
    if (!q) return '<div class="game-card online-wait"><h1>Preparing your prompt…</h1><p>Your room is connected. The next question is on its way.</p></div>';
    const locked = ownLocked();
    const opponentLocked = Boolean(room.locked?.[1 - myIndex()]);
    return `<div class="game-card"><div class="question-topline"><span class="category-tag">${esc(q.category)}</span><span class="timer-display" id="online-timer-display" aria-label="Time remaining">${icon('clock')}<span id="online-timer-text">${room.timed ? '30s' : 'Untimed'}</span></span></div>${room.timed ? '<div class="timer-track"><div class="timer-fill" id="online-timer-fill"></div></div>' : ''}<h1 class="question-title">${esc(q.prompt)}</h1><p class="question-hint">${esc(q.hint)}</p>${locked ? `<div class="online-locked" role="status">${icon('lock')}<div><strong>Your answer is locked.</strong><p>${opponentLocked ? 'Both answers are in. Getting the reveal ready…' : 'Your rival is still thinking. The reveal happens when you’ve both locked in.'}</p></div></div>` : `<form id="online-answer-form"><label class="answer-label" for="online-answer">YOUR SECRET ANSWER</label><input class="answer-input" id="online-answer" name="answer" maxlength="100" placeholder="Think beyond the first thing…" value="${esc(draft)}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"><div class="answer-actions"><button class="button primary" type="submit" data-online-command${disabled(pending)}>Lock my answer ${icon('arrow')}</button><button class="text-button" type="button" data-online="pass" data-online-command${disabled(pending)}>Pass</button></div></form>`}<div class="online-opponent-status" role="status"><span class="status-dot"></span>${opponentLocked ? 'Your rival has locked an answer.' : 'Your rival is thinking…'}</div><p class="turn-notice">${icon('lock')} ${room.timed ? 'Lock in before time runs out. Both players share the same clock.' : 'Your rival’s answer stays hidden until the reveal.'}</p></div>`;
  }
  function submissionFor(row, index) {
    return row.submissions?.find((entry, position) => (entry.playerIndex ?? position) === index) || { answer: '', points: 0 };
  }
  function revealScreen() {
    const row = room.history?.at(-1);
    if (!row) return '<div class="game-card online-wait"><h1>Getting the reveal ready…</h1></div>';
    const submissions = [0, 1].map(index => submissionFor(row, index));
    const high = Math.max(...submissions.map(s => number(s.points)));
    const tied = number(submissions[0].points) === number(submissions[1].points);
    const title = row.collision ? 'A meeting of the minds.' : !high ? 'A tricky one, that.' : tied ? 'Perfectly matched.' : 'One step less obvious.';
    const subtitle = row.collision ? 'Same correct answer. You both get zero this round.' : !high ? 'No points this time. There’s always a fresh prompt.' : tied ? 'Different answers. The very same points.' : `${player(submissions[0].points > submissions[1].points ? 0 : 1)?.name || 'Your rival'} takes this round.`;
    const alternatives = [...(row.question?.answers || [])].sort((a, b) => b.points - a.points).filter(answer => !submissions.some(s => s.label === answer.label)).slice(0, 3);
    return `<div class="game-card"><div class="reveal-intro"><span class="eyebrow">THE BIG REVEAL</span><h1>${title}</h1><p>${esc(subtitle)}</p></div><p class="reveal-prompt">${esc(row.question?.prompt)}</p><div class="answer-cards">${submissions.map((s, index) => `<article class="answer-card ${index ? 'purple' : ''}"><p class="answer-owner">${esc(player(index)?.name)} went with</p><h2 class="answer-text">${esc(s.answer ? s.valid ? s.label : s.answer : 'Passed')}</h2><div class="answer-points"><span>+${number(s.points)}</span><span class="rarity-label">${row.collision ? 'Same answer' : number(s.points) >= 90 ? 'Rare gem' : number(s.points) >= 65 ? 'Deep cut' : number(s.points) >= 40 ? 'Nice find' : number(s.points) ? 'Familiar face' : 'No points'}</span></div>${!s.valid ? `<p class="answer-feedback">${s.answer ? 'Not in this prompt’s answer set.' : 'No answer locked in.'}</p>` : ''}</article>`).join('')}</div>${alternatives.length ? `<div class="alternatives"><strong>OTHER GOOD FINDS</strong>${alternatives.map(a => `<span class="alternative">${esc(a.label)} <b>${number(a.points)}</b></span>`).join('')}</div>` : ''}${command('next', ownReady() ? 'Waiting for your rival…' : room.roundIndex + 1 >= room.rounds ? 'See the final scores' : 'Next question', ownReady())}<p class="score-note">${ownReady() ? 'Your rival will join you when they’re ready.' : 'Both players continue together.'} Points reflect hand-rated difficulty.</p></div>`;
  }
  function resultsScreen() {
    const tied = number(player(0)?.score) === number(player(1)?.score);
    const winner = number(player(0)?.score) > number(player(1)?.score) ? 0 : 1;
    return `<div class="game-card"><div class="result-heading"><div class="trophy">${icon('trophy')}</div><span class="eyebrow">BRAGGING RIGHTS, EARNED</span><h1>${tied ? 'Two uncommon minds.<br>One very fair draw.' : `${esc(player(winner)?.name)} takes<br>the less obvious crown.`}</h1><p>${tied ? 'Great rivals really do think alike. Settle it with a rematch?' : 'A little knowledge. A little nerve. A lot to brag about.'}</p></div><div class="final-scores">${[0, 1].map(index => `<div class="final-score ${index ? 'purple' : ''}"><span class="name">${esc(player(index)?.name)}</span><span class="number">${number(player(index)?.score)}</span><small>${!tied && index === winner ? 'RARE RIVAL' : 'POINTS'}</small></div>`).join('')}</div><table class="results-table"><caption class="field-title" style="text-align:left">YOUR DUEL, ROUND BY ROUND</caption><thead><tr><th scope="col">PROMPT</th>${[0, 1].map(index => `<th scope="col">${esc(player(index)?.name)}</th>`).join('')}</tr></thead><tbody>${(room.history || []).map((row, index) => `<tr><td>${index + 1}. ${esc(row.question?.prompt)}</td>${[0, 1].map(i => { const s = submissionFor(row, i); return `<td><span class="result-answer">${esc(s.answer ? s.valid ? s.label : s.answer : 'Passed')}</span><strong>+${number(s.points)}</strong></td>`; }).join('')}</tr>`).join('')}</tbody></table><div class="results-actions">${command('rematch', ownReady() ? 'Rematch requested…' : 'Demand a rematch', ownReady())}<button class="button secondary" type="button" data-online="copy-score">Copy scorecard ${icon('mix')}</button></div>${copyMarkup()}<p class="score-note">${ownReady() ? 'Waiting for your rival to accept the rematch.' : 'A rematch starts when you both agree.'}</p></div>`;
  }
  function closedScreen() {
    const otherLeft = room.closedByIndex != null && room.closedByIndex !== myIndex();
    return `<div class="game-card online-wait">${mascot()}<span class="eyebrow">UNTIL THE NEXT RIVALRY</span><h1>${otherLeft ? 'Your rival left the room.' : 'This room is closed.'}</h1><p>${esc(room.closeReason || room.reason || 'Start a fresh room and invite your friend to another duel.')}</p>${command('new-room', 'Back to the clubhouse')}</div>`;
  }
  function renderRoom(preserveFocus) {
    const field = app.querySelector('#online-answer');
    const hadFocus = preserveFocus && field === document.activeElement;
    const selection = hadFocus ? [field.selectionStart, field.selectionEnd] : null;
    if (field && preserveFocus) draft = field.value;
    const phase = room.phase;
    const dots = Array.from({ length: room.rounds || 5 }, (_, index) => `<span class="round-dot ${index < room.roundIndex ? 'done' : index === room.roundIndex ? 'active' : ''}"></span>`).join('');
    const content = phase === 'closed' ? closedScreen() : phase === 'lobby' || phase === 'ready' ? lobbyScreen() : phase === 'answer' ? answerScreen() : phase === 'reveal' ? revealScreen() : resultsScreen();
    app.innerHTML = `<section class="play-layout online-play entrance"><div class="match-topline"><button class="text-button" type="button" data-online="home">${phase === 'closed' ? 'Back to the clubhouse' : 'Leave room'}</button><span class="eyebrow">${phase === 'closed' ? 'ROOM CLOSED' : phase === 'lobby' || phase === 'ready' ? `ROOM ${esc(room.code)}` : phase === 'results' ? 'THE FINAL WORD' : `ROUND ${number(room.roundIndex) + 1} OF ${number(room.rounds)}`}</span><div class="round-dots" aria-hidden="true">${dots}</div></div>${['answer', 'reveal'].includes(phase) ? scoreboard() : ''}${feedbackMarkup()}${content}</section>`;
    updateFeedback();
    if (!preserveFocus) focusScreen();
    const nextField = app.querySelector('#online-answer');
    if (nextField && (hadFocus || !preserveFocus) && !document.querySelector('dialog[open]')) {
      nextField.focus({ preventScroll: true });
      if (selection) nextField.setSelectionRange(...selection);
    }
    updatePending(pending ? 'Updating your room…' : '');
    updateCountdown();
  }
  function updateCountdown() {
    if (!active || room?.phase !== 'answer' || !room.timed) return;
    const text = app.querySelector('#online-timer-text');
    if (!text) return;
    const remaining = Math.max(0, number(room.deadline) - Date.now() - offset);
    const seconds = Math.ceil(remaining / 1000);
    text.textContent = `${seconds}s`;
    app.querySelector('#online-timer-display')?.classList.toggle('urgent', seconds <= 8);
    const fill = app.querySelector('#online-timer-fill');
    if (fill) { fill.style.width = `${Math.min(100, remaining / 300)}%`; fill.classList.toggle('urgent', seconds <= 8); }
    if (!seconds && !ownLocked()) {
      app.querySelectorAll('#online-answer-form button').forEach(button => { button.disabled = true; });
      const status = app.querySelector('#online-action-status');
      if (status && !pending) status.textContent = 'Time’s up. Waiting for the reveal…';
    }
  }

  async function connectRoom() {
    if (pending) return;
    clearTimeout(pollTimer);
    const form = app.querySelector('#online-room-form');
    if (!form) return;
    let body;
    if (session?.intent) {
      body = { ...session.intent, code: session.code, sessionToken: session.token };
    } else {
      if (!form.reportValidity()) return;
      settings.name = form.elements.name.value.trim();
      settings.code = form.elements.code?.value.trim().toUpperCase() || settings.code;
      if (!settings.name) { showError('Enter your name to join the rivalry.'); return; }
      const token = randomToken();
      const code = settings.tab === 'join' ? settings.code : randomCode();
      body = settings.tab === 'join'
        ? { action: 'join', code, sessionToken: token, name: settings.name }
        : { action: 'create', code, sessionToken: token, name: settings.name, mode: settings.mode, timed: settings.timed };
      // Persist the intended seat before sending. A lost response must not create
      // a new guest identity or a second room on retry / page refresh.
      session = { code, token, intent: { ...body } };
      saveSession();
    }
    pending = true; showError(''); updatePending(settings.tab === 'join' ? 'Joining your rival…' : 'Creating your private room…');
    const requestEpoch = epoch;
    try {
      let result;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try { result = await request(body, null); break; }
        catch (error) {
          if (body.action !== 'create' || error.code !== 'ROOM_CODE_TAKEN' || attempt === 2) throw error;
          if (!active || requestEpoch !== epoch) return;
          body.code = randomCode(); session.code = body.code; session.intent = { ...body }; saveSession();
        }
      }
      if (!active || requestEpoch !== epoch) return;
      if (!result.token || !result.room?.code) throw new Error('The room response was incomplete. Please try again.');
      session = { code: result.room.code, token: result.token };
      saveSession(); setRoomUrl(session.code);
      pending = false; signature = ''; adopt(result);
      clearInterval(clockTimer); clockTimer = setInterval(updateCountdown, 250); schedulePoll();
    } catch (error) {
      if (active && requestEpoch === epoch) {
        if (error.status) { session = null; saveSession(); }
        showError(error.message, { action: 'connect' });
        if (!error.status && session?.intent) {
          clearTimeout(pollTimer); pollTimer = setTimeout(() => { if (active && session?.intent) connectRoom(); }, 2000);
        }
      }
    }
    finally { if (requestEpoch === epoch) { pending = false; updatePending(); } }
  }
  async function performAction(action, answer) {
    if (!session || !room || pending || !active) return;
    if (action === 'answer' && (room.phase !== 'answer' || ownLocked())) return;
    const identity = session;
    const requestEpoch = epoch;
    const body = { action, code: session.code, generation: room.generation, roundIndex: room.roundIndex };
    if (action === 'answer') body.answer = answer;
    pending = true; mutation += 1; showError(''); updatePending(action === 'answer' ? 'Locking your secret answer…' : 'Updating your room…');
    try {
      const result = await request(body, identity);
      if (active && session === identity && requestEpoch === epoch) { pending = false; adopt(result); }
    } catch (error) {
      if (active && session === identity && requestEpoch === epoch) showError(error.message, { ...body });
    } finally {
      if (requestEpoch === epoch) { pending = false; updatePending(); updateCountdown(); schedulePoll(250); }
    }
  }
  async function copyText(text, success) {
    const status = app.querySelector('#online-copy-status');
    try {
      await navigator.clipboard.writeText(text);
      if (status?.isConnected) status.textContent = success;
    } catch {
      const fallback = app.querySelector('#online-copy-fallback');
      const field = app.querySelector('#online-copy-text');
      if (fallback && field) {
        fallback.hidden = false; field.value = text; field.focus(); field.select();
        if (status) status.textContent = 'Select and copy the text below.';
      }
    }
  }
  function copyScore() {
    const rows = (room.history || []).map(row => {
      const a = submissionFor(row, 0), b = submissionFor(row, 1);
      return a.points === b.points ? '🟰' : a.points > b.points ? '🟩' : '🟪';
    }).join(' ');
    return copyText(`RARE RIVALS · Online head-to-head\n${player(0)?.name} ${number(player(0)?.score)} — ${number(player(1)?.score)} ${player(1)?.name}\n${rows}\nSame question. Rarer answer. One winner.`, 'Scorecard copied. Brag responsibly.');
  }

  function leave() {
    const identity = session;
    const current = room;
    epoch += 1; mutation += 1;
    stopTimers(); active = false; session = null; room = null; signature = ''; pending = false;
    errorMessage = ''; failedAction = null; draft = ''; draftRound = '';
    saveSession(); setRoomUrl(null);
    if (identity) {
      fetch('/api/rooms', { method: 'POST', credentials: 'same-origin', keepalive: true,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${identity.token}` },
        body: JSON.stringify({ action: 'leave', code: identity.code, generation: current?.generation, roundIndex: current?.roundIndex }),
      }).catch(() => {});
    }
  }
  function showLeaveConfirmation(callback) {
    let dialog = document.querySelector('#online-leave-dialog');
    if (dialog) dialog.remove();
    dialog = document.createElement('dialog');
    dialog.id = 'online-leave-dialog';
    dialog.setAttribute('aria-labelledby', 'online-leave-title');
    dialog.innerHTML = '<span class="eyebrow">CALLING IT A DAY?</span><h2 id="online-leave-title">Leave this room?</h2><p>Your rival will be told that you left. You can create a new room whenever you like.</p><div class="exit-buttons"><button class="button secondary" type="button" data-online-dialog="cancel">Keep playing</button><button class="button primary" type="button" data-online-dialog="leave">Leave room</button></div>';
    dialog.addEventListener('click', event => {
      const choice = event.target.closest('[data-online-dialog]')?.dataset.onlineDialog;
      if (choice === 'cancel') dialog.close();
      if (choice === 'leave') { dialog.close(); callback(); }
    });
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    document.body.append(dialog); dialog.showModal();
  }
  function home() {
    const showHome = () => { leave(); active = true; settings.code = ''; renderHome(); focusScreen(); };
    if (session && room?.phase !== 'closed') showLeaveConfirmation(showHome);
    else showHome();
  }
  function playLocal() {
    const go = () => { leave(); onLocal(); };
    if (session && room?.phase !== 'closed') showLeaveConfirmation(go);
    else go();
  }
  function start() {
    active = true;
    stopTimers(); signature = ''; errorMessage = '';
    const invitedCode = new URL(location.href).searchParams.get('room')?.trim().toUpperCase() || '';
    settings.code = invitedCode;
    settings.tab = invitedCode ? 'join' : 'create';
    let saved;
    try { saved = JSON.parse(sessionStorage.getItem(sessionKey)); } catch {}
    if (saved && typeof saved.token === 'string' && /^[A-Z0-9]{6}$/.test(saved.code) && (!invitedCode || invitedCode === saved.code)) {
      session = { code: saved.code, token: saved.token, ...(saved.intent ? { intent: saved.intent } : {}) };
      if (session.intent) {
        settings.tab = session.intent.action === 'join' ? 'join' : 'create';
        settings.name = session.intent.name || '';
        settings.code = session.code;
        settings.mode = session.intent.mode === 'world' ? 'world' : 'mix';
        settings.timed = session.intent.timed !== false;
        renderHome(); connectRoom(); return;
      }
      app.innerHTML = `<section class="play-layout online-play"><div class="game-card online-wait"><span class="eyebrow">ROOM ${esc(session.code)}</span><h1>Rejoining your rivalry…</h1><p>Your place in the room is saved on this device.</p><button class="text-button" type="button" data-online="home">Leave room</button>${feedbackMarkup()}</div></section>`;
      clockTimer = setInterval(updateCountdown, 250); poll();
    } else { session = null; room = null; renderHome(); }
  }

  app.addEventListener('input', event => {
    if (!active) return;
    if (event.target.id === 'online-answer') draft = event.target.value;
    if (event.target.id === 'online-name') settings.name = event.target.value;
    if (event.target.id === 'online-code') settings.code = event.target.value.toUpperCase();
  });
  app.addEventListener('submit', event => {
    if (!active) return;
    if (event.target.id === 'online-room-form') { event.preventDefault(); connectRoom(); }
    if (event.target.id === 'online-answer-form') {
      event.preventDefault(); draft = new FormData(event.target).get('answer'); performAction('answer', draft);
    }
  });
  app.addEventListener('click', event => {
    if (!active) return;
    const button = event.target.closest('[data-online]');
    if (!button || button.disabled) return;
    const action = button.dataset.online;
    if (action === 'tab' && !pending) { settings.tab = button.dataset.tab; errorMessage = ''; renderHome(); }
    if (action === 'mode') settings.mode = button.dataset.mode;
    if (action === 'timer') settings.timed = button.dataset.timed === 'true';
    if (action === 'mode' || action === 'timer') button.parentElement.querySelectorAll('button').forEach(entry => entry.setAttribute('aria-pressed', String(entry === button)));
    if (action === 'ready' || action === 'next' || action === 'rematch') performAction(action);
    if (action === 'pass') performAction('answer', '');
    if (action === 'home' || action === 'new-room') home();
    if (action === 'local') playLocal();
    if (action === 'copy-invite') copyText(inviteUrl(), 'Invite copied. Send it to your rival.');
    if (action === 'copy-score') copyScore();
    if (action === 'retry') {
      const retry = failedAction;
      if (!session || retry?.action === 'connect' || session.intent) connectRoom();
      else if (retry && retry.action !== 'connect' && retry.generation === room?.generation && retry.roundIndex === room?.roundIndex) performAction(retry.action, retry.answer);
      else poll();
    }
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && active && session) { updateCountdown(); schedulePoll(0); } });
  window.addEventListener('online', () => { if (active && session) schedulePoll(0); });

  return { start, home, isActive: () => active, leave };
}
