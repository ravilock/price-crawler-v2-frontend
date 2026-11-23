import { useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react'
import type Keycloak from 'keycloak-js'
import { monitoringsPath } from '../auth/guards'
import { monitoringAPI, MonitoringAPIError, type Monitoring, type Product } from './api'

type View =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'missing' }
  | { kind: 'ready'; records: Monitoring[]; products: Product[] }

const detailPath = (id: string) => `${monitoringsPath}/${id}`

export function MonitoringPage({ pathname, client, expire, navigate, goTo }: {
  pathname: string
  client: Keycloak
  expire: () => void
  navigate: (event: MouseEvent<HTMLAnchorElement>) => void
  goTo: (path: string) => void
}) {
  const api = useMemo(() => monitoringAPI(client, expire), [client, expire])
  const id = pathname === monitoringsPath ? undefined : pathname.slice(monitoringsPath.length + 1)
  const [view, setView] = useState<View>({ kind: 'loading' })
  const [productId, setProductId] = useState('')
  const [creating, setCreating] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState('')
  const [reload, setReload] = useState(0)
  const lifetime = useRef<AbortController>(null)

  useEffect(() => {
    const request = new AbortController()
    lifetime.current = request

    async function load() {
      if (id !== undefined && !/^[0-9a-f]{24}$/i.test(id)) {
        setView({ kind: 'missing' })
        return
      }
      try {
        const records = id === undefined ? api.list(request.signal) : api.get(id, request.signal).then((record) => [record])
        const loaded = await records
        const products = await api.products(request.signal)
        if (!request.signal.aborted) {
          setProductId((selected) => products.some((product) => product.id === selected) ? selected : '')
          setView({ kind: 'ready', records: loaded, products })
        }
      } catch (error) {
        if (!request.signal.aborted) {
          setView(error instanceof MonitoringAPIError && error.status === 404
            ? { kind: 'missing' }
            : { kind: 'error', message: 'Monitorings could not be loaded.' })
        }
      }
    }

    void load()
    return () => request.abort()
  }, [api, id, reload])

  function refresh() {
    setView({ kind: 'loading' })
    setReload((value) => value + 1)
  }

  async function mutate(run: (signal: AbortSignal) => Promise<void>, missing: string) {
    const signal = lifetime.current?.signal
    if (!signal || signal.aborted || pending) return
    setPending(true)
    setNotice('')
    try {
      await run(signal)
    } catch (error) {
      if (signal.aborted) return
      const status = error instanceof MonitoringAPIError ? error.status : 0
      if (status === 409) {
        setNotice('You already monitor this product.')
      } else if (status === 404) {
        if (id === undefined) setNotice(missing)
        refresh()
      } else if (status !== 401) {
        if (status >= 400 && status < 500) {
          setNotice('The monitoring change was rejected.')
        } else {
          setNotice('The result of the change could not be confirmed. Check the refreshed monitorings before trying again.')
          refresh()
        }
      }
      setConfirming(false)
    } finally {
      if (!signal.aborted) setPending(false)
    }
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!productId) return
    void mutate(async (signal) => {
      const record = await api.create(productId, signal)
      if (!signal.aborted) goTo(detailPath(record.id))
    }, 'The selected product is no longer available.')
  }

  function changeActivation(record: Monitoring) {
    void mutate(async (signal) => {
      const updated = await api.setActive(record.id, !record.active, signal)
      if (!signal.aborted) {
        setView((current) => current.kind === 'ready'
          ? { ...current, records: current.records.map((item) => item.id === updated.id ? updated : item) }
          : current)
      }
    }, 'This monitoring is unavailable.')
  }

  function remove(record: Monitoring) {
    void mutate(async (signal) => {
      await api.remove(record.id, signal)
      if (!signal.aborted) goTo(monitoringsPath)
    }, 'This monitoring is unavailable.')
  }

  function label(record: Monitoring, products: Product[]) {
    const product = products.find((item) => item.id === record.productId)
    return product ? productLabel(product) : record.productId
  }

  function activationButton(record: Monitoring) {
    return <button disabled={pending || confirming} onClick={() => changeActivation(record)}>
      {record.active ? 'Deactivate' : 'Activate'}
    </button>
  }

  return (
    <section className="monitorings" aria-labelledby="monitoring-heading" aria-busy={view.kind === 'loading' || pending}>
      <h2 id="monitoring-heading">{id === undefined ? 'Monitorings' : 'Monitoring details'}</h2>
      {id !== undefined && <p><a href={monitoringsPath} onClick={navigate}>Back to monitorings</a></p>}
      {notice && <p role="alert">{notice}</p>}
      {pending && <p role="status">Saving monitoring change…</p>}
      {view.kind === 'loading' && <p role="status">Loading monitorings…</p>}
      {view.kind === 'missing' && <p role="alert">This monitoring is unavailable.</p>}
      {view.kind === 'error' && (
        <>
          <p role="alert">{view.message}</p>
          <button onClick={refresh}>Retry</button>
        </>
      )}
      {view.kind === 'ready' && id === undefined && (
        <>
          {creating ? (
            <form onSubmit={create}>
              {view.products.length === 0 ? <p>No products are available to monitor.</p> : (
                <>
                  <label htmlFor="monitoring-product">Product</label>
                  <select id="monitoring-product" required value={productId} disabled={pending}
                    onChange={(event) => setProductId(event.target.value)}>
                    <option value="">Select a product</option>
                    {view.products.map((product) => (
                      <option key={product.id} value={product.id}>{productLabel(product)}</option>
                    ))}
                  </select>
                </>
              )}
              <div className="actions">
                <button type="submit" disabled={pending || !productId}>Create monitoring</button>
                <button type="button" disabled={pending} onClick={() => { setCreating(false); setNotice('') }}>Cancel</button>
              </div>
            </form>
          ) : <button onClick={() => setCreating(true)}>New monitoring</button>}
          {view.records.length === 0 ? <p>You have no monitorings.</p> : (
            <ul className="monitoring-list">
              {view.records.map((record) => (
                <li key={record.id}>
                  <a href={detailPath(record.id)} onClick={navigate}>{label(record, view.products)}</a>
                  <span>{record.active ? 'Active' : 'Inactive'}</span>
                  {activationButton(record)}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {view.kind === 'ready' && id !== undefined && view.records.map((record) => (
        <div key={record.id}>
          <h3>{label(record, view.products)}</h3>
          <dl>
            <dt>Status</dt><dd>{record.active ? 'Active' : 'Inactive'}</dd>
            <dt>Created</dt><dd><time dateTime={record.createdAt}>{formatDate(record.createdAt)}</time></dd>
            <dt>Updated</dt><dd><time dateTime={record.updatedAt}>{formatDate(record.updatedAt)}</time></dd>
          </dl>
          {confirming ? (
            <div>
              <p>Delete this monitoring?</p>
              <div className="actions">
                <button disabled={pending} onClick={() => remove(record)}>Confirm deletion</button>
                <button disabled={pending} onClick={() => setConfirming(false)}>Cancel</button>
              </div>
            </div>
          ) : (
            <div className="actions">
              {activationButton(record)}
              <button disabled={pending} onClick={() => setConfirming(true)}>Delete monitoring</button>
            </div>
          )}
        </div>
      ))}
    </section>
  )
}

function productLabel(product: Product) {
  return [product.title, product.variant, product.packaging].join(' · ')
}

function formatDate(value: string) {
  return new Date(value).toLocaleString()
}
