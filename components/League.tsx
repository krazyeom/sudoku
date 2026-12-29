'use client';

import { useEffect, useState } from 'react';
import { hasRewarded, watchRewarded } from './rewarded';
import styles from './League.module.css';

type Entry = { name:string; avatar:string; rp:number; wins:number; weekly:number };
type Profile = Entry & {
  tier:string; losses:number; streak:number; best:number; claimed:boolean; hints:number;
  premium:number; checkout:boolean; global:Entry[]; leaders:Entry[];
};

async function request(action?:string, values = {}) {
  const res = await fetch('/api/league', action ? {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({action,...values}),
  } : {cache:'no-store'});
  if (!res.ok) throw new Error();
  return res.json();
}

export default function League({solo, solved, giveHint, onPremium, ko}:{
  solo:boolean; solved:boolean; giveHint:()=>void; onPremium:(value:boolean)=>void; ko:boolean;
}) {
  const [profile, setProfile] = useState<Profile>();
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const [weekly,setWeekly] = useState(false);
  const [open,setOpen] = useState(false);
  const t = (kr:string,en:string) => ko ? kr : en;
  function update(p:Profile) {
    setProfile(p);
    onPremium(Boolean(p.premium));
  }
  async function run(action?:string, values = {}) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      if (action === 'ad') {
        if (!await watchRewarded()) return setMessage(t('시청이 취소됐습니다.', 'Ad cancelled.'));
      } else {
        const data = await request(action, values);
        if (action === 'checkout') return window.location.assign(data.url);
        update(data);
        if (action === 'verify') history.replaceState(null,'',location.pathname);
        if (action === 'profile') setMessage(t('저장했습니다.', 'Saved.'));
      }
      if (action === 'ad' || action === 'spend') {
        giveHint();
        setMessage(t('현재 게임에 힌트 1개 추가!', 'Added a hint to this game!'));
      }
    } catch {
      setMessage(action === 'ad' ? t('지금 볼 수 있는 광고가 없습니다.', 'No ad available.') : t('처리하지 못했습니다. 다시 시도해 주세요.', 'Please try again.'));
    } finally { setBusy(false); }
  }
  useEffect(() => {
    const session = new URLSearchParams(location.search).get('purchase');
    if (session) { setOpen(true); void run('verify',{session}); }
    else void run();
  }, [solved]);
  const p = profile;
  const rows = p && (weekly ? p.leaders : p.global);
  return <section className={styles.league} onKeyDown={e=>e.stopPropagation()}>
    <button className={styles.summary} aria-expanded={open} onClick={()=>{ if (!open) void run(); setOpen(!open); }}>
      <strong>🏆 {t('랭킹 · 보상','League & rewards')}</strong>
      {p && <span>{p.avatar} {p.rp} RP · {p.claimed ? `🔥 ${p.streak}` : t('출석 받기','Check in')}</span>}
      <span>{open ? '−' : '+'}</span>
    </button>
    {open && <div className={styles.content}>
      <div role="status">{busy ? t('처리 중…','Loading…') : message}</div>
      {p && <fieldset disabled={busy}>
        <div>
          <strong>{p.avatar} {p.name} · {p.tier} · {p.rp} RP</strong>
          <p>{p.wins} {t('승','W')} · {p.losses} {t('패','L')} · {t('이번 주','This week')} {p.weekly} {t('승','W')}</p>
          <form key={p.name} onSubmit={e=>{e.preventDefault();void run('profile',{name:new FormData(e.currentTarget).get('nickname'),avatar:p.avatar});}}>
            <input name="nickname" aria-label={t('닉네임','Nickname')} required maxLength={16} defaultValue={p.name}/>
            <button>{t('저장','Save')}</button>
          </form>
          <p>{t('업적 아바타 · 달성하면 선택할 수 있어요','Achievement avatars')}</p>
          {['🧩','🐱','🐼','⚔️','🔥','👑'].map((avatar,i)=><button key={avatar} aria-pressed={p.avatar===avatar}
            disabled={![true,true,true,p.wins>0,p.best>=3,p.wins>=10][i]} onClick={()=>void run('profile',{avatar,name:p.name})}>{avatar}</button>)}
          <p>⚔️ {t('첫 승','First win')} · 🔥 {t('3일 연속 출석','3 days')} · 👑 {t('10승','10 wins')}</p>
          <strong>{t('연속 출석','Streak')} {p.streak} · {t('최고','Best')} {p.best}</strong>
          <p>{t('매일 힌트 1개, 연속 7일마다 3개 · 한국 시간 기준','1 hint daily, 3 every seventh day · KST')}</p>
          <button disabled={p.claimed} onClick={()=>void run('claim')}>{p.claimed?t('오늘 출석 완료','Checked in'):t('출석 보상 받기','Claim daily')}</button>
          <button disabled={!solo || solved || !p.hints} onClick={()=>void run('spend')}>{t('솔로 힌트 사용','Use solo hint')} ({p.hints})</button>
          {hasRewarded && <button disabled={!solo || solved} onClick={()=>void run('ad')}>{t('광고 보고 솔로 힌트 +1','Watch ad for 1 solo hint')}</button>}
          <p>{t('기록과 구매는 이 브라우저 쿠키에 연결됩니다. 쿠키 삭제 시 접근할 수 없습니다.','Progress and purchases require this browser cookie. Clearing it loses access.')}</p>
          <button disabled={!p.checkout || !!p.premium} onClick={()=>void run('checkout')}>{p.premium?t('배너 제거 적용 중','Ad-free'):p.checkout?t('배너 제거 · 일회 결제','Remove banner · Pay once'):t('배너 제거 · 준비 중','Ad removal coming soon')}</button>
        </div>
        <div>
          <button aria-pressed={!weekly} onClick={()=>setWeekly(false)}>{t('전체 RP','Global RP')}</button>
          <button aria-pressed={weekly} onClick={()=>setWeekly(true)}>{t('주간 승수','Weekly wins')}</button>
          <p>{t('빠른 매칭 상위 20명 · 매주 월요일 0시 주간 초기화','Top 20 quick matches · resets Monday 00:00 KST')}</p>
          {!rows?.length && <p>{t('아직 기록이 없습니다. 빠른 매칭에서 첫 승에 도전하세요!','Play a quick match to join the leaderboard.')}</p>}
          {rows?.map((row,i)=><div className={styles.row} key={i}><span>{i+1}. {row.avatar} {row.name}</span><strong>{weekly ? `${row.weekly} ${t('승','W')}` : `${row.rp} RP`}</strong></div>)}
        </div>
      </fieldset>}
    </div>}
  </section>;
}
