import { useEffect, useMemo, useState, type MouseEvent } from 'react'
import type Keycloak from 'keycloak-js'
import { catalogPath, monitoringsPath, notificationsPath } from '../auth/guards'
import { formatCents, formatDate, isObjectId } from '../format'
import { explainError } from '../http/client'
import { monitoringAPI } from '../monitorings/api'
import { alertAPI, type Notification } from './api'

const typeLabel: Record<string, string> = {
  target_price: 'Preço alvo',
  any_drop: 'Queda de preço',
}

const detailPath = (id: string) => `${notificationsPath}/${encodeURIComponent(id)}`

export function NotificationsPage({ pathname, client, expire, navigate }: {
  pathname: string
  client: Keycloak
  expire: () => void
  navigate: (event: MouseEvent<HTMLAnchorElement>) => void
}) {
  const id = pathname === notificationsPath ? undefined : decodeURIComponent(pathname.slice(notificationsPath.length + 1))
  if (id !== undefined && (!isObjectId(id) || id.includes('/'))) {
    return (
      <section>
        <header className="page-head"><h1>Alertas</h1></header>
        <p><a className="back" href={notificationsPath} onClick={navigate}>Voltar aos alertas</a></p>
        <p className="panel" role="alert">Este alerta não está disponível.</p>
      </section>
    )
  }
  return id === undefined
    ? <NotificationsList client={client} expire={expire} navigate={navigate} />
    : <NotificationDetail id={id} client={client} expire={expire} navigate={navigate} />
}

function NotificationsList({ client, expire, navigate }: {
  client: Keycloak
  expire: () => void
  navigate: (event: MouseEvent<HTMLAnchorElement>) => void
}) {
  const api = useMemo(() => alertAPI(client, expire), [client, expire])
  const [items, setItems] = useState<Notification[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState('')
  const [noticeError, setNoticeError] = useState(false)
  const [productNames, setProductNames] = useState<Record<string, string>>({})
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const request = new AbortController()
    void monitoringAPI(client, expire).products(request.signal).then((products) => {
      if (request.signal.aborted) return
      setProductNames(Object.fromEntries(products.map((product) => [
        product.id,
        [product.title, product.variant, product.packaging].filter(Boolean).join(' · '),
      ])))
    }, () => undefined)
    return () => request.abort()
  }, [client, expire])

  useEffect(() => {
    const request = new AbortController()
    void api.notifications(request.signal, undefined, unreadOnly).then((page) => {
      if (request.signal.aborted) return
      setItems(page.items)
      setCursor(page.nextCursor ?? null)
      setSelected([])
      setLoading(false)
    }, (error) => {
      if (request.signal.aborted) return
      setNoticeError(true)
      setNotice(explainError(error, 'Não foi possível carregar os alertas.'))
      setLoading(false)
    })
    return () => request.abort()
  }, [api, unreadOnly, reload])

  function toggleSelected(id: string) {
    setSelected((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id])
  }

  async function more() {
    if (!cursor || pending) return
    setPending(true)
    setNotice('')
    setNoticeError(false)
    try {
      const page = await api.notifications(new AbortController().signal, cursor, unreadOnly)
      setItems((current) => [...current, ...page.items])
      setCursor(page.nextCursor ?? null)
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
      setItems((current) => unreadOnly
        ? current.filter((item) => item.id !== updated.id)
        : current.map((item) => item.id === updated.id
          ? { ...updated, productTitle: updated.productTitle ?? item.productTitle, storeName: updated.storeName ?? item.storeName }
          : item))
      setSelected((current) => current.filter((item) => item !== updated.id))
      setNotice('Alerta marcado como lido.')
      setNoticeError(false)
    } catch (error) {
      setNoticeError(true)
      setNotice(explainError(error, 'Não foi possível marcar o alerta como lido.'))
    } finally {
      setPending(false)
    }
  }

  async function markSelected() {
    if (pending || selected.length === 0) return
    setPending(true)
    setNotice('')
    setNoticeError(false)
    try {
      const result = await api.markSelectedRead(selected, new AbortController().signal)
      setNotice(result.markedCount === 0 ? 'Nenhum alerta selecionado precisava ser marcado.' : `${result.markedCount} alerta(s) marcado(s) como lido(s).`)
      setSelected([])
      setLoading(true)
      setReload((value) => value + 1)
    } catch (error) {
      setNoticeError(true)
      setNotice(explainError(error, 'Não foi possível marcar os alertas selecionados como lidos.'))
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
      setSelected([])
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
      {notice && <p className={noticeError ? 'form-error' : 'form-success'} role={noticeError ? 'alert' : 'status'}>{notice}</p>}
      <div className="actions">
        <button type="button" className="btn ghost" disabled={loading} onClick={() => { setItems([]); setSelected([]); setNotice(''); setNoticeError(false); setLoading(true); setUnreadOnly((value) => !value) }}>
          {unreadOnly ? 'Mostrar todos' : 'Só não lidos'}
        </button>
        {selected.length > 0 && (
          <button type="button" className="btn ghost" disabled={pending} onClick={() => void markSelected()}>
            Marcar selecionados ({selected.length})
          </button>
        )}
        <button type="button" className="btn" disabled={pending} onClick={() => void markAll()}>Marcar todos como lidos</button>
      </div>
      {loading && items.length === 0 && <p role="status">Carregando alertas…</p>}
      {!loading && items.length === 0 && <p className="panel">Nenhum alerta nesta lista.</p>}
      {items.length > 0 && (
        <ul className="monitoring-list panel">
          {items.map((item) => {
            const productName = item.productTitle || productNames[item.productId] || 'Produto não identificado'
            return (
              <li key={item.id}>
                {!item.readAt && (
                  <input
                    type="checkbox"
                    aria-label={`Selecionar alerta de ${productName}`}
                    checked={selected.includes(item.id)}
                    disabled={pending}
                    onChange={() => toggleSelected(item.id)}
                  />
                )}
                <a href={detailPath(item.id)} onClick={navigate}>{productName}</a>
                {item.storeName && <span className="muted">{item.storeName}</span>}
                <span className="muted">{typeLabel[item.ruleType] ?? item.ruleType}</span>
                <span className="price">{formatCents(item.bestPriceCents)}</span>
                {item.previousPriceCents != null && <span className="muted">Antes {formatCents(item.previousPriceCents)}</span>}
                {item.targetPriceCents != null && <span className="muted">Alvo {formatCents(item.targetPriceCents)}</span>}
                <span className={item.readAt ? 'status pending' : 'status success'}>{item.readAt ? 'Lido' : 'Novo'}</span>
                <time dateTime={item.occurredAt}>{formatDate(item.occurredAt)}</time>
                <a href={`${monitoringsPath}/${item.monitoringId}`} onClick={navigate}>Monitoramento</a>
                {!item.readAt && <button type="button" className="btn ghost" disabled={pending} onClick={() => void markOne(item)}>Marcar como lido</button>}
              </li>
            )
          })}
        </ul>
      )}
      {cursor && <button type="button" className="btn" disabled={pending} onClick={() => void more()}>Carregar mais</button>}
    </section>
  )
}

