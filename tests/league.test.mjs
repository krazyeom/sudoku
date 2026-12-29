import test from 'node:test';
import assert from 'node:assert/strict';
import { openLeague } from '../lib/league.mjs';
import { commerce } from '../lib/commerce.mjs';
import { reminders } from '../lib/reminders.mjs';

const make = league => league.identify({headers:{}},{setHeader(){}});
test('attendance, seasonal ranks, badge locks and KST reset',()=>{
  const l = openLeague(':memory:');
  const a=make(l), b=make(l);
  const day=86400000, sunday=Date.parse('2026-12-13T14:59:00Z');
  for(let i=6;i>=0;i--) l.claim(a,sunday-day*i);
  l.claim(a,sunday);
  assert.equal(l.player(a).hints,9);
  l.claim(a,sunday+day*2);
  assert.equal(l.player(a).streak,1);
  assert.throws(()=>l.customize(a,'test','⚔️'));
  l.settle(a,b,'normal',sunday);
  l.customize(a,'test','⚔️');
  assert.equal(l.view(b,sunday).leaders[0].name,'test');
  assert.equal(l.view(b,sunday+60000).leaders.length,0);
  assert.equal(l.view(b,sunday+60000).global[0].rp,175);
  for(let i=0;i<8;i++) l.settle(a,b,'normal');
  assert.notEqual(l.tier(a),l.tier(b));
});

test('payment must be paid, owned and for the configured price',async()=>{
  const league=openLeague(':memory:'), id=make(league);
  const session={metadata:{duel:id,price:'price'},mode:'payment',payment_status:'unpaid'};
  const shop=commerce(league,{STRIPE_SECRET_KEY:'key',STRIPE_PRICE_ID:'price',STRIPE_WEBHOOK_SECRET:'secret',SITE_URL:'https://example.org'},
    {checkout:{sessions:{retrieve:async()=>session}}});
  await assert.rejects(shop.verify(id,'cs_test'));
  session.payment_status='paid';
  await assert.rejects(shop.verify(make(league),'cs_test'));
  assert.equal(league.player(id).premium,0);
  await shop.verify(id,'cs_test');
  assert.equal(league.player(id).premium,1);
});

test('push follows local time once per day and stops on unsubscribe',async()=>{
  const sent=[];
  const push=reminders(':memory:',async (...args)=>sent.push(args));
  const subscription={endpoint:'https://fcm.googleapis.com/fcm/send/test',keys:{auth:Buffer.alloc(16).toString('base64url'),p256dh:Buffer.alloc(65).toString('base64url')}};
  push.configure({subscription,zone:'Asia/Seoul',time:'09:00',action:'save'});
  await push.tick(new Date('2026-12-15T00:01:00Z'));
  assert.equal(sent.length,0);
  await push.tick(new Date('2026-12-15T00:00:00Z'));
  await push.tick(new Date('2026-12-15T00:00:30Z'));
  assert.equal(sent.length,1);
  push.configure({subscription,action:'remove'});
  await push.tick(new Date('2026-12-16T00:00:00Z'));
  assert.equal(sent.length,1);
});
