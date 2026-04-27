'use client';
import { useState } from 'react';
import { authFetch } from '../lib/api';
import { useDialog } from '../lib/useDialog';
const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3010';

export default function SaveRouteDialog({ route, routeStart, routeEnd, routeInfo, onClose, onSaved }) {
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const dialogRef = useDialog(onClose);

  const save = async () => {
    if (!name.trim()) { setError('Zadejte název'); return; }
    setLoading(true);
    setError('');
    try {
      const res = await authFetch(`${API}/api/routes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          start_point: routeStart, end_point: routeEnd,
          route_geojson: route, distance_m: routeInfo?.dist,
          duration_s: routeInfo?.dur, engine: routeInfo?.engine
        })
      });
      const data = await res.json();
      if (res.ok) { onSaved(); onClose(); }
      else if (res.status === 401) setError('Přihlašte se pro uložení trasy');
      else setError(data.error || 'Chyba při ukládání');
    } catch {
      setError('Chyba připojení k serveru');
    }
    setLoading(false);
  };

  return (
    <div className="report-overlay" onClick={onClose}>
      <div
        className="report-dialog"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="save-route-title"
        tabIndex={-1}
        onClick={e=>e.stopPropagation()}
      >
        <h2 id="save-route-title">Uložit trasu</h2>
        {error && <p role="alert" style={{color:'#ef4444',fontSize:13}}>{error}</p>}
        <label htmlFor="save-route-name" className="visually-hidden">Název trasy</label>
        <input
          id="save-route-name"
          value={name}
          onChange={e=>setName(e.target.value)}
          placeholder="Název trasy"
        />
        <div className="btn-group" style={{marginTop:12}}>
          <button className="btn btn-primary" onClick={save} disabled={loading}>{loading?'Ukládám...':'Uložit'}</button>
          <button className="btn btn-danger" onClick={onClose}>Zrušit</button>
        </div>
      </div>
    </div>
  );
}