function NotificationDetail({ id, client, expire, navigate }: {
  id: string
  client: Keycloak
  expire: () => void
  navigate: (event: MouseEvent<HTMLAnchorElement>) => void
}) {
  const api = useMemo(() => alertAPI(client, expire), [client, expire])
  const [item, setItem] = useState<Notification | null>(null)
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    const request = new AbortController()
    void api.notification(id, request.signal).then((loaded) => {
      if (request.signal.aborted) return
      setItem(loaded)
      setLoading(false)
    }, (error) => {
      if (request.signal.aborted) return
      setNotice(explainError(error, 'Não foi possível carregar este alerta.'))
      setLoading(false)
    })
    return () => request.abort()
  }, [api, id])

  async function markRead() {
    if (!item || item.readAt || pending) return
    setPending(true)
    setNotice('')
    try {
      const updated = await api.markRead(item.id, new AbortController().signal)
      // The read update keeps its existing response, so preserve the labels
      // from the detail read.
      setItem({ ...updated, productTitle: updated.productTitle ?? item.productTitle, storeName: updated.storeName ?? item.storeName })
    } catch (error) {
      setNotice(explainError(error, 'Não foi possível marcar o alerta como lido.'))
    } finally {
      setPending(false)
    }
  }

  return (
    <section aria-busy={loading || pending}>
      <header className="page-head">
        <h1>{item ? (typeLabel[item.ruleType] ?? item.ruleType) : 'Detalhe do alerta'}</h1>
      </header>
      <p><a className="back" href={notificationsPath} onClick={navigate}>Voltar aos alertas</a></p>
      {notice && <p className="form-error" role="alert">{notice}</p>}
      {loading && <p role="status">Carregando alerta…</p>}
      {item && (
        <section className="panel">
          <dl className="facts">
            <dt>Situação</dt><dd>{item.readAt ? `Lido em ${formatDate(item.readAt)}` : 'Novo'}</dd>
            <dt>Melhor preço</dt><dd>{formatCents(item.bestPriceCents)}</dd>
            {item.previousPriceCents != null && <><dt>Preço anterior</dt><dd>{formatCents(item.previousPriceCents)}</dd></>}
            {item.targetPriceCents != null && <><dt>Preço alvo</dt><dd>{formatCents(item.targetPriceCents)}</dd></>}
            <dt>Ocorrido em</dt><dd><time dateTime={item.occurredAt}>{formatDate(item.occurredAt)}</time></dd>
            <dt>Criado em</dt><dd><time dateTime={item.createdAt}>{formatDate(item.createdAt)}</time></dd>
            <dt>Produto</dt><dd><a className="linkish" href={`${catalogPath}/${encodeURIComponent(item.productId)}`} onClick={navigate}>{item.productTitle || 'Produto não identificado'}</a></dd>
            <dt>Loja</dt><dd>{item.storeName || 'Loja não informada'}</dd>
            <dt>Monitoramento</dt><dd><a className="linkish" href={`${monitoringsPath}/${encodeURIComponent(item.monitoringId)}`} onClick={navigate}>{item.monitoringId}</a></dd>
            <dt>Regra</dt><dd>{item.ruleId}</dd>
            <dt>Oferta causadora</dt><dd>{item.causeOfferId}</dd>
            {item.tiedOfferIds.length > 0 && <><dt>Ofertas empatadas</dt><dd>{item.tiedOfferIds.join(', ')}</dd></>}
            {item.observationId && <><dt>Observação</dt><dd>{item.observationId}</dd></>}
          </dl>
          {!item.readAt && (
            <div className="actions">
              <button type="button" className="btn" disabled={pending} onClick={() => void markRead()}>Marcar como lido</button>
            </div>
          )}
        </section>
      )}
    </section>
  )
}
