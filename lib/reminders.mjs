import Database from 'libsql';
import * as webpush from 'web-push';
import { createHash } from 'node:crypto';

const hash = endpoint => createHash('sha256').update(endpoint).digest('hex');

function validate(subscription) {
  const url = new URL(subscription.endpoint);
  const supported = ['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'].includes(url.hostname)
    || url.hostname.endsWith('.notify.windows.com') || url.hostname.endsWith('.push.apple.com');
  if (!supported || url.protocol !== 'https:' || url.port || url.username || url.password ||
      Buffer.from(subscription.keys.auth,'base64url').length !== 16 ||
      Buffer.from(subscription.keys.p256dh,'base64url').length !== 65) throw new Error('Invalid subscription');
}

function localTime(zone, date) {
  const parts = new Intl.DateTimeFormat('en-CA', {timeZone:zone, year:'numeric', month:'2-digit', day:'2-digit',
    hour:'2-digit', minute:'2-digit', hourCycle:'h23'}).formatToParts(date);
  const {year,month,day,hour,minute} = Object.fromEntries(parts.map(p => [p.type,p.value]));
  return {date:`${year}-${month}-${day}`, time:`${hour}:${minute}`};
}

export function reminders(path, deliver = webpush.sendNotification.bind(webpush)) {
  const db = new Database(path);
  db.exec(`CREATE TABLE IF NOT EXISTS vapid (id INTEGER PRIMARY KEY, pair TEXT);
    CREATE TABLE IF NOT EXISTS reminders (id TEXT PRIMARY KEY, subscription TEXT, zone TEXT, time TEXT, language TEXT, sent TEXT DEFAULT '');`);
  if (!db.prepare('SELECT id FROM vapid').get()) db.prepare('INSERT INTO vapid VALUES(1,?)').run(JSON.stringify(webpush.generateVAPIDKeys()));
  const keys = JSON.parse(db.prepare('SELECT pair FROM vapid').get().pair);
  const vapidDetails = {...keys, subject:process.env.VAPID_SUBJECT || 'https://sudoku.krazyeom.com'};
  function configure({action, subscription, zone, time, language}) {
    validate(subscription);
    const id = hash(subscription.endpoint);
    if (action === 'remove') db.prepare('DELETE FROM reminders WHERE id=?').run(id);
    if (action === 'save') {
      if (typeof zone !== 'string' || typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('Invalid schedule');
      localTime(zone,new Date());
      db.prepare(`INSERT INTO reminders(id,subscription,zone,time,language) VALUES(?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET subscription=excluded.subscription,zone=excluded.zone,time=excluded.time,language=excluded.language`)
        .run(id,JSON.stringify(subscription),zone,time,language === 'en' ? 'en' : 'ko');
    }
    return db.prepare('SELECT time,zone FROM reminders WHERE id=?').get(id) ?? {};
  }
  let running = false;
  async function tick(now = new Date()) {
    if (running) return;
    running = true;
    try {
      for (const {zone} of db.prepare('SELECT DISTINCT zone FROM reminders').all()) {
        const {date,time} = localTime(zone,now);
        const due = db.prepare('SELECT * FROM reminders WHERE zone=? AND time=? AND sent<>?').all(zone,time,date);
        for (let i=0; i<due.length; i+=25) {
          await Promise.all(due.slice(i,i+25).map(async row => {
            try {
              await deliver(JSON.parse(row.subscription),JSON.stringify({language:row.language}),{vapidDetails, TTL:3600,timeout:10000});
              db.prepare('UPDATE reminders SET sent=? WHERE id=?').run(date,row.id);
            } catch (e) {
              if ([404,410].includes(e.statusCode)) db.prepare('DELETE FROM reminders WHERE id=?').run(row.id);
              else console.warn('Daily notification failed',e.statusCode ?? 'network');
            }
          }));
        }
      }
    } finally { running = false; }
  }
  return { publicKey:keys.publicKey, configure, tick };
}
