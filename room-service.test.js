import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createRoomsHandler } from './room-service.js';
import { createMemoryStore, createRedisStore, getRoomStore } from './room-store.js';

function client(handler) {
  return async ({ method = 'POST', code, token, body, contentType = 'application/json' } = {}) => {
    const request = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
    request.method = method;
    request.url = `/api/rooms${code ? `?code=${code}` : ''}`;
    request.headers = { 'content-type': contentType, ...(token ? { authorization: `Bearer ${token}` } : {}) };
    request.socket = { remoteAddress: '127.0.0.1' };
    const headers = {};
    let data;
    const response = { statusCode: 200, setHeader(key,value) { headers[key]=value; }, end(text) { data=JSON.parse(text); } };
    await handler(request,response);
    return { status:response.statusCode, data, headers };
  };
}
const action = (session,name,extra={}) => ({ token:session.token, body:{action:name,code:session.room.code,generation:session.room.generation,roundIndex:session.room.roundIndex,...extra} });
async function setup(timed=false) {
  const store=createMemoryStore();
  const a=client(createRoomsHandler({store}));
  // Two handlers represent independent serverless invocations sharing one store.
  const b=client(createRoomsHandler({store}));
  const host=await a({body:{action:'create',name:'Alex',mode:'world',timed}});
  assert.equal(host.status,201);
  const guest=await b({body:{action:'join',code:host.data.room.code,name:'Riley'}});
  assert.equal(guest.status,200);
  return {store,a,b,host:host.data,guest:guest.data};
}

test('independent clients share a room without leaking credentials or answers',async()=>{
  const {store,a,b,host,guest}=await setup();
  const poll=await a({method:'GET',code:host.room.code,token:host.token});
  assert.equal(poll.data.room.players.length,2);
  assert.equal(poll.data.room.question,null);
  const raw=JSON.stringify(poll.data);
  assert(!raw.includes(host.token));assert(!raw.includes(guest.token));
  assert.equal(raw.includes('questionBank'),false);
  await Promise.all([a(action(host,'ready')),b(action(guest,'ready'))]);
  const now=await a({method:'GET',code:host.room.code,token:host.token});
  assert.equal(now.data.room.phase,'answer');
  assert.equal(now.data.room.question.answers,undefined);
  const privateRoom=(await store.read(host.room.code)).room;
  const answer=privateRoom.questions[0].answers[0];
  await a(action(host,'answer',{answer:answer.label}));
  const hidden=await b({method:'GET',code:host.room.code,token:guest.token});
  assert.deepEqual(hidden.data.room.locked,[true,false]);
  assert.deepEqual(hidden.data.room.history,[]);
  assert.deepEqual(hidden.data.room.players.map(p=>p.score),[0,0]);
  assert.equal(JSON.stringify(hidden.data).includes('"answer":'),false);
  const reveal=await b(action(guest,'answer',{answer:answer.aliases[0] || answer.label.toUpperCase()}));
  assert.equal(reveal.data.room.phase,'reveal');
  assert.equal(reveal.data.room.history[0].collision,true);
  assert.deepEqual(reveal.data.room.players.map(p=>p.score),[0,0]);
  assert.match(reveal.headers['Cache-Control'],/no-store/);
});

test('concurrent joins reserve only one rival seat',async()=>{
  const store=createMemoryStore();const request=client(createRoomsHandler({store}));
  const made=(await request({body:{action:'create',name:'Host',timed:false}})).data;
  const results=await Promise.all(['One','Two'].map(name=>request({body:{action:'join',code:made.room.code,name}})));
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  assert.equal((await store.read(made.room.code)).room.players.length,2);
});

test('create and join retries recover seats after a lost response',async()=>{
  const store=createMemoryStore();const request=client(createRoomsHandler({store}));
  const body={action:'create',code:'ABC234',name:'Alex',sessionToken:'a'.repeat(32),timed:false};
  const made=await request({body});
  const retry=await request({body});
  assert.equal(made.status,201);assert.equal(retry.status,200);
  assert.equal(retry.data.token,made.data.token);
  assert.equal(retry.data.room.code,made.data.room.code);
  const join={action:'join',code:'ABC234',name:'Riley',sessionToken:'b'.repeat(32)};
  assert.equal((await request({body:join})).status,200);
  const joined=await request({body:join});
  assert.equal(joined.status,200);assert.equal(joined.data.token,join.sessionToken);
  assert.equal(joined.data.room.players.length,2);
  assert.equal((await request({body:{...body,sessionToken:'c'.repeat(32)}})).data.error.code,'ROOM_CODE_TAKEN');
});

