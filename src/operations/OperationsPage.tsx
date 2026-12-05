import { useEffect, useMemo, useState, type FormEvent, type MouseEvent } from 'react'
import type Keycloak from 'keycloak-js'
import { operationsPath } from '../auth/guards'
import type { CatalogProduct } from '../catalog/api'
import { catalogLabel, formatDate, formatPrice, isObjectId, isRequestKey, newObjectId, newRequestKey } from '../format'
import { ProductSearchPicker } from '../components/ProductSearchPicker'
import { APIError, explainError } from '../http/client'
import {
  operationsAPI,
  type CollectionJob,
  type CollectionResult,
  type DashboardCount,
  type OperatorDashboard,
  type OperatorOffer,
  type OperatorSource,
  type Review,
} from './api'

const statusLabel: Record<string, string> = {
  pending: 'Pendente',
  processing: 'Em andamento',
  retry_wait: 'Aguardando nova tentativa',
  completed: 'Concluída',
  failed: 'Falhou',
  active: 'Ativa',
  paused: 'Em pausa',
  approved: 'Aprovada',
  rejected: 'Recusada',
  identity: 'Identidade',
  anomaly: 'Anomalia',
  current: 'Preço atual',
  history_only: 'Só no histórico',
  none: 'Sem publicação',
  product_retrieval: 'Coleta de produto',
  category_discovery: 'Descoberta por categoria',
  store_wide_discovery: 'Descoberta ampla da loja',
  published: 'Publicada',
  held: 'Retida',
  identity_review: 'Revisão de identidade',
  approval_changed: 'Aprovação alterada',
  available: 'Disponível',
  unavailable: 'Indisponível',
  unknown: 'Desconhecido',
}

const activeJobStatuses = new Set(['pending', 'processing', 'retry_wait'])

function label(value: string) {
  return statusLabel[value] ?? value
}

function OfferURL({ url }: { url?: string }) {
  if (!url) return <>indisponível</>
  try {
    const parsed = new URL(url)
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return <a href={url} target="_blank" rel="noopener noreferrer">{url}</a>
    }
  } catch {
    // Display invalid saved URLs as text.
  }
  return <>{url}</>
}

export function OperationsPage({ pathname, search, client, expire, navigate, goTo }: {
  pathname: string
  search: string
  client: Keycloak
  expire: () => void
  navigate: (event: MouseEvent<HTMLAnchorElement>) => void
  goTo: (path: string) => void
}) {
  const rest = pathname === operationsPath ? '' : pathname.slice(operationsPath.length + 1)
  const parts = rest ? rest.split('/').filter(Boolean) : []
  const current = parts[0] ?? 'dashboard'
  const id = parts[1]
  const known = current === 'dashboard' || current === 'sources' || current === 'offers' || current === 'products' || current === 'reviews' || current === 'jobs'
  const allowsId = current === 'offers' || current === 'reviews' || current === 'jobs'
  return (
    <section>
      <header className="page-head">
        <h1>Operação do catálogo</h1>
        <p>Painel, fontes aprovadas, ofertas, coletas, descoberta e revisões.</p>
      </header>
      <nav className="subnav" aria-label="Operação">
        <SectionLink href={operationsPath} current={current === 'dashboard'} navigate={navigate}>Painel</SectionLink>
        <SectionLink href={`${operationsPath}/sources`} current={current === 'sources'} navigate={navigate}>Fontes</SectionLink>
        <SectionLink href={`${operationsPath}/offers`} current={current === 'offers'} navigate={navigate}>Ofertas</SectionLink>
        <SectionLink href={`${operationsPath}/products`} current={current === 'products'} navigate={navigate}>Produtos</SectionLink>
        <SectionLink href={`${operationsPath}/reviews`} current={current === 'reviews'} navigate={navigate}>Revisões</SectionLink>
        <SectionLink href={`${operationsPath}/jobs`} current={current === 'jobs'} navigate={navigate}>Execuções</SectionLink>
      </nav>
      {!known || parts.length > 2 || (id !== undefined && !allowsId) ? <p className="panel" role="alert">Esta página não está disponível.</p> : (
        <>
          {current === 'dashboard' && <Dashboard key={search} search={search} client={client} expire={expire} navigate={navigate} />}
          {current === 'sources' && <Sources client={client} expire={expire} navigate={navigate} />}
          {current === 'offers' && !id && <Offers key={search} search={search} client={client} expire={expire} navigate={navigate} goTo={goTo} />}
          {current === 'offers' && id && <OfferDetail id={id} client={client} expire={expire} navigate={navigate} />}
          {current === 'products' && <Products client={client} expire={expire} />}
          {current === 'reviews' && !id && <Reviews key={search} search={search} client={client} expire={expire} navigate={navigate} />}
          {current === 'reviews' && id && <ReviewDetail id={id} client={client} expire={expire} navigate={navigate} />}
          {current === 'jobs' && !id && <Jobs key={search} search={search} client={client} expire={expire} navigate={navigate} />}
          {current === 'jobs' && id && <JobLookup initialId={id} client={client} expire={expire} navigate={navigate} goTo={goTo} />}
        </>
      )}
    </section>
  )
}

function SectionLink({ href, current, navigate, children }: {
  href: string
  current: boolean
  navigate: (event: MouseEvent<HTMLAnchorElement>) => void
  children: string
}) {
  return <a href={href} onClick={navigate} aria-current={current ? 'page' : undefined}>{children}</a>
}

const dashboardOrder: Array<{ key: 'freshOffers' | 'expiredOffers' | 'failedCollections' | 'pendingReviews'; label: string }> = [
  { key: 'freshOffers', label: 'Ofertas atuais' },
  { key: 'expiredOffers', label: 'Ofertas expiradas' },
  { key: 'failedCollections', label: 'Coletas falhadas' },
  { key: 'pendingReviews', label: 'Revisões pendentes' },
]

// detailLink maps an API detail path to the matching in-app route, so the
// dashboard link carries the same query as its count.
function detailLink(path: string) {
  const prefix = '/api/v1/operations/catalog'
  return path.startsWith(prefix) ? operationsPath + path.slice(prefix.length) : path
}

