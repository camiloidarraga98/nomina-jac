'use client';
import {useState} from 'react';
import type {CrmShow} from '@/lib/crm-show';
import type {CrmRequest} from './crm-workspace';

type Props = {
  show: CrmShow;
  api: CrmRequest;
  refresh: () => Promise<void>;
  busy: boolean;
  setBusy: (value:boolean) => void;
};

export function CancelEvent({show,api,refresh,busy,setBusy}:Props) {
  const [error,setError]=useState('');
  if (show.status === 'cancelled') return <p className="badge crm-cancelled-state" role="status">Evento cancelado</p>;
  if (show.status !== 'active' || ['deleted','deleting'].includes(show.sourceState)) return null;
  async function cancel() {
    if (!window.confirm(`¿Cancelar «${show.title}» del ${show.showDate}? Saldrá de los eventos activos de JAC. Podrás consultar sus abonos y comprobantes en la ficha.`)) return;
    setBusy(true);
    setError('');
    try {
      await api('/api/crm',{action:'cancelShow',record:{id:show.id,version:show.version}});
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No pudimos confirmar la cancelación.');
    } finally {
      await refresh().finally(()=>setBusy(false));
    }
  }
  return <div className="crm-cancel-control">
    <button type="button" className="btn crm-delete-button" disabled={busy} onClick={()=>void cancel()}>Cancelar evento</button>
    {error && <p className="message error" role="alert">{error}</p>}
  </div>;
}
