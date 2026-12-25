import { randomBytes } from 'node:crypto';
import { createRoom, joinRoom, applyRoomAction, advanceTime, roomSnapshot } from './room-domain.js';
import { getRoomStore } from './room-store.js';

export class RequestError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
const error = (status, code, message) => new RequestError(status, code, message);
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode() { return [...randomBytes(6)].map(byte => alphabet[byte % alphabet.length]).join(''); }
function newToken() { return randomBytes(24).toString('base64url'); }
function requestedToken(value) {
  if (value === undefined) return newToken();
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{32}$/.test(value)) throw error(400,'INVALID_SESSION','Please start a fresh player session.');
  return value;
}
function roomCode(value) {
  if (typeof value !== 'string' || !/^[A-Z2-9]{6}$/.test(value.trim().toUpperCase())) throw error(400,'INVALID_CODE','Enter a six-character room code.');
  return value.trim().toUpperCase();
}
function bearer(request) {
  const header = request.headers.authorization;
  if (typeof header !== 'string' || !/^Bearer [A-Za-z0-9_-]{32}$/.test(header)) throw error(401,'SESSION_REQUIRED','Join this room to keep playing.');
  return header.slice(7);
}
async function requestBody(request) {
  if (request.body !== undefined) {
    if (Buffer.isBuffer(request.body)) request.body = request.body.toString('utf8');
    if (typeof request.body === 'string') {
      if (Buffer.byteLength(request.body) > 4096) throw error(413,'BODY_TOO_LARGE','That request is too large.');
      try { return JSON.parse(request.body); } catch { throw error(400,'INVALID_JSON','Please send a valid request.'); }
    }
    if (JSON.stringify(request.body).length > 4096) throw error(413,'BODY_TOO_LARGE','That request is too large.');
    return request.body;
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 4096) throw error(413,'BODY_TOO_LARGE','That request is too large.');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw error(400,'INVALID_JSON','Please send a valid request.'); }
}

/** Optimistic writes keep simultaneous player actions from overwriting one another. */
async function updateRoom(store, code, operation) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const stored = await store.read(code);
    if (!stored || stored.room.expiresAt <= Date.now()) throw error(404,'ROOM_NOT_FOUND','This room has expired or does not exist. Create a fresh duel.');
    const room = stored.room;
    let value;
    let failure;
    try { value = operation(room, Date.now()); } catch (caught) { failure = caught; }
    if (JSON.stringify(room) === stored.raw || await store.compareAndSet(code, stored.raw, room)) {
      if (failure) throw failure;
      return value;
    }
  }
  throw error(409,'ROOM_BUSY','Both players moved at once. Please try again.');
}

export function createRoomsHandler({ store: configuredStore } = {}) {
  return async function roomsHandler(request, response) {
    response.setHeader('Content-Type','application/json; charset=utf-8');
    response.setHeader('Cache-Control','no-store, private');
    response.setHeader('X-Content-Type-Options','nosniff');
    const send = (status, body) => { response.statusCode = status; response.end(JSON.stringify(body)); };
    try {
      const url = new URL(request.url, 'http://localhost');
      if (!['GET','POST'].includes(request.method)) {
        response.setHeader('Allow','GET, POST');
        throw error(405,'METHOD_NOT_ALLOWED','Use GET or POST for online rooms.');
      }
      const store = configuredStore || getRoomStore();
      if (request.method === 'GET') {
        const code = roomCode(url.searchParams.get('code'));
        const token = bearer(request);
        const room = await updateRoom(store, code, (room, now) => {
          roomSnapshot(room, token, now); // Authenticate before advancing any state.
          advanceTime(room, now);
          return roomSnapshot(room, token, now);
        });
        send(200,{room}); return;
      }
      if (!String(request.headers['content-type'] || '').toLowerCase().startsWith('application/json')) throw error(415,'JSON_REQUIRED','Please send a JSON room request.');
      const body = await requestBody(request);
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw error(400,'INVALID_REQUEST','Please send a valid room request.');
      const action = body.action;
      if (action === 'create' || action === 'join') {
        const forwarded = process.env.VERCEL ? request.headers['x-forwarded-for'] : null;
        const address = typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : request.socket?.remoteAddress || 'local';
        if (!await store.consumeRateLimit(`entry:${address}`, 20, 60)) throw error(429,'SLOW_DOWN','A few too many rooms at once. Try again in a minute.');
        const token = requestedToken(body.sessionToken);
        if (action === 'create') {
          if (body.mode !== undefined && !['mix','world'].includes(body.mode)) throw error(400,'INVALID_MODE','Choose mixed trivia or geography.');
          if (body.timed !== undefined && typeof body.timed !== 'boolean') throw error(400,'INVALID_TIMER','Choose timed or untimed play.');
          const proposedCode = body.code === undefined ? null : roomCode(body.code);
          for (let attempt = 0; attempt < 8; attempt++) {
            const code = proposedCode || newCode();
            const now = Date.now();
            if (proposedCode) {
              const existing = await store.read(code);
              if (existing) {
                try { send(200,{token,room:roomSnapshot(existing.room,token,now)}); return; }
                catch { throw error(409,'ROOM_CODE_TAKEN','That room code is in use. Please try again.'); }
              }
            }
            const room = createRoom({code,name:body.name,token,mode:body.mode || 'mix',timed:body.timed ?? true,now});
            if (await store.compareAndSet(code,null,room)) { send(201,{token,room:roomSnapshot(room,token,now)}); return; }
          }
          throw error(503,'ROOMS_BUSY','We could not make a room just now. Try again.');
        }
        const code = roomCode(body.code);
        const room = await updateRoom(store,code,(room,now)=>{
          joinRoom(room,{name:body.name,token,now});
          return roomSnapshot(room,token,now);
        });
        send(200,{token,room}); return;
      }
      if (!['ready','answer','next','rematch','leave'].includes(action)) throw error(400,'INVALID_ACTION','That room action is not available.');
      const code = roomCode(body.code);
      const token = bearer(request);
      if (!await store.consumeRateLimit(`player:${code}:${token}`,120,60)) throw error(429,'SLOW_DOWN','Please wait a moment before trying again.');
      const room = await updateRoom(store,code,(room,now)=>{
        roomSnapshot(room,token,now);
        advanceTime(room,now);
        applyRoomAction(room,token,{action,answer:body.answer,generation:body.generation,roundIndex:body.roundIndex},now);
        return roomSnapshot(room,token,now);
      });
      send(200,{room});
    } catch (caught) {
      const status = Number.isInteger(caught.status) && caught.status >= 400 && caught.status <= 599 ? caught.status : 500;
      send(status,{error:{code:status===500?'INTERNAL_ERROR':caught.code || 'REQUEST_FAILED',message:status===500?'We hit a snag. Please try again.':caught.message}});
    }
  };
}