function Dashboard({ search, client, expire, navigate }: {
  search: string
  client: Keycloak
  expire: () => void
  navigate: (event: MouseEvent<HTMLAnchorElement>) => void
}) {
  const api = useMemo(() => operationsAPI(client, expire), [client, expire])
  const params = new URLSearchParams(search)
  const [domain, setDomain] = useState(params.get('domain') ?? '')
  const [status, setStatus] = useState(params.get('status') ?? '')
  const [dashboard, setDashboard] = useState<OperatorDashboard | null>(null)
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    const request = new AbortController()
    setLoading(true)
    setNotice('')
    void api.dashboard(request.signal, { domain, status }).then((loaded) => {
      if (request.signal.aborted) return
      setDashboard(loaded)
      setLoading(false)
    }, (error) => {
      if (request.signal.aborted) return
      setNotice(explainError(error, 'Não foi possível carregar o painel.'))
      setLoading(false)
    })
    return () => request.abort()
  }, [api, domain, status])

  const entries = dashboardOrder.flatMap(({ key, label }) => {
    const entry: DashboardCount | undefined = dashboard?.[key]
    return entry ? [{ key, label, entry }] : []
  })

  return (
    <div aria-busy={loading}>
      {notice && <p className="form-error" role="alert">{notice}</p>}
      <div className="panel stack">
        <label className="field" htmlFor="dashboard-domain">
          Domínio
          <input id="dashboard-domain" placeholder="loja.exemplo" value={domain} onChange={(event) => setDomain(event.target.value)} />
        </label>
        <label className="field" htmlFor="dashboard-status">
          Situação
          <select id="dashboard-status" value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">Todas</option>
            <option value="current">Ofertas atuais</option>
            <option value="expired">Ofertas expiradas</option>
            <option value="failed">Coletas falhadas</option>
            <option value="pending">Revisões pendentes</option>
          </select>
        </label>
      </div>
      {loading && <p role="status">Carregando painel…</p>}
      {!loading && dashboard && (
        <>
          <p className="muted">Dados em {formatDate(dashboard.asOf)}.</p>
          {entries.length === 0 ? <p className="panel">Sem contagens para este filtro.</p> : (
            <ul className="dashboard-grid">
              {entries.map(({ key, label, entry }) => (
                <li key={key} className="panel dashboard-card">
                  <span className="dashboard-count">{entry.count}</span>
                  <a className="linkish" href={detailLink(entry.detailPath)} onClick={navigate}>{label}</a>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  )
}

function Sources({ client, expire, navigate }: {
  client: Keycloak
  expire: () => void
  navigate: (event: MouseEvent<HTMLAnchorElement>) => void
}) {
  const api = useMemo(() => operationsAPI(client, expire), [client, expire])
  const [items, setItems] = useState<OperatorSource[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState('')
  const [notice, setNotice] = useState('')
  const [jobs, setJobs] = useState<Record<string, CollectionJob>>({})

  useEffect(() => {
    const request = new AbortController()
    void api.sources(request.signal).then((page) => {
      if (request.signal.aborted) return
      setItems(page.items)
      setCursor(page.nextCursor ?? null)
      setLoading(false)
    }, (error) => {
      if (!request.signal.aborted) {
        setNotice(explainError(error, 'Não foi possível carregar as fontes.'))
        setLoading(false)
      }
    })
    return () => request.abort()
  }, [api])

  const activeJobsKey = Object.entries(jobs)
    .filter(([, job]) => activeJobStatuses.has(job.status))
    .map(([sourceId, job]) => `${sourceId}:${job.id}`)
    .join(',')

  useEffect(() => {
    if (!activeJobsKey) return
    const entries = activeJobsKey.split(',').map((pair) => pair.split(':') as [string, string])
    const request = new AbortController()
    const timer = window.setInterval(() => {
      for (const [sourceId, jobId] of entries) {
        void api.job(jobId, request.signal).then((next) => {
          if (!request.signal.aborted) {
            setJobs((current) => ({ ...current, [sourceId]: next }))
          }
        }, () => undefined)
      }
    }, 3000)
    return () => {
      request.abort()
      window.clearInterval(timer)
    }
  }, [api, activeJobsKey])

  async function more() {
    if (!cursor) return
    const page = await api.sources(new AbortController().signal, cursor)
    setItems((current) => [...current, ...page.items])
    setCursor(page.nextCursor ?? null)
  }

  async function discover(source: OperatorSource) {
    setPending(source.id)
    setNotice('')
    try {
      const job = await api.discover(source.id, newRequestKey(), new AbortController().signal)
      setJobs((current) => ({ ...current, [source.id]: job }))
    } catch (error) {
      setNotice(explainError(error, 'Não foi possível pedir a descoberta.'))
    } finally {
      setPending('')
    }
  }

  async function refreshJob(sourceId: string, jobId: string) {
    setPending(sourceId)
    setNotice('')
    try {
      const next = await api.job(jobId, new AbortController().signal)
      setJobs((current) => ({ ...current, [sourceId]: next }))
    } catch (error) {
      setNotice(explainError(error, 'Não foi possível atualizar o job de descoberta.'))
    } finally {
      setPending('')
    }
  }

  return (
    <div aria-busy={loading}>
      {notice && <p className="form-error" role="alert">{notice}</p>}
      {loading && <p role="status">Carregando fontes…</p>}
      {!loading && items.length === 0 && <p className="panel">Nenhuma fonte aprovada.</p>}
      {items.length > 0 && (
        <ul className="monitoring-list panel">
          {items.map((source) => (
            <li key={source.id}>
              <strong>{source.name}</strong>
              {source.domain && <span className="muted">{source.domain}</span>}
              <span className="muted">{source.category}</span>
              <span className="status pending">{label(source.state)}</span>
              <span className="muted">Limite {source.activeOfferLimit}</span>
              <span className="muted">{source.discoveryMode ? `Descoberta ${label(source.discoveryMode)}` : 'Sem descoberta aprovada'}</span>
              <button type="button" className="btn" disabled={pending === source.id || !source.discoveryMode}
                title={source.discoveryMode ? undefined : 'A fonte ainda não tem descoberta aprovada.'}
                onClick={() => void discover(source)}>
                {source.discoveryMode ? 'Pedir descoberta' : 'Descoberta indisponível'}
              </button>
              {jobs[source.id] && (
                <>
                  <JobSummary job={jobs[source.id]} navigate={navigate} />
                  <button type="button" className="btn ghost" disabled={pending === source.id} onClick={() => void refreshJob(source.id, jobs[source.id].id)}>Atualizar job</button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {cursor && <button type="button" className="btn" onClick={() => void more().catch((error) => setNotice(explainError(error, 'Não foi possível carregar mais fontes.')))}>Carregar mais</button>}
    </div>
  )
}

function Offers({ search, client, expire, navigate, goTo }: {
  search: string
  client: Keycloak
  expire: () => void
  navigate: (event: MouseEvent<HTMLAnchorElement>) => void
  goTo: (path: string) => void
}) {
  const api = useMemo(() => operationsAPI(client, expire), [client, expire])
  const params = new URLSearchParams(search)
  const [items, setItems] = useState<OperatorOffer[]>([])
  const [sources, setSources] = useState<OperatorSource[]>([])
  const [sourceCursor, setSourceCursor] = useState<string | null>(null)
  const [cursor, setCursor] = useState<string | null>(null)
  const [sourceId, setSourceId] = useState('')
  const [url, setUrl] = useState('')
  const [q, setQ] = useState(params.get('q') ?? '')
  const [domain, setDomain] = useState(params.get('domain') ?? '')
  const [status, setStatus] = useState(params.get('status') ?? '')
  const [freshness, setFreshness] = useState(params.get('freshness') ?? '')
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState('')
  const [existingOfferId, setExistingOfferId] = useState('')

  useEffect(() => {
    const request = new AbortController()
    void api.sources(request.signal, undefined, 100).then((sourcePage) => {
      if (request.signal.aborted) return
      setSources(sourcePage.items)
      setSourceCursor(sourcePage.nextCursor ?? null)
    }, () => undefined)
    return () => request.abort()
  }, [api])

  useEffect(() => {
    const request = new AbortController()
    setLoading(true)
    setNotice('')
    void api.offers(request.signal, { q: q.trim(), domain, status, freshness, limit: 25 }).then((offers) => {
      if (request.signal.aborted) return
      setItems(offers.items)
      setCursor(offers.nextCursor ?? null)
      setLoading(false)
    }, (error) => {
      if (!request.signal.aborted) {
        setNotice(explainError(error, 'Não foi possível carregar as ofertas.'))
        setLoading(false)
      }
    })
    return () => request.abort()
  }, [api, q, domain, status, freshness])

  function changeFilter(apply: () => void) {
    apply()
    setItems([])
    setCursor(null)
  }

  async function moreSources() {
    if (!sourceCursor || pending) return
    setPending(true)
    setNotice('')
    try {
      const page = await api.sources(new AbortController().signal, sourceCursor, 100)
      setSources((current) => [...current, ...page.items])
      setSourceCursor(page.nextCursor ?? null)
    } catch (error) {
      setNotice(explainError(error, 'Não foi possível carregar mais fontes.'))
    } finally {
      setPending(false)
    }
  }

  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!sourceId || !url || pending) return
    setPending(true)
    setNotice('')
    setExistingOfferId('')
    try {
      const created = await api.registerOffer(sourceId, url, new AbortController().signal)
      goTo(`${operationsPath}/offers/${created.id}`)
    } catch (error) {
      if (error instanceof APIError && error.existingOfferId) {
        setExistingOfferId(error.existingOfferId)
      }
      setNotice(explainError(error, 'Não foi possível cadastrar a oferta.'))
      setPending(false)
    }
  }

  return (
    <div aria-busy={loading || pending}>
      {notice && (
        <p className="form-error" role="alert">
          {notice}
          {existingOfferId && (
            <>
              {' '}
              <a className="linkish" href={`${operationsPath}/offers/${existingOfferId}`} onClick={navigate}>Abrir oferta existente</a>
            </>
          )}
        </p>
      )}
      <form className="panel stack" onSubmit={(event) => void register(event)}>
        <h2>Cadastrar oferta</h2>
        <label className="field" htmlFor="offer-source">
          Fonte
          <select id="offer-source" required value={sourceId} disabled={pending} onChange={(event) => setSourceId(event.target.value)}>
            <option value="">Selecione uma fonte</option>
            {sources.map((source) => <option key={source.id} value={source.id}>{source.name}</option>)}
          </select>
        </label>
        {sourceCursor && (
          <button type="button" className="btn ghost" disabled={pending} onClick={() => void moreSources()}>Carregar mais fontes</button>
        )}
        <label className="field" htmlFor="offer-url">
          URL do produto
          <input id="offer-url" type="url" required value={url} disabled={pending} onChange={(event) => setUrl(event.target.value)} />
        </label>
        <button className="btn" type="submit" disabled={pending || !sourceId || !url}>Cadastrar</button>
      </form>
      <div className="panel stack">
        <label className="field" htmlFor="offer-filter-q">
          Buscar
          <input id="offer-filter-q" type="search" placeholder="Título ou URL…" value={q} onChange={(event) => changeFilter(() => setQ(event.target.value))} />
        </label>
        <label className="field" htmlFor="offer-filter-domain">
          Domínio
          <input id="offer-filter-domain" placeholder="loja.exemplo" value={domain} onChange={(event) => changeFilter(() => setDomain(event.target.value))} />
        </label>
        <label className="field" htmlFor="offer-filter-status">
          Situação
          <select id="offer-filter-status" value={status} onChange={(event) => changeFilter(() => setStatus(event.target.value))}>
            <option value="">Todas</option>
            <option value="active">Ativas</option>
            <option value="inactive">Inativas</option>
            <option value="paused">Em pausa</option>
          </select>
        </label>
        <label className="field" htmlFor="offer-filter-freshness">
          Preço
          <select id="offer-filter-freshness" value={freshness} onChange={(event) => changeFilter(() => setFreshness(event.target.value))}>
            <option value="">Todos</option>
            <option value="current">Atual</option>
            <option value="expired">Expirado</option>
          </select>
        </label>
      </div>
      {loading && <p role="status">Carregando ofertas…</p>}
      {!loading && items.length === 0 && <p className="panel">Nenhuma oferta neste filtro.</p>}
      {items.length > 0 && (
        <ul className="monitoring-list panel">
          {items.map((offer) => (
            <li key={offer.id}>
              <a href={`${operationsPath}/offers/${offer.id}`} onClick={navigate}>{offer.url}</a>
              <span className={offer.linked ? 'status success' : 'status pending'}>{offer.linked ? 'Ligada' : 'Sem ligação'}</span>
            </li>
          ))}
        </ul>
      )}
      {cursor && <button type="button" className="btn" onClick={() => void api.offers(new AbortController().signal, { q: q.trim(), domain, status, freshness, cursor }).then((page) => {
        setItems((current) => [...current, ...page.items])
        setCursor(page.nextCursor ?? null)
      }).catch((error) => setNotice(explainError(error, 'Não foi possível carregar mais ofertas.')))}>Carregar mais</button>}
    </div>
  )
}

type OperatorProduct = CatalogProduct & { gtin?: string }

function OfferDetail({ id, client, expire, navigate }: {
  id: string
  client: Keycloak
  expire: () => void
  navigate: (event: MouseEvent<HTMLAnchorElement>) => void
}) {
  const api = useMemo(() => operationsAPI(client, expire), [client, expire])
  const [offer, setOffer] = useState<OperatorOffer | null>(null)
  const [products, setProducts] = useState<OperatorProduct[]>([])
  const [productsCursor, setProductsCursor] = useState<string | null>(null)
  const [collection, setCollection] = useState<CollectionResult | null>(null)
  const [job, setJob] = useState<CollectionJob | null>(null)
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState('')
  const [statusMessage, setStatusMessage] = useState('')
  const [productId, setProductId] = useState('')
  const [method, setMethod] = useState<'gtin' | 'brand_model'>('gtin')
  const [reference, setReference] = useState('')
  const [gtin, setGtin] = useState('')
  const [brand, setBrand] = useState('')
  const [model, setModel] = useState('')
  const [reason, setReason] = useState('')

  useEffect(() => {
    if (!isObjectId(id)) {
      setNotice('Esta oferta não está disponível.')
      setLoading(false)
      return
    }
    const request = new AbortController()
    void Promise.all([api.offer(id, request.signal), api.products(request.signal, { limit: 100 })]).then(([loaded, page]) => {
      if (request.signal.aborted) return
      setOffer(loaded)
      setProducts(page.items)
      setProductsCursor(page.nextCursor ?? null)
      setLoading(false)
    }, (error) => {
      if (!request.signal.aborted) {
        setNotice(explainError(error, 'Não foi possível carregar a oferta.'))
        setLoading(false)
      }
    })
    return () => request.abort()
  }, [api, id])

  const jobId = job?.id
  const jobStatus = job?.status

  useEffect(() => {
    if (!jobId || !jobStatus || !activeJobStatuses.has(jobStatus)) return
    const request = new AbortController()
    const timer = window.setInterval(() => {
      void api.job(jobId, request.signal).then((next) => {
        if (!request.signal.aborted) setJob(next)
      }, () => undefined)
    }, 3000)
    return () => {
      request.abort()
      window.clearInterval(timer)
    }
  }, [api, jobId, jobStatus])

  async function run(action: () => Promise<void>) {
    if (pending) return
    setPending(true)
    setNotice('')
    setStatusMessage('')
    try {
      await action()
    } catch (error) {
      setNotice(explainError(error, 'A operação não pôde ser concluída.'))
    } finally {
      setPending(false)
    }
  }

  function link(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void run(async () => {
      await api.linkOffer(id, {
        productId,
        evidenceMethod: method,
        evidenceReference: reference.trim(),
        ...(method === 'gtin' ? { observedGtin: gtin.trim() } : { observedBrand: brand.trim(), observedModel: model.trim() }),
      }, new AbortController().signal)
      setOffer(await api.offer(id, new AbortController().signal))
      setStatusMessage('Ligação aprovada com sucesso.')
    })
  }

  function reactivate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void run(async () => {
      const result = await api.reactivate(id, reason.trim(), new AbortController().signal)
      setOffer(await api.offer(id, new AbortController().signal))
      setReason('')
      setStatusMessage(`Oferta reativada (${label(result.status)}).`)
    })
  }

  async function moreProducts() {
    if (!productsCursor || pending) return
    await run(async () => {
      const page = await api.products(new AbortController().signal, { cursor: productsCursor, limit: 100 })
      setProducts((current) => [...current, ...page.items])
      setProductsCursor(page.nextCursor ?? null)
    })
  }

  const activeCollectionRequestId = collection?.requestId ?? offer?.lastCollection?.requestId
  const linkedProduct = offer?.link ? products.find((product) => product.id === offer.link?.productId) : undefined
  const evidenceLabel = offer?.link?.evidenceMethod === 'gtin' ? 'GTIN' : 'Marca e modelo'

  const linkForm = (
    <form className="stack" onSubmit={link}>
      <ProductSearchPicker
        id="link-product"
        products={products}
        value={productId}
        disabled={pending}
        hasMore={Boolean(productsCursor)}
        onSelect={setProductId}
        onLoadMore={() => void moreProducts()}
      />
      <label className="field" htmlFor="link-method">
        Evidência
        <span className="field-hint">Como a oferta comprova que é este produto.</span>
        <select id="link-method" value={method} disabled={pending} onChange={(event) => setMethod(event.target.value as 'gtin' | 'brand_model')}>
          <option value="gtin">GTIN</option>
          <option value="brand_model">Marca e modelo</option>
        </select>
      </label>
      <label className="field" htmlFor="link-reference">
        Referência da evidência
        <span className="field-hint">De onde veio a evidência, por exemplo a seção da página da loja.</span>
        <input id="link-reference" required value={reference} disabled={pending} onChange={(event) => setReference(event.target.value)} />
      </label>
      {method === 'gtin' ? (
        <label className="field" htmlFor="link-gtin">
          GTIN observado
          <input id="link-gtin" required value={gtin} disabled={pending} onChange={(event) => setGtin(event.target.value)} />
        </label>
      ) : (
        <>
          <label className="field" htmlFor="link-brand">Marca observada<input id="link-brand" required value={brand} disabled={pending} onChange={(event) => setBrand(event.target.value)} /></label>
          <label className="field" htmlFor="link-model">Modelo observado<input id="link-model" required value={model} disabled={pending} onChange={(event) => setModel(event.target.value)} /></label>
        </>
      )}
      <button className="btn" type="submit" disabled={pending || !productId}>Ligar oferta</button>
    </form>
  )

  return (
    <div aria-busy={loading || pending}>
      <p><a className="back" href={`${operationsPath}/offers`} onClick={navigate}>Voltar às ofertas</a></p>
      {notice && <p className="form-error" role="alert">{notice}</p>}
      {statusMessage && <p className="form-success" role="status">{statusMessage}</p>}
      {loading && <p role="status">Carregando oferta…</p>}
      {offer && (
        <>
          <section className="panel">
            <h2>{offer.url}</h2>
            <dl className="facts">
              <dt>Fonte</dt><dd>{offer.source?.name ?? offer.sourceId}</dd>
              <dt>Ligação</dt><dd>{offer.linked ? 'Ligada' : 'Sem ligação'}</dd>
              {offer.link && (
                <>
                  <dt>Produto</dt>
                  <dd>
                    {linkedProduct ? catalogLabel(linkedProduct) : offer.link.productId}
                    <span className="muted"> · {offer.link.productId}</span>
                  </dd>
                  <dt>Evidência</dt><dd>{evidenceLabel} · {offer.link.evidenceReference}</dd>
                </>
              )}
              {offer.lastCollection && (
                <>
                  <dt>Última coleta</dt>
                  <dd>{label(offer.lastCollection.status)} · {formatDate(offer.lastCollection.startedAt)} · {offer.lastCollection.requestId}</dd>
                </>
              )}
            </dl>
            <div className="actions">
              <button type="button" className="btn" disabled={pending} onClick={() => void run(async () => setCollection(await api.collect(id, newRequestKey(), new AbortController().signal)))}>Coletar agora</button>
              <button type="button" className="btn ghost" disabled={pending} onClick={() => void run(async () => setJob(await api.enqueue(id, newRequestKey(), new AbortController().signal)))}>Enfileirar coleta</button>
              {activeCollectionRequestId && (
                <button type="button" className="btn ghost" disabled={pending} onClick={() => void run(async () => setCollection(await api.collection(id, activeCollectionRequestId, new AbortController().signal)))}>Atualizar coleta</button>
              )}
            </div>
            <p className="field-hint">Coletar agora consulta a fonte imediatamente. Enfileirar coleta cria uma execução para acompanhar em Execuções.</p>
            {collection && (
              <p>
                Coleta {collection.requestId}: {label(collection.status)}
                {collection.reason ? ` · ${collection.reason}` : ''}
                {collection.collectedAt ? ` · ${formatDate(collection.collectedAt)}` : ''}
                {collection.retryAt ? ` · retoma ${formatDate(collection.retryAt)}` : ''}
              </p>
            )}
            {job && <p><JobSummary job={job} navigate={navigate} /></p>}
          </section>
          {offer.linked ? (
            <details className="panel">
              <summary>Alterar ligação do produto</summary>
              <div className="stack">
                <p className="field-hint">A oferta já está ligada. Use esta seção só para trocar o produto ou atualizar a evidência.</p>
                {linkForm}
              </div>
            </details>
          ) : (
            <section className="panel">
              <h2>Ligar ao produto</h2>
              {linkForm}
            </section>
          )}
          <details className="panel">
            <summary>Reativar oferta</summary>
            <form className="stack" onSubmit={reactivate}>
              <label className="field" htmlFor="reactivate-reason">
                Motivo
                <input id="reactivate-reason" required value={reason} disabled={pending} onChange={(event) => setReason(event.target.value)} />
              </label>
              <button className="btn ghost" type="submit" disabled={pending || !reason.trim()}>Reativar</button>
            </form>
          </details>
        </>
      )}
    </div>
  )
}

function Products({ client, expire }: { client: Keycloak; expire: () => void }) {
  const api = useMemo(() => operationsAPI(client, expire), [client, expire])
  const [items, setItems] = useState<Array<CatalogProduct & { gtin?: string }>>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState('')
  const [statusMessage, setStatusMessage] = useState('')
  const [draftId, setDraftId] = useState(() => newObjectId())
  const [title, setTitle] = useState('')
  const [brand, setBrand] = useState('')
  const [model, setModel] = useState('')
  const [gtin, setGtin] = useState('')
  const [variant, setVariant] = useState('')
  const [packaging, setPackaging] = useState('')
  const [units, setUnits] = useState('1')

  useEffect(() => {
    const request = new AbortController()
    setLoading(true)
    void api.products(request.signal, { q: q.trim(), limit: 25 }).then((page) => {
      if (request.signal.aborted) return
      setItems(page.items)
      setCursor(page.nextCursor ?? null)
      setLoading(false)
    }, (error) => {
      if (!request.signal.aborted) {
        setNotice(explainError(error, 'Não foi possível carregar os produtos.'))
        setLoading(false)
      }
    })
    return () => request.abort()
  }, [api, q])

  function updateField(setter: (value: string) => void, value: string) {
    setter(value)
    setDraftId(newObjectId())
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const unitCount = Number(units)
    if (!Number.isInteger(unitCount) || unitCount < 1 || pending) {
      if (!pending) setNotice('Informe um número inteiro positivo de unidades.')
      return
    }
    setPending(true)
    setNotice('')
    setStatusMessage('')
    try {
      const created = await api.createProduct(draftId, {
        title: title.trim(),
        ...(brand.trim() ? { brand: brand.trim() } : {}),
        ...(model.trim() ? { model: model.trim() } : {}),
        ...(gtin.trim() ? { gtin: gtin.trim() } : {}),
        variant: { description: variant.trim() },
        packaging: { description: packaging.trim(), unitCount },
      }, new AbortController().signal)
      setItems((current) => [created, ...current.filter((item) => item.id !== created.id)])
      setDraftId(newObjectId())
      setTitle('')
      setBrand('')
      setModel('')
      setGtin('')
      setVariant('')
      setPackaging('')
      setUnits('1')
      setStatusMessage('Produto criado.')
    } catch (error) {
      setNotice(explainError(error, 'Não foi possível criar o produto.'))
    } finally {
      setPending(false)
    }
  }

  return (
    <div aria-busy={loading || pending}>
      {notice && <p className="form-error" role="alert">{notice}</p>}
      {statusMessage && <p className="form-success" role="status">{statusMessage}</p>}
      <form className="panel stack" onSubmit={(event) => void create(event)}>
        <h2>Novo produto</h2>
        <p className="field-hint">Variante e embalagem são obrigatórias e ajudam a diferenciar produtos parecidos.</p>
        <label className="field" htmlFor="product-title">Título<input id="product-title" required value={title} disabled={pending} onChange={(event) => updateField(setTitle, event.target.value)} /></label>
        <label className="field" htmlFor="product-brand">Marca<input id="product-brand" value={brand} disabled={pending} onChange={(event) => updateField(setBrand, event.target.value)} /></label>
        <label className="field" htmlFor="product-model">Modelo<input id="product-model" value={model} disabled={pending} onChange={(event) => updateField(setModel, event.target.value)} /></label>
        <label className="field" htmlFor="product-gtin">GTIN<span className="field-hint">Código de barras, quando existir.</span><input id="product-gtin" value={gtin} disabled={pending} onChange={(event) => updateField(setGtin, event.target.value)} /></label>
        <label className="field" htmlFor="product-variant">Variante<input id="product-variant" required value={variant} disabled={pending} onChange={(event) => updateField(setVariant, event.target.value)} /></label>
        <label className="field" htmlFor="product-pack">Embalagem<input id="product-pack" required value={packaging} disabled={pending} onChange={(event) => updateField(setPackaging, event.target.value)} /></label>
        <label className="field" htmlFor="product-units">Unidades<span className="field-hint">Quantas unidades vêm nesta embalagem.</span><input id="product-units" required inputMode="numeric" value={units} disabled={pending} onChange={(event) => updateField(setUnits, event.target.value)} /></label>
        <button className="btn" type="submit" disabled={pending}>Criar produto</button>
      </form>
      <div className="panel stack">
        <label className="field" htmlFor="product-filter-q">
          Buscar produto
          <input id="product-filter-q" type="search" placeholder="Título, marca, modelo ou GTIN…" value={q} onChange={(event) => { setLoading(true); setItems([]); setCursor(null); setQ(event.target.value) }} />
        </label>
      </div>
      {loading && <p role="status">Carregando produtos…</p>}
      {!loading && items.length === 0 && <p className="panel">Nenhum produto neste filtro.</p>}
      {items.length > 0 && (
        <ul className="monitoring-list panel">
          {items.map((product) => (
            <li key={product.id}>
              <strong>{catalogLabel(product)}</strong>
              {product.gtin && <span className="muted">{product.gtin}</span>}
            </li>
          ))}
        </ul>
      )}
      {cursor && <button type="button" className="btn" onClick={() => void api.products(new AbortController().signal, { q: q.trim(), cursor }).then((page) => {
        setItems((current) => [...current, ...page.items])
        setCursor(page.nextCursor ?? null)
      }).catch((error) => setNotice(explainError(error, 'Não foi possível carregar mais produtos.')))}>Carregar mais</button>}
    </div>
  )
}

function Reviews({ search, client, expire, navigate }: {
  search: string
  client: Keycloak
  expire: () => void
  navigate: (event: MouseEvent<HTMLAnchorElement>) => void
}) {
  const api = useMemo(() => operationsAPI(client, expire), [client, expire])
  const params = new URLSearchParams(search)
  const [items, setItems] = useState<Review[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [kind, setKind] = useState('')
  const [status, setStatus] = useState(params.get('status') ?? 'pending')
  const [domain, setDomain] = useState(params.get('domain') ?? '')
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    const request = new AbortController()
    void api.reviews(request.signal, { kind, status, domain }).then((page) => {
      if (request.signal.aborted) return
      setItems(page.items)
      setCursor(page.nextCursor ?? null)
      setLoading(false)
    }, (error) => {
      if (!request.signal.aborted) {
        setNotice(explainError(error, 'Não foi possível carregar as revisões.'))
        setLoading(false)
      }
    })
    return () => request.abort()
  }, [api, kind, status, domain])

  return (
    <div aria-busy={loading}>
      {notice && <p className="form-error" role="alert">{notice}</p>}
      <div className="panel stack">
        <label className="field" htmlFor="review-kind">
          Tipo
          <select id="review-kind" value={kind} onChange={(event) => { setLoading(true); setItems([]); setCursor(null); setKind(event.target.value) }}>
            <option value="">Todos</option>
            <option value="identity">Identidade</option>
            <option value="anomaly">Anomalia</option>
          </select>
        </label>
        <label className="field" htmlFor="review-status">
          Situação
          <select id="review-status" value={status} onChange={(event) => { setLoading(true); setItems([]); setCursor(null); setStatus(event.target.value) }}>
            <option value="">Todas</option>
            <option value="pending">Pendentes</option>
            <option value="approved">Aprovadas</option>
            <option value="rejected">Recusadas</option>
          </select>
        </label>
        <label className="field" htmlFor="review-domain">
          Domínio
          <input id="review-domain" placeholder="loja.exemplo" value={domain} onChange={(event) => { setLoading(true); setItems([]); setCursor(null); setDomain(event.target.value) }} />
        </label>
      </div>
      {loading && <p role="status">Carregando revisões…</p>}
      {!loading && items.length === 0 && <p className="panel">Nenhuma revisão neste filtro.</p>}
      {items.length > 0 && (
        <ul className="monitoring-list panel">
          {items.map((review) => (
            <li key={review.id}>
              <a href={`${operationsPath}/reviews/${review.id}`} onClick={navigate}>{label(review.kind)}</a>
              <span className="status pending">{label(review.status)}</span>
              <span className="muted">{review.reason}</span>
              <div className="review-context">
                <p>{review.observedTitle || 'Título observado indisponível'}</p>
                <p>Loja: {review.storeName || 'indisponível'}</p>
                <p>URL da oferta: <OfferURL url={review.offerUrl} /></p>
                <p>Coletado em: {review.collectedAt ? formatDate(review.collectedAt) : 'indisponível'}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      {cursor && <button type="button" className="btn" onClick={() => void api.reviews(new AbortController().signal, { kind, status, domain, cursor }).then((page) => {
        setItems((current) => [...current, ...page.items])
        setCursor(page.nextCursor ?? null)
      }).catch((error) => setNotice(explainError(error, 'Não foi possível carregar mais revisões.')))}>Carregar mais</button>}
    </div>
  )
}

function ReviewDetail({ id, client, expire, navigate }: {
  id: string
  client: Keycloak
  expire: () => void
  navigate: (event: MouseEvent<HTMLAnchorElement>) => void
}) {
  const api = useMemo(() => operationsAPI(client, expire), [client, expire])
  const [review, setReview] = useState<Review | null>(null)
  const [products, setProducts] = useState<OperatorProduct[]>([])
  const [productsCursor, setProductsCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState('')
  const [decision, setDecision] = useState<'approve' | 'reject'>('approve')
  const [reason, setReason] = useState('')
  const [productId, setProductId] = useState('')
  const [method, setMethod] = useState<'gtin' | 'brand_model'>('gtin')
  const [reference, setReference] = useState('')
  const [gtin, setGtin] = useState('')
  const [brand, setBrand] = useState('')
  const [model, setModel] = useState('')
  const [variant, setVariant] = useState('')
  const [packaging, setPackaging] = useState('')
  const [units, setUnits] = useState('1')

  useEffect(() => {
    if (!isRequestKey(id)) {
      setNotice('Esta revisão não está disponível.')
      setLoading(false)
      return
    }
    const request = new AbortController()
    void Promise.all([api.review(id, request.signal), api.products(request.signal, { limit: 100 })]).then(([loaded, page]) => {
      if (request.signal.aborted) return
      setReview(loaded)
      setProducts(page.items)
      setProductsCursor(page.nextCursor ?? null)
      setProductId(loaded.productId ?? '')
      setLoading(false)
    }, (error) => {
      if (!request.signal.aborted) {
        setNotice(explainError(error, 'Não foi possível carregar a revisão.'))
        setLoading(false)
      }
    })
    return () => request.abort()
  }, [api, id])

  async function moreProducts() {
    if (!productsCursor || pending) return
    setPending(true)
    setNotice('')
    try {
      const page = await api.products(new AbortController().signal, { cursor: productsCursor, limit: 100 })
      setProducts((current) => [...current, ...page.items])
      setProductsCursor(page.nextCursor ?? null)
    } catch (error) {
      setNotice(explainError(error, 'Não foi possível carregar mais produtos.'))
    } finally {
      setPending(false)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!review || pending || !reason.trim()) return
    const unitCount = Number(units)
    const identity = decision === 'approve' && review.kind === 'identity'
    if (identity && !isObjectId(productId)) {
      setNotice('Selecione um produto válido para aprovar a identidade.')
      return
    }
    if (identity && (!Number.isInteger(unitCount) || unitCount < 1)) {
      setNotice('Informe um número inteiro positivo de unidades.')
      return
    }
    setPending(true)
    setNotice('')
    try {
      const result = await api.decide(id, {
        decision,
        reason: reason.trim(),
        ...(identity ? {
          productId,
          evidenceMethod: method,
          evidenceReference: reference.trim(),
          ...(method === 'gtin' ? { observedGtin: gtin.trim() } : { observedBrand: brand.trim(), observedModel: model.trim() }),
          observedVariant: { description: variant.trim() },
          observedPackaging: { description: packaging.trim(), unitCount },
        } : {}),
      }, new AbortController().signal)
      setReview((current) => current ? { ...current, ...result } : result)
    } catch (error) {
      setNotice(explainError(error, 'Não foi possível registrar a decisão.'))
    } finally {
      setPending(false)
    }
  }

  const needsIdentity = decision === 'approve' && review?.kind === 'identity'

  return (
    <div aria-busy={loading || pending}>
      <p><a className="back" href={`${operationsPath}/reviews`} onClick={navigate}>Voltar às revisões</a></p>
      {notice && <p className="form-error" role="alert">{notice}</p>}
      {loading && <p role="status">Carregando revisão…</p>}
      {review && (
        <>
          <section className="panel">
            <h2>{label(review.kind)}</h2>
            <dl className="facts">
              <dt>Situação</dt><dd>{label(review.status)}</dd>
              <dt>Motivo</dt><dd>{review.reason}</dd>
              <dt>Oferta</dt><dd><a className="linkish" href={`${operationsPath}/offers/${review.offerId}`} onClick={navigate}>{review.offerId}</a></dd>
              <dt>Loja</dt><dd>{review.storeName || 'indisponível'}</dd>
              <dt>URL da oferta</dt><dd><OfferURL url={review.offerUrl} /></dd>
              {review.productId && <><dt>Produto</dt><dd>{review.productId}</dd></>}
              {review.observationId && <><dt>Observação</dt><dd>{review.observationId}</dd></>}
              {review.collectedAt && <><dt>Coletado em</dt><dd>{formatDate(review.collectedAt)}</dd></>}
              {review.decidedAt && <><dt>Decidido em</dt><dd>{formatDate(review.decidedAt)}</dd></>}
              {review.publicationEffect && <><dt>Publicação</dt><dd>{label(review.publicationEffect)}</dd></>}
            </dl>
          </section>
          {review.observationPreview && (
            <section className="panel">
              <h2>Evidência observada</h2>
              <dl className="facts">
                {review.observationPreview.identity?.title && <><dt>Título</dt><dd>{review.observationPreview.identity.title}</dd></>}
                {review.observationPreview.identity?.brand && <><dt>Marca</dt><dd>{review.observationPreview.identity.brand}</dd></>}
                {review.observationPreview.identity?.model && <><dt>Modelo</dt><dd>{review.observationPreview.identity.model}</dd></>}
                {review.observationPreview.identity?.gtin && <><dt>GTIN</dt><dd>{review.observationPreview.identity.gtin}</dd></>}
                {review.observationPreview.identity?.variant?.description && <><dt>Variante</dt><dd>{review.observationPreview.identity.variant.description}</dd></>}
                {review.observationPreview.identity?.packaging?.description && <><dt>Embalagem</dt><dd>{review.observationPreview.identity.packaging.description} ({review.observationPreview.identity.packaging.unitCount})</dd></>}
                {review.observationPreview.availability && <><dt>Disponibilidade</dt><dd>{label(review.observationPreview.availability)}</dd></>}
                {review.observationPreview.price && <><dt>Preço</dt><dd>{formatPrice(review.observationPreview.price)} · {review.observationPreview.price.paymentCondition}</dd></>}
                {review.observationPreview.collectedAt && <><dt>Coletado em</dt><dd>{formatDate(review.observationPreview.collectedAt)}</dd></>}
              </dl>
            </section>
          )}
          {review.status === 'pending' && (
            <form className="panel stack" onSubmit={(event) => void submit(event)}>
              <h2>Decisão</h2>
              <label className="field" htmlFor="decision">
                Resultado
                <select id="decision" value={decision} disabled={pending} onChange={(event) => setDecision(event.target.value as 'approve' | 'reject')}>
                  <option value="approve">Aprovar</option>
                  <option value="reject">Recusar</option>
                </select>
              </label>
              <label className="field" htmlFor="decision-reason">
                Motivo
                <span className="field-hint">Explique a decisão para quem revisar depois.</span>
                <input id="decision-reason" required value={reason} disabled={pending} onChange={(event) => setReason(event.target.value)} />
              </label>
              {needsIdentity && (
                <>
                  <ProductSearchPicker
                    id="decision-product"
                    products={products}
                    value={productId}
                    disabled={pending}
                    hasMore={Boolean(productsCursor)}
                    onSelect={setProductId}
                    onLoadMore={() => void moreProducts()}
                  />
                  <label className="field" htmlFor="decision-method">
                    Evidência
                    <span className="field-hint">Como a coleta comprova a identidade do produto.</span>
                    <select id="decision-method" value={method} disabled={pending} onChange={(event) => setMethod(event.target.value as 'gtin' | 'brand_model')}>
                      <option value="gtin">GTIN</option>
                      <option value="brand_model">Marca e modelo</option>
                    </select>
                  </label>
                  <label className="field" htmlFor="decision-reference">Referência<span className="field-hint">De onde veio a evidência.</span><input id="decision-reference" required value={reference} disabled={pending} onChange={(event) => setReference(event.target.value)} /></label>
                  {method === 'gtin'
                    ? <label className="field" htmlFor="decision-gtin">GTIN observado<input id="decision-gtin" required value={gtin} disabled={pending} onChange={(event) => setGtin(event.target.value)} /></label>
                    : <>
                      <label className="field" htmlFor="decision-brand">Marca observada<input id="decision-brand" required value={brand} disabled={pending} onChange={(event) => setBrand(event.target.value)} /></label>
                      <label className="field" htmlFor="decision-model">Modelo observado<input id="decision-model" required value={model} disabled={pending} onChange={(event) => setModel(event.target.value)} /></label>
                    </>}
                  <p className="field-hint">Confira os dados observados abaixo antes de aprovar a identidade.</p>
                  <label className="field" htmlFor="decision-variant">Variante observada<input id="decision-variant" required value={variant} disabled={pending} onChange={(event) => setVariant(event.target.value)} /></label>
                  <label className="field" htmlFor="decision-pack">Embalagem observada<input id="decision-pack" required value={packaging} disabled={pending} onChange={(event) => setPackaging(event.target.value)} /></label>
                  <label className="field" htmlFor="decision-units">Unidades<input id="decision-units" required inputMode="numeric" value={units} disabled={pending} onChange={(event) => setUnits(event.target.value)} /></label>
                </>
              )}
              <button className="btn" type="submit" disabled={pending || !reason.trim()}>Registrar decisão</button>
            </form>
          )}
        </>
      )}
    </div>
  )
}

function jobStatusClass(status: string) {
  if (status === 'processing') return 'status running'
  if (status === 'failed') return 'status failed'
  return activeJobStatuses.has(status) ? 'status pending' : 'status success'
}

// selectParallelOffers picks up to maxCount active offers, spreading across
// distinct sources first so per-domain rate limits do not serialize workers.
function selectParallelOffers(offers: OperatorOffer[], maxCount = 6) {
  const bySource = new Map<string, OperatorOffer[]>()
  for (const offer of offers) {
    const list = bySource.get(offer.sourceId) ?? []
    list.push(offer)
    bySource.set(offer.sourceId, list)
  }
  const selected: OperatorOffer[] = []
  const queues = Array.from(bySource.values())
  while (selected.length < maxCount) {
    let added = false
    for (const queue of queues) {
      const next = queue.shift()
      if (next) {
        selected.push(next)
        added = true
        if (selected.length >= maxCount) break
      }
    }
    if (!added) break
  }
  return selected
}

function Jobs({ search, client, expire, navigate }: {
  search: string
  client: Keycloak
  expire: () => void
  navigate: (event: MouseEvent<HTMLAnchorElement>) => void
}) {
  const api = useMemo(() => operationsAPI(client, expire), [client, expire])
  const params = new URLSearchParams(search)
  const [items, setItems] = useState<CollectionJob[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [domain, setDomain] = useState(params.get('domain') ?? '')
  const [status, setStatus] = useState(params.get('status') ?? '')
  const [operation, setOperation] = useState(params.get('operation') ?? '')
  const [loading, setLoading] = useState(true)
  const [liveRefresh, setLiveRefresh] = useState(false)
  const [batchPending, setBatchPending] = useState(false)
  const [peakConcurrent, setPeakConcurrent] = useState(0)
  const [lastUpdated, setLastUpdated] = useState<string | null>(null)
  const [batchMessage, setBatchMessage] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    const request = new AbortController()
    setLoading(true)
    setNotice('')
    void api.jobs(request.signal, { domain, status, operation, limit: 25 }).then((page) => {
      if (request.signal.aborted) return
      setItems(page.items)
      setCursor(page.nextCursor ?? null)
      const running = page.items.filter((job) => job.status === 'processing').length
      setPeakConcurrent((current) => Math.max(current, running))
      setLastUpdated(new Date().toISOString())
      setLoading(false)
    }, (error) => {
      if (!request.signal.aborted) {
        setNotice(explainError(error, 'Não foi possível carregar as execuções.'))
        setLoading(false)
      }
    })
    return () => request.abort()
  }, [api, domain, status, operation])

  useEffect(() => {
    if (!liveRefresh) return
    const request = new AbortController()
    let inFlight = false
    const tick = () => {
      if (inFlight || request.signal.aborted) return
      inFlight = true
      void api.jobs(request.signal, { domain, status, operation, limit: 25 }).then((page) => {
        if (request.signal.aborted) return
        setItems(page.items)
        setCursor(page.nextCursor ?? null)
        const running = page.items.filter((job) => job.status === 'processing').length
        setPeakConcurrent((current) => Math.max(current, running))
        setLastUpdated(new Date().toISOString())
        setNotice('')
      }, (error) => {
        if (!request.signal.aborted) {
          setNotice(explainError(error, 'Não foi possível atualizar as execuções.'))
        }
      }).finally(() => {
        inFlight = false
      })
    }
    const timer = window.setInterval(tick, 1000)
    return () => {
      window.clearInterval(timer)
      request.abort()
    }
  }, [api, domain, status, operation, liveRefresh])

  function changeFilter(apply: () => void) {
    apply()
    setItems([])
    setCursor(null)
  }

  async function refreshNow() {
    setNotice('')
    try {
      const page = await api.jobs(new AbortController().signal, { domain, status, operation, limit: 25 })
      setItems(page.items)
      setCursor(page.nextCursor ?? null)
      const running = page.items.filter((job) => job.status === 'processing').length
      setPeakConcurrent((current) => Math.max(current, running))
      setLastUpdated(new Date().toISOString())
    } catch (error) {
      setNotice(explainError(error, 'Não foi possível atualizar as execuções.'))
    }
  }

  async function enqueueParallelBatch() {
    if (batchPending) return
    setBatchPending(true)
    setNotice('')
    setBatchMessage('')
    try {
      const signal = new AbortController().signal
      const offerPage = await api.offers(signal, { status: 'active', limit: 25 })
      const selected = selectParallelOffers(offerPage.items, 6)
      if (selected.length === 0) {
        setNotice('Nenhuma oferta ativa encontrada para enfileirar.')
        return
      }
      const results = await Promise.allSettled(
        selected.map((offer) => api.enqueue(offer.id, newRequestKey(), signal)),
      )
      const queued = results.filter((result) => result.status === 'fulfilled').length
      const sources = new Set(selected.map((offer) => offer.sourceId)).size
      setBatchMessage(`${queued} de ${selected.length} coleta(s) enfileirada(s) em ${sources} fonte(s). Atualização ao vivo ativada.`)
      setLiveRefresh(true)
      await refreshNow()
    } catch (error) {
      setNotice(explainError(error, 'Não foi possível enfileirar o lote de coletas.'))
    } finally {
      setBatchPending(false)
    }
  }

  const processingCount = items.filter((job) => job.status === 'processing').length
  const queuedCount = items.filter((job) => job.status === 'pending' || job.status === 'retry_wait').length
  const completedCount = items.filter((job) => job.status === 'completed').length
  const failedCount = items.filter((job) => job.status === 'failed').length

  return (
    <div aria-busy={loading || batchPending}>
      {notice && <p className="form-error" role="alert">{notice}</p>}
      {batchMessage && <p className="form-success" role="status">{batchMessage}</p>}
      <div className="panel">
        <div className="jobs-live-header">
          <div>
            <h2>Execução paralela dos workers</h2>
            <p className="muted">
              Acompanhe tarefas sendo consumidas simultaneamente pelo pool de goroutines do RabbitMQ.
              {lastUpdated && ` Última atualização: ${formatDate(lastUpdated)}.`}
            </p>
          </div>
          <div className="actions">
            <button type="button" className="btn" disabled={batchPending} onClick={() => void enqueueParallelBatch()}>
              {batchPending ? 'Enfileirando…' : 'Disparar coletas em paralelo'}
            </button>
            <button
              type="button"
              className={liveRefresh ? 'btn' : 'btn ghost'}
              aria-pressed={liveRefresh}
              onClick={() => setLiveRefresh((value) => !value)}
            >
              {liveRefresh ? 'Pausar ao vivo (1s)' : 'Atualizar ao vivo (1s)'}
            </button>
            <button type="button" className="btn ghost" onClick={() => void refreshNow()}>
              Atualizar agora
            </button>
          </div>
        </div>
        <ul className="dashboard-grid">
          <li className={`panel dashboard-card${processingCount > 0 ? ' dashboard-card-active' : ''}`}>
            <span className="dashboard-count">{processingCount}</span>
            <span>Em andamento agora</span>
          </li>
          <li className="panel dashboard-card">
            <span className="dashboard-count">{peakConcurrent}</span>
            <span>Pico simultâneo</span>
          </li>
          <li className="panel dashboard-card">
            <span className="dashboard-count">{queuedCount}</span>
            <span>Na fila</span>
          </li>
          <li className="panel dashboard-card">
            <span className="dashboard-count">{completedCount}</span>
            <span>Concluídas (página)</span>
          </li>
          <li className="panel dashboard-card">
            <span className="dashboard-count">{failedCount}</span>
            <span>Falharam (página)</span>
          </li>
        </ul>
      </div>
      <div className="panel stack">
        <label className="field" htmlFor="job-filter-operation">
          Operação
          <select id="job-filter-operation" value={operation} onChange={(event) => changeFilter(() => setOperation(event.target.value))}>
            <option value="">Todas</option>
            <option value="category_discovery">Descoberta por categoria</option>
            <option value="store_wide_discovery">Descoberta ampla da loja</option>
            <option value="product_retrieval">Coleta de produto</option>
          </select>
        </label>
        <label className="field" htmlFor="job-filter-status">
          Situação
          <select id="job-filter-status" value={status} onChange={(event) => changeFilter(() => setStatus(event.target.value))}>
            <option value="">Todas</option>
            <option value="pending">Pendente</option>
            <option value="processing">Em andamento</option>
            <option value="retry_wait">Aguardando nova tentativa</option>
            <option value="completed">Concluída</option>
            <option value="failed">Falhou</option>
          </select>
        </label>
        <label className="field" htmlFor="job-filter-domain">
          Domínio
          <input id="job-filter-domain" placeholder="loja.exemplo" value={domain} onChange={(event) => changeFilter(() => setDomain(event.target.value))} />
        </label>
      </div>
      {loading && <p role="status">Carregando execuções…</p>}
      {!loading && items.length === 0 && <p className="panel">Nenhuma execução neste filtro.</p>}
      {items.length > 0 && (
        <ul className="monitoring-list panel">
          {items.map((job) => (
            <li key={job.id}>
              <a className="linkish" href={`${operationsPath}/jobs/${job.id}`} onClick={navigate}>{job.id.slice(0, 8)}…</a>
              <span className="muted">{label(job.operation)}</span>
              {job.sourceId && <span className="muted">{job.sourceId}</span>}
              <span className={jobStatusClass(job.status)}>{label(job.status)}</span>
              {job.attemptCount > 0 && <span className="muted">Tentativa {job.attemptCount}</span>}
              {job.outcome && <span className="muted">{label(job.outcome)}</span>}
              {job.listedAt && <time dateTime={job.listedAt}>{formatDate(job.listedAt)}</time>}
            </li>
          ))}
        </ul>
      )}
      {cursor && <button type="button" className="btn" onClick={() => void api.jobs(new AbortController().signal, { domain, status, operation, cursor }).then((page) => {
        setItems((current) => [...current, ...page.items])
        setCursor(page.nextCursor ?? null)
      }).catch((error) => setNotice(explainError(error, 'Não foi possível carregar mais execuções.')))}>Carregar mais</button>}
    </div>
  )
}

function JobLookup({ initialId, client, expire, navigate, goTo }: {
  initialId?: string
  client: Keycloak
  expire: () => void
  navigate: (event: MouseEvent<HTMLAnchorElement>) => void
  goTo: (path: string) => void
}) {
  const api = useMemo(() => operationsAPI(client, expire), [client, expire])
  const [inputId, setInputId] = useState(initialId ?? '')
  const [job, setJob] = useState<CollectionJob | null>(null)
  const [loading, setLoading] = useState(Boolean(initialId))
  const [notice, setNotice] = useState('')

  useEffect(() => {
    setInputId(initialId ?? '')
    if (!initialId) {
      setJob(null)
      setLoading(false)
      setNotice('')
      return
    }
    if (!isRequestKey(initialId)) {
      setJob(null)
      setLoading(false)
      setNotice('Informe um UUID válido de execução.')
      return
    }
    const request = new AbortController()
    setLoading(true)
    setNotice('')
    void api.job(initialId, request.signal).then((loaded) => {
      if (request.signal.aborted) return
      setJob(loaded)
      setLoading(false)
    }, (error) => {
      if (request.signal.aborted) return
      setJob(null)
      setNotice(explainError(error, 'Não foi possível carregar a execução.'))
      setLoading(false)
    })
    return () => request.abort()
  }, [api, initialId])

  const jobId = job?.id
  const jobStatus = job?.status

  useEffect(() => {
    if (!jobId || !jobStatus || !activeJobStatuses.has(jobStatus)) return
    const request = new AbortController()
    const timer = window.setInterval(() => {
      void api.job(jobId, request.signal).then((next) => {
        if (!request.signal.aborted) setJob(next)
      }, () => undefined)
    }, 3000)
    return () => {
      request.abort()
      window.clearInterval(timer)
    }
  }, [api, jobId, jobStatus])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = inputId.trim().toLowerCase()
    if (!isRequestKey(trimmed)) {
      setNotice('Informe um UUID válido de execução.')
      return
    }
    setNotice('')
    goTo(`${operationsPath}/jobs/${trimmed}`)
  }

  async function refresh() {
    if (!jobId || loading) return
    setLoading(true)
    setNotice('')
    try {
      setJob(await api.job(jobId, new AbortController().signal))
    } catch (error) {
      setNotice(explainError(error, 'Não foi possível atualizar a execução.'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div aria-busy={loading}>
      {notice && <p className="form-error" role="alert">{notice}</p>}
      <form className="panel stack" onSubmit={submit}>
        <h2>Consultar execução</h2>
        <label className="field" htmlFor="job-id">
          UUID da execução
          <span className="field-hint">Cole o identificador devolvido ao enfileirar uma coleta ou descoberta.</span>
          <input id="job-id" required value={inputId} disabled={loading} onChange={(event) => setInputId(event.target.value)} />
        </label>
        <button className="btn" type="submit" disabled={loading || !inputId.trim()}>Consultar</button>
      </form>
      {loading && <p role="status">Carregando execução…</p>}
      {job && (
        <section className="panel">
          <h2>Execução {job.id}</h2>
          <dl className="facts">
            <dt>Operação</dt><dd>{label(job.operation)}</dd>
            <dt>Situação</dt><dd>{label(job.status)}</dd>
            <dt>Tentativas</dt><dd>{job.attemptCount}</dd>
            {job.sourceId && <><dt>Fonte</dt><dd>{job.sourceId}</dd></>}
            {job.offerId && <><dt>Oferta</dt><dd><a className="linkish" href={`${operationsPath}/offers/${job.offerId}`} onClick={navigate}>{job.offerId}</a></dd></>}
            {job.outcome && <><dt>Resultado</dt><dd>{label(job.outcome)}</dd></>}
            {job.reason && <><dt>Motivo</dt><dd>{job.reason}</dd></>}
            {job.collectedAt && <><dt>Coletado em</dt><dd>{formatDate(job.collectedAt)}</dd></>}
            {job.retryAt && <><dt>Retoma em</dt><dd>{formatDate(job.retryAt)}</dd></>}
            {job.counts && <><dt>Descoberta</dt><dd>novas {job.counts.new}, repetidas {job.counts.duplicate}, recusadas {job.counts.denied}</dd></>}
          </dl>
          <div className="actions">
            <button type="button" className="btn ghost" disabled={loading} onClick={() => void refresh()}>Atualizar status</button>
          </div>
        </section>
      )}
    </div>
  )
}

function JobSummary({ job, navigate }: {
  job: CollectionJob
  navigate: (event: MouseEvent<HTMLAnchorElement>) => void
}) {
  return (
    <span>
      <a className="linkish" href={`${operationsPath}/jobs/${job.id}`} onClick={navigate}>{label(job.status)}</a>
      {job.outcome ? ` · ${label(job.outcome)}` : ''}
      {job.reason ? ` · ${job.reason}` : ''}
      {job.counts ? ` · novas ${job.counts.new}, repetidas ${job.counts.duplicate}, recusadas ${job.counts.denied}` : ''}
      {job.retryAt ? ` · retoma ${formatDate(job.retryAt)}` : ''}
    </span>
  )
}
