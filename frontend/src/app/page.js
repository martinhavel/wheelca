'use client';

import dynamic from 'next/dynamic';

const MapView = dynamic(() => import('../components/MapView'), { ssr: false });

export default function Home() {
  return (
    <>
      <a href="#main-content" className="skip-link">Přeskočit na obsah</a>
      <main id="main-content" role="main">
        <MapView />
      </main>
    </>
  );
}
