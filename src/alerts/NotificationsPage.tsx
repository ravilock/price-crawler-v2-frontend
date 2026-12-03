import { useEffect, useMemo, useState, type MouseEvent } from 'react'
import type Keycloak from 'keycloak-js'
import { monitoringsPath } from '../auth/guards'
import { formatCents, formatDate } from '../format'
import { explainError } from '../http/client'
import { alertAPI, type Notification } from './api'

const typeLabel: Record<string, string> = {
  target_price: 'Preço alvo',
  any_drop: 'Queda de preço',
}

export function NotificationsPage({ client, expire, navigate }: {
  client: Keycloak
  expire: () => void
  navigate: (event: MouseEvent<HTMLAnchorElement>) => void
}) {
  const api = useMemo(() => alertAPI(client, expire), [client, expire])
  const [items, setItems] = useState<Notification[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState('')
  const [noticeError, setNoticeError] = useState(false)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const request = new AbortController()
    void api.notifications(request.signal, undefined, unreadOnly).then((page) => {
      if (request.signal.aborted) return
      setItems(page.items)
      setCursor(page.nextCursor)
      setLoading(false)
    }, (error) => {
      if (request.signal.aborted) return
      setNoticeError(true)
      setNotice(explainError(error, 'Não foi possível carregar os alertas.'))
      setLoading(false)
    })
    return () => request.abort()
  }, [api, unreadOnly, reload])

  async function more() {
    if (!cursor || pending) return
    setPending(true)
    setNotice('')
    setNoticeError(false)
    try {
      const page = await api.notifications(new AbortController().signal, cursor, unreadOnly)
      setItems((current) => [...current, ...page.items])
      setCursor(page.nextCursor)
    } catch (error) {
      setNoticeError(true)
      setNotice(explainError(error, 'Não foi possível carregar mais alertas.'))
    } finally {
      setPending(false)
    }
  }

  async function markOne(notification: Notification) {
    if (pending || notification.readAt) return
    setPending(true)
    setNotice('')
    setNoticeError(false)
    try {
      const updated = await api.markRead(notification.id, new AbortController().signal)
      setItems((current) => current.map((item) => item.id === updated.id ? updated : item))
    } catch (error) {
      setNoticeError(true)
      setNotice(explainError(error, 'Não foi possível marcar o alerta como lido.'))
    } finally {
      setPending(false)
    }
  }

  async function markAll() {
    if (pending) return
    setPending(true)
    setNotice('')
    setNoticeError(false)
    try {
      const result = await api.markAllRead(new AbortController().signal)
      setNotice(result.markedCount === 0 ? 'Nenhum alerta novo para marcar.' : `${result.markedCount} alerta(s) marcado(s) como lido(s).`)
      setLoading(true)
      setReload((value) => value + 1)
    } catch (error) {
      setNoticeError(true)
      setNotice(explainError(error, 'Não foi possível marcar os alertas como lidos.'))
    } finally {
      setPending(false)
    }
  }

  return (
    <section aria-busy={loading || pending}>
      <header className="page-head">
        <h1>Alertas</h1>
        <p>Avisos gerados pelas regras dos seus monitoramentos.</p>
      </header>
      {notice && <p className={noticeError ? 'form-error' : 'panel'} role={noticeError ? 'alert' : 'status'}>{notice}</p>}
      <div className="actions">
        <button type="button" className="btn ghost" disabled={loading} onClick={() => { setItems([]); setNotice(''); setNoticeError(false); setLoading(true); setUnreadOnly((value) => !value) }}>
          {unreadOnly ? 'Mostrar todos' : 'Só não lidos'}
        </button>
        <button type="button" className="btn" disabled={pending} onClick={() => void markAll()}>Marcar todos como lidos</button>
      </div>
      {loading && items.length === 0 && <p role="status">Carregando alertas…</p>}
      {!loading && items.length === 0 && <p className="panel">Nenhum alerta nesta lista.</p>}
      {items.length > 0 && (
        <ul className="monitoring-list panel">
          {items.map((item) => (
            <li key={item.id}>
              <strong>{typeLabel[item.ruleType] ?? item.ruleType}</strong>
              <span>{formatCents(item.bestPriceCents)}</span>
              {item.previousPriceCents != null && <span className="muted">Antes {formatCents(item.previousPriceCents)}</span>}
              {item.targetPriceCents != null && <span className="muted">Alvo {formatCents(item.targetPriceCents)}</span>}
              <span className={item.readAt ? 'status pending' : 'status success'}>{item.readAt ? 'Lido' : 'Novo'}</span>
              <time dateTime={item.occurredAt}>{formatDate(item.occurredAt)}</time>
              <a href={`${monitoringsPath}/${item.monitoringId}`} onClick={navigate}>Abrir monitoramento</a>
              {!item.readAt && <button type="button" className="btn ghost" disabled={pending} onClick={() => void markOne(item)}>Marcar como lido</button>}
            </li>
          ))}
        </ul>
      )}
      {cursor && <button type="button" className="btn" disabled={pending} onClick={() => void more()}>Carregar mais</button>}
    </section>
  )
}
