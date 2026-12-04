import { useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react'
import type Keycloak from 'keycloak-js'
import { RulesPanel } from '../alerts/RulesPanel'
import { monitoringsPath } from '../auth/guards'
import { ProductSearchPicker, pickerLabel } from '../components/ProductSearchPicker'
import { formatDate, normalizeSearch } from '../format'
import { APIError, explainError } from '../http/client'
import { monitoringAPI, type Monitoring, type Product } from './api'

type View =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'missing' }
  | { kind: 'ready'; records: Monitoring[]; products: Product[] }

type StatusFilter = 'all' | 'active' | 'inactive'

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
  const [statusMessage, setStatusMessage] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<StatusFilter>('all')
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
          setView(error instanceof APIError && error.status === 404
            ? { kind: 'missing' }
            : { kind: 'error', message: explainError(error, 'Não foi possível carregar os monitoramentos.') || 'Não foi possível carregar os monitoramentos.' })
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

  async function mutate(run: (signal: AbortSignal) => Promise<void>, missing: string, success = '') {
    const signal = lifetime.current?.signal
    if (!signal || signal.aborted || pending) return
    setPending(true)
    setNotice('')
    setStatusMessage('')
    try {
      await run(signal)
      if (success) setStatusMessage(success)
    } catch (error) {
      if (signal.aborted) return
      const status = error instanceof APIError ? error.status : 0
      if (status === 409) {
        setNotice('Você já monitora este produto.')
      } else if (status === 404) {
        if (id === undefined) setNotice(missing)
        refresh()
      } else if (status !== 401) {
        if (status >= 400 && status < 500) {
          setNotice(explainError(error, 'A alteração do monitoramento foi recusada.'))
        } else {
          setNotice('Não foi possível confirmar o resultado. Confira a lista atualizada antes de tentar de novo.')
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
    }, 'O produto selecionado não está mais disponível.')
  }

  function changeActivation(record: Monitoring) {
    void mutate(async (signal) => {
      const updated = await api.setActive(record.id, !record.active, signal)
      if (!signal.aborted) {
        setView((current) => current.kind === 'ready'
          ? { ...current, records: current.records.map((item) => item.id === updated.id ? updated : item) }
          : current)
      }
    }, 'Este monitoramento não está disponível.', record.active ? 'Monitoramento desativado.' : 'Monitoramento ativado.')
  }

  function remove(record: Monitoring) {
    void mutate(async (signal) => {
      await api.remove(record.id, signal)
      if (!signal.aborted) goTo(monitoringsPath)
    }, 'Este monitoramento não está disponível.')
  }

  function label(record: Monitoring, products: Product[]) {
    const product = products.find((item) => item.id === record.productId)
    return product ? pickerLabel(product) : record.productId
  }

  function activationButton(record: Monitoring) {
    return <button className="btn ghost" disabled={pending || confirming} onClick={() => changeActivation(record)}>
      {record.active ? 'Desativar' : 'Ativar'}
    </button>
  }

  const ready = view.kind === 'ready' ? view : null
  const needle = normalizeSearch(query.trim())
  const visibleRecords = ready && id === undefined
    ? ready.records.filter((record) => {
      if (filter === 'active' && !record.active) return false
      if (filter === 'inactive' && record.active) return false
      if (!needle) return true
      return normalizeSearch(label(record, ready.products)).includes(needle)
    })
    : []

  return (
    <section className="monitorings" aria-labelledby="monitoring-heading" aria-busy={view.kind === 'loading' || pending}>
      <header className="page-head">
        <h1 id="monitoring-heading">{id === undefined ? 'Monitoramentos' : 'Detalhe do monitoramento'}</h1>
      </header>
      {id !== undefined && <p><a className="back" href={monitoringsPath} onClick={navigate}>Voltar aos monitoramentos</a></p>}
      {notice && <p className="form-error" role="alert">{notice}</p>}
      {statusMessage && <p className="form-success" role="status">{statusMessage}</p>}
      {pending && <p role="status">Salvando a alteração…</p>}
      {view.kind === 'loading' && <p role="status">Carregando monitoramentos…</p>}
      {view.kind === 'missing' && (
        <div className="panel" role="alert">
          <p>Este monitoramento não está disponível.</p>
          <p><a className="linkish" href={monitoringsPath} onClick={navigate}>Voltar aos monitoramentos</a></p>
        </div>
      )}
      {view.kind === 'error' && (
        <div className="panel">
          <p role="alert">{view.message}</p>
          <button type="button" className="btn" onClick={refresh}>Tentar de novo</button>
        </div>
      )}
      {ready && id === undefined && (
        <>
          {creating ? (
            <form className="panel stack" onSubmit={create}>
              {ready.products.length === 0 ? <p>Nenhum produto disponível para monitorar.</p> : (
                <ProductSearchPicker
                  id="monitoring-product"
                  products={ready.products}
                  value={productId}
                  disabled={pending}
                  hasMore={false}
                  onSelect={setProductId}
                  onLoadMore={() => undefined}
                />
              )}
              <div className="actions">
                <button className="btn" type="submit" disabled={pending || !productId}>Criar monitoramento</button>
                <button className="btn ghost" type="button" disabled={pending} onClick={() => { setCreating(false); setNotice('') }}>Cancelar</button>
              </div>
            </form>
          ) : <button type="button" className="btn" onClick={() => setCreating(true)}>Novo monitoramento</button>}
          {ready.records.length > 0 && (
            <div className="panel filter-bar">
              <label className="field search-field" htmlFor="monitoring-search">
                Buscar monitoramento
                <input id="monitoring-search" type="search" placeholder="Nome do produto…" value={query}
                  onChange={(event) => setQuery(event.target.value)} />
              </label>
              <div className="filter-bar" role="group" aria-label="Filtrar por situação">
                <button type="button" className="filter-chip" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>Todos</button>
                <button type="button" className="filter-chip" aria-pressed={filter === 'active'} onClick={() => setFilter('active')}>Ativos</button>
                <button type="button" className="filter-chip" aria-pressed={filter === 'inactive'} onClick={() => setFilter('inactive')}>Inativos</button>
              </div>
            </div>
          )}
          {ready.records.length === 0 ? (
            <div className="panel empty-state">
              <p>Você ainda não monitora nenhum produto.</p>
              <button type="button" className="btn" onClick={() => setCreating(true)}>Criar o primeiro monitoramento</button>
            </div>
          ) : visibleRecords.length === 0 ? (
            <div className="panel empty-state">
              <p>Nenhum monitoramento corresponde à busca.</p>
              <button type="button" className="btn ghost" onClick={() => { setQuery(''); setFilter('all') }}>Limpar filtros</button>
            </div>
          ) : (
            <ul className="monitoring-list panel">
              {visibleRecords.map((record) => (
                <li key={record.id}>
                  <a href={detailPath(record.id)} onClick={navigate}>{label(record, ready.products)}</a>
                  <span className={record.active ? 'status success' : 'status pending'}>{record.active ? 'Ativo' : 'Inativo'}</span>
                  {activationButton(record)}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {ready && id !== undefined && ready.records.map((record) => (
        <div className="panel" key={record.id}>
          <h3>{label(record, ready.products)}</h3>
          <dl>
            <dt>Situação</dt><dd>{record.active ? 'Ativo' : 'Inativo'}</dd>
            <dt>Criado em</dt><dd><time dateTime={record.createdAt}>{formatDate(record.createdAt)}</time></dd>
            <dt>Atualizado em</dt><dd><time dateTime={record.updatedAt}>{formatDate(record.updatedAt)}</time></dd>
          </dl>
          {confirming ? (
            <div>
              <p>Excluir este monitoramento?</p>
              <div className="actions">
                <button type="button" className="btn danger" disabled={pending} onClick={() => remove(record)}>Confirmar exclusão</button>
                <button type="button" className="btn ghost" disabled={pending} onClick={() => setConfirming(false)}>Cancelar</button>
              </div>
            </div>
          ) : (
            <div className="actions">
              {activationButton(record)}
              <button type="button" className="btn ghost" disabled={pending} onClick={() => setConfirming(true)}>Excluir monitoramento</button>
            </div>
          )}
        </div>
      ))}
      {ready && id !== undefined && <RulesPanel client={client} expire={expire} monitoringId={id} />}
    </section>
  )
}
