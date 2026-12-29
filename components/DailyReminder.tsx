import { useEffect, useState } from 'react';
import styles from './League.module.css';

async function schedule(subscription: PushSubscription, action:string, time?:string, language?:string) {
  const response = await fetch('/api/reminders', {
    method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify({subscription,action,time,language,zone:Intl.DateTimeFormat().resolvedOptions().timeZone}),
  });
  if (!response.ok) throw new Error();
  return response.json();
}

export default function DailyReminder({ko}:{ko:boolean}) {
  const t = (kr:string,en:string) => ko ? kr : en;
  const [time,setTime] = useState('09:00');
  const [saved,setSaved] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const installed = window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & {standalone?:boolean}).standalone;
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  useEffect(()=>{
    if (!supported || Notification.permission !== 'granted') return;
    let active = true;
    navigator.serviceWorker.ready.then(async reg=>{
      const sub = await reg.pushManager.getSubscription();
      if (!sub) return;
      const data = await schedule(sub,'status');
      if (active && data.time) { setSaved(`${data.time} · ${data.zone}`); setTime(data.time); }
    }).catch(()=>{ if(active) setError(t('알림 설정을 확인하지 못했습니다.', 'Could not load reminder.')); });
    return ()=>{active=false;};
  },[supported]);

  async function change(remove=false) {
    setBusy(true);
    setError('');
    try {
      if (!remove && await Notification.requestPermission() !== 'granted') {
        setError(t('기기 설정에서 이 앱의 알림을 허용해 주세요.', 'Allow notifications in device settings.'));
        return;
      }
      const registration = await navigator.serviceWorker.getRegistration();
      if (!registration?.active) throw new Error();
      const manager = registration.pushManager;
      let sub = await manager.getSubscription();
      if (remove) {
        if (sub) { await schedule(sub,'remove'); await sub.unsubscribe(); }
        setSaved('');
      } else {
        if (!sub) {
          const {publicKey} = await (await fetch('/api/reminders')).json();
          sub = await manager.subscribe({userVisibleOnly:true,applicationServerKey:publicKey});
        }
        const result = await schedule(sub,'save',time,ko?'ko':'en');
        setSaved(`${result.time} · ${result.zone}`);
      }
    } catch { setError(t('알림 설정에 실패했습니다. 연결과 알림 권한을 확인해 주세요.', 'Check your connection and notification permissions.')); }
    finally {setBusy(false);}
  }
  return <section className={styles.league} onKeyDown={e=>e.stopPropagation()}>
    <div className={styles.content} style={{paddingTop:14}}>
      <strong>🔔 {t('오늘의 스도쿠 알림','Daily Sudoku reminder')}</strong>
      {!installed && <p>{apple ? t('iOS 16.4 이상에서 Safari 공유 → 홈 화면에 추가 후 홈 화면 아이콘으로 열어 주세요.', 'On iOS 16.4+, use Safari → Share → Add to Home Screen and launch the icon.') : t('브라우저 메뉴에서 앱 설치 또는 홈 화면에 추가를 선택하세요.', 'Choose Install app or Add to Home Screen from your browser menu.')}</p>}
      {supported && (!apple || installed) ? <>
        <p>{saved ? `${t('매일','Every day')} ${saved}` : t('선택한 시간에 매일 한 번 알려드려요. 알림을 누르면 오늘 퍼즐이 열립니다.', 'Receive one daily reminder. Tap to open today’s puzzle.')}</p>
        <input aria-label={t('매일 알림 시간','Reminder time')} type="time" value={time} onChange={e=>setTime(e.target.value)} />
        <button disabled={busy || !time} onClick={()=>void change()}>{saved?t('시간 변경','Update'):t('매일 알림 받기','Enable')}</button>
        {saved && <button disabled={busy} onClick={()=>void change(true)}>{t('끄기','Turn off')}</button>}
      </> : !apple || installed ? <p>{t('이 브라우저에서는 웹 푸시를 사용할 수 없습니다.', 'Web Push is unavailable in this browser.')}</p> : null}
      <div role="status">{error}</div>
    </div>
  </section>;
}