test('concurrent answers score once, and stale submissions cannot enter later rounds',async()=>{
  const {store,a,b,host,guest}=await setup();
  await Promise.all([a(action(host,'ready')),b(action(guest,'ready'))]);
  const q=(await store.read(host.room.code)).room.questions[0];
  const [left,right]=[q.answers[0],q.answers.at(-1)];
  await Promise.all([a(action(host,'answer',{answer:left.label})),b(action(guest,'answer',{answer:right.label}))]);
  let state=(await a({method:'GET',code:host.room.code,token:host.token})).data.room;
  assert.deepEqual(state.players.map(p=>p.score),[left.points,right.points]);
  await a(action(host,'answer',{answer:left.label}));
  state=(await b({method:'GET',code:host.room.code,token:guest.token})).data.room;
  assert.deepEqual(state.players.map(p=>p.score),[left.points,right.points]);
  await Promise.all([a(action(host,'next')),b(action(guest,'next'))]);
  const late=await a(action(host,'answer',{answer:left.label}));
  assert.equal(late.status,409);
  assert.equal(late.data.error.code,'STALE_ACTION');
  state=(await b({method:'GET',code:host.room.code,token:guest.token})).data.room;
  assert.equal(state.roundIndex,1);assert.deepEqual(state.locked,[false,false]);
});

test('server deadline persists a reveal even when the late answer is rejected',async()=>{
  const {store,a,b,host,guest}=await setup(true);
  await Promise.all([a(action(host,'ready')),b(action(guest,'ready'))]);
  const stored=await store.read(host.room.code);
  stored.room.deadline=Date.now()-1;
  assert(await store.compareAndSet(host.room.code,stored.raw,stored.room));
  const late=await a(action(host,'answer',{answer:'Late answer'}));
  assert.equal(late.status,409);
  const poll=await b({method:'GET',code:host.room.code,token:guest.token});
  assert.equal(poll.data.room.phase,'reveal');
  assert.deepEqual(poll.data.room.history[0].submissions.map(s=>s.answer),['','']);
});

test('requests enforce sessions, code/name/answer limits, room capacity and JSON',async()=>{
  const {a,b,host}=await setup();
  assert.equal((await a({method:'GET',code:host.room.code})).status,401);
  assert.equal((await a({method:'GET',code:host.room.code,token:'x'.repeat(32)})).status,403);
  assert.equal((await a({method:'GET',code:'bad',token:host.token})).status,400);
  assert.equal((await b({body:{action:'join',code:host.room.code,name:'Third'}})).status,409);
  assert.equal((await a({body:{action:'create',name:'x'.repeat(21)}})).status,400);
  assert.equal((await a({body:{action:'create',name:'A'},contentType:'text/plain'})).status,415);
  assert.equal((await a({body:{action:'create',name:'A',extra:'x'.repeat(5000)}})).status,413);
  assert.equal((await a({method:'DELETE'})).status,405);
  assert.equal((await a(action(host,'leave'))).data.room.phase,'closed');
});

test('Vercel never falls back to a process-local room store',()=>{
  const old=process.env.VERCEL;
  process.env.VERCEL='1';
  try { assert.throws(()=>getRoomStore(),{status:503,code:'ROOMS_UNAVAILABLE'}); }
  finally { if(old===undefined)delete process.env.VERCEL;else process.env.VERCEL=old; }
});

test('Redis adapter hides service errors and preserves compare-and-set contracts',async()=>{
  const commands=[];
  const store=createRedisStore({url:'https://example.upstash.io',token:'not-a-real-secret',fetch:async(url,request)=>{
    const args=JSON.parse(request.body);commands.push(args);
    return {ok:true,json:async()=>({result:args[0]==='GET'?null:1})};
  }});
  assert.equal(await store.read('ABC234'),null);
  assert.equal(await store.compareAndSet('ABC234',null,{expiresAt:Date.now()+60_000}),true);
  assert.equal(commands[1][0],'EVAL');assert.equal(commands[1][4],'__missing__');
  const broken=createRedisStore({url:'https://example.upstash.io',token:'secret',fetch:async()=>({ok:true,json:async()=>({error:'sensitive backend details'})})});
  await assert.rejects(broken.read('ABC234'),caught=>caught.status===503&&!caught.message.includes('sensitive'));
});
