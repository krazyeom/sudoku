'use client';

import Script from 'next/script';
import { useRef, useState } from 'react';

const client = process.env.NEXT_PUBLIC_ADSENSE_CLIENT ?? '';
const slot = process.env.NEXT_PUBLIC_ADSENSE_SLOT ?? '';

export default function AdBanner() {
  const requested = useRef(false);
  const [failed, setFailed] = useState(false);
  if (failed || !/^ca-pub-\d{16}$/.test(client) || !/^\d+$/.test(slot)) return null;

  function requestAd() {
    if (requested.current) return;
    requested.current = true;
    try {
      const browser = window as Window & { adsbygoogle?: object[] };
      (browser.adsbygoogle ??= []).push({});
    } catch {
      setFailed(true);
    }
  }

  return (
    <aside aria-label="광고" style={{ width: '100%', marginTop: 24, textAlign: 'center' }}>
      <small>광고 · Advertisement</small>
      <ins className="adsbygoogle" style={{ display: 'block' }} data-ad-client={client}
        data-ad-slot={slot} data-ad-format="horizontal" data-full-width-responsive="true" />
      <Script src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${client}`}
        crossOrigin="anonymous" strategy="lazyOnload" onReady={requestAd} onError={() => setFailed(true)} />
    </aside>
  );
}
