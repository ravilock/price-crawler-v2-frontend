import { useEffect, useMemo, useState, type FormEvent, type MouseEvent } from 'react'
import type Keycloak from 'keycloak-js'
import { operationsPath } from '../auth/guards'
import type { CatalogProduct } from '../catalog/api'
import { catalogLabel, formatDate, isObjectId, isRequestKey, newObjectId, newRequestKey } from '../format'
import { explainError } from '../http/client'
import {
  operationsAPI,
  type CollectionJob,
  type CollectionResult,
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
}

function label(value: string) {
  return statusLabel[value] ?? value
}

export function OperationsPage({ pathname, client, expire, navigate, goTo }: {
  pathname: string
  client: Keycloak
  expire: () => void
  navigate: (event: MouseEvent<HTMLAnchorElement>) => void
  goTo: (path: string) => void
}) {
  const rest = pathname === operationsPath ? '' : pathname.slice(operationsPath.length + 1)
  const parts = rest ? rest.split('/').filter(Boolean) : []
  const current = parts[0] ?? 'sources'
  const id = parts[1]
  const known = current === 'sources' || current === 'offers' || current === 'products' || current === 'reviews'
  const allowsId = current === 'offers' || current === 'reviews'
  return (
    <section>
      <header className="page-head">
        <h1>Operação do catálogo</h1>
        <p>Fontes aprovadas, ofertas, coletas, descoberta e revisões.</p>
      </header>
      <nav className="subnav" aria-label="Operação">
        <SectionLink href={operationsPath} current={current === 'sources'} navigate={navigate}>Fontes</SectionLink>
        <SectionLink href={`${operationsPath}/offers`} current={current === 'offers'} navigate={navigate}>Ofertas</SectionLink>
        <SectionLink href={`${operationsPath}/products`} current={current === 'products'} navigate={navigate}>Produtos</SectionLink>
        <SectionLink href={`${operationsPath}/reviews`} current={current === 'reviews'} navigate={navigate}>Revisões</SectionLink>
      </nav>
      {!known || parts.length > 2 || (id !== undefined && !allowsId) ? <p className="panel" role="alert">Esta página não está disponível.</p> : (
        <>
          {current === 'sources' && <Sources client={client} expire={expire} />}
          {current === 'offers' && !id && <Offers client={client} expire={expire} navigate={navigate} goTo={goTo} />}
          {current === 'offers' && id && <OfferDetail id={id} client={client} expire={expire} navigate={navigate} />}
          {current === 'products' && <Products client={client} expire={expire} />}
          {current === 'reviews' && !id && <Reviews client={client} expire={expire} navigate={navigate} />}
          {current === 'reviews' && id && <ReviewDetail id={id} client={client} expire={expire} navigate={navigate} />}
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

function Sources({ client, expire }: { client: Keycloak; expire: () => void }) {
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
      setCursor(page.nextCursor)
      setLoading(false)
    }, (error) => {
      if (!request.signal.aborted) {
        setNotice(explainError(error, 'Não foi possível carregar as fontes.'))
        setLoading(false)
      }
    })
    return () => request.abort()
  }, [api])

  async function more() {
    if (!cursor) return
    const page = await api.sources(new AbortController().signal, cursor)
    setItems((current) => [...current, ...page.items])
    setCursor(page.nextCursor)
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
              <span className="muted">{source.category}</span>
              <span className="status pending">{label(source.state)}</span>
              <span className="muted">Limite {source.activeOfferLimit}</span>
              <span className="muted">{source.discoveryMode ? `Descoberta ${source.discoveryMode}` : 'Sem descoberta aprovada'}</span>
              <button type="button" className="btn" disabled={pending === source.id} onClick={() => void discover(source)}>Pedir descoberta</button>
              {jobs[source.id] && <JobSummary job={jobs[source.id]} />}
            </li>
          ))}
        </ul>
      )}
      {cursor && <button type="button" className="btn" onClick={() => void more().catch((error) => setNotice(explainError(error, 'Não foi possível carregar mais fontes.')))}>Carregar mais</button>}
    </div>
  )
}

function Offers({ client, expire, navigate, goTo }: {
  client: Keycloak
  expire: () => void
  navigate: (event: MouseEvent<HTMLAnchorElement>) => void
  goTo: (path: string) => void
}) {
  const api = useMemo(() => operationsAPI(client, expire), [client, expire])
  const [items, setItems] = useState<OperatorOffer[]>([])
  const [sources, setSources] = useState<OperatorSource[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [sourceId, setSourceId] = useState('')
  const [url, setUrl] = useState('')
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    const request = new AbortController()
    void Promise.all([api.offers(request.signal), api.sources(request.signal)]).then(([offers, sourcePage]) => {
      if (request.signal.aborted) return
      setItems(offers.items)
      setCursor(offers.nextCursor)
      setSources(sourcePage.items)
      setLoading(false)
    }, (error) => {
      if (!request.signal.aborted) {
        setNotice(explainError(error, 'Não foi possível carregar as ofertas.'))
        setLoading(false)
      }
    })
    return () => request.abort()
  }, [api])

  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!sourceId || !url || pending) return
    setPending(true)
    setNotice('')
    try {
      const created = await api.registerOffer(sourceId, url, new AbortController().signal)
      goTo(`${operationsPath}/offers/${created.id}`)
    } catch (error) {
      setNotice(explainError(error, 'Não foi possível cadastrar a oferta.'))
      setPending(false)
    }
  }

  return (
    <div aria-busy={loading || pending}>
      {notice && <p className="form-error" role="alert">{notice}</p>}
      <form className="panel stack" onSubmit={(event) => void register(event)}>
        <h2>Cadastrar oferta</h2>
        <label className="field" htmlFor="offer-source">
          Fonte
          <select id="offer-source" required value={sourceId} disabled={pending} onChange={(event) => setSourceId(event.target.value)}>
            <option value="">Selecione uma fonte</option>
            {sources.map((source) => <option key={source.id} value={source.id}>{source.name}</option>)}
          </select>
        </label>
        <label className="field" htmlFor="offer-url">
          URL do produto
          <input id="offer-url" type="url" required value={url} disabled={pending} onChange={(event) => setUrl(event.target.value)} />
        </label>
        <button className="btn" type="submit" disabled={pending || !sourceId || !url}>Cadastrar</button>
      </form>
      {loading && <p role="status">Carregando ofertas…</p>}
      {!loading && items.length === 0 && <p className="panel">Nenhuma oferta cadastrada.</p>}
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
      {cursor && <button type="button" className="btn" onClick={() => void api.offers(new AbortController().signal, cursor).then((page) => {
        setItems((current) => [...current, ...page.items])
        setCursor(page.nextCursor)
      }).catch((error) => setNotice(explainError(error, 'Não foi possível carregar mais ofertas.')))}>Carregar mais</button>}
    </div>
  )
}

function OfferDetail({ id, client, expire, navigate }: {
  id: string
  client: Keycloak
  expire: () => void
  navigate: (event: MouseEvent<HTMLAnchorElement>) => void
}) {
  const api = useMemo(() => operationsAPI(client, expire), [client, expire])
  const [offer, setOffer] = useState<OperatorOffer | null>(null)
  const [products, setProducts] = useState<CatalogProduct[]>([])
  const [collection, setCollection] = useState<CollectionResult | null>(null)
  const [job, setJob] = useState<CollectionJob | null>(null)
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState('')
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
    void Promise.all([api.offer(id, request.signal), api.products(request.signal)]).then(([loaded, page]) => {
      if (request.signal.aborted) return
      setOffer(loaded)
      setProducts(page.items)
      setLoading(false)
    }, (error) => {
      if (!request.signal.aborted) {
        setNotice(explainError(error, 'Não foi possível carregar a oferta.'))
        setLoading(false)
      }
    })
    return () => request.abort()
  }, [api, id])

  useEffect(() => {
    if (!job || !['pending', 'processing', 'retry_wait'].includes(job.status)) return
    const request = new AbortController()
    const timer = window.setInterval(() => {
      void api.job(job.id, request.signal).then((next) => {
        if (!request.signal.aborted) setJob(next)
      }, () => undefined)
    }, 3000)
    return () => {
      request.abort()
      window.clearInterval(timer)
    }
  }, [api, job])

  async function run(action: () => Promise<void>) {
    if (pending) return
    setPending(true)
    setNotice('')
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
    })
  }

  return (
    <div aria-busy={loading || pending}>
      <p><a className="back" href={`${operationsPath}/offers`} onClick={navigate}>Voltar às ofertas</a></p>
      {notice && <p className="form-error" role="alert">{notice}</p>}
      {loading && <p role="status">Carregando oferta…</p>}
      {offer && (
        <>
          <section className="panel">
            <h2>{offer.url}</h2>
            <dl className="facts">
              <dt>Fonte</dt><dd>{offer.source?.name ?? offer.sourceId}</dd>
              <dt>Ligação</dt><dd>{offer.linked ? 'Ligada' : 'Sem ligação'}</dd>
              {offer.link && <><dt>Produto</dt><dd>{offer.link.productId}</dd><dt>Evidência</dt><dd>{offer.link.evidenceMethod} · {offer.link.evidenceReference}</dd></>}
              {offer.lastCollection && <><dt>Última coleta</dt><dd>{label(offer.lastCollection.status)} · {formatDate(offer.lastCollection.startedAt)}</dd></>}
            </dl>
            <div className="actions">
              <button type="button" className="btn" disabled={pending} onClick={() => void run(async () => setCollection(await api.collect(id, newRequestKey(), new AbortController().signal)))}>Coletar agora</button>
              <button type="button" className="btn ghost" disabled={pending} onClick={() => void run(async () => setJob(await api.enqueue(id, newRequestKey(), new AbortController().signal)))}>Enfileirar coleta</button>
            </div>
            {collection && <p>Coleta {collection.requestId}: {label(collection.status)}{collection.reason ? ` · ${collection.reason}` : ''}</p>}
            {collection && <button type="button" className="btn ghost" disabled={pending} onClick={() => void run(async () => setCollection(await api.collection(id, collection.requestId, new AbortController().signal)))}>Atualizar coleta</button>}
            {job && <JobSummary job={job} />}
          </section>
          <form className="panel stack" onSubmit={link}>
            <h2>Ligar ao produto</h2>
            <label className="field" htmlFor="link-product">
              Produto
              <select id="link-product" required value={productId} disabled={pending} onChange={(event) => setProductId(event.target.value)}>
                <option value="">Selecione um produto</option>
                {products.map((product) => <option key={product.id} value={product.id}>{catalogLabel(product)}</option>)}
              </select>
            </label>
            <label className="field" htmlFor="link-method">
              Evidência
              <select id="link-method" value={method} disabled={pending} onChange={(event) => setMethod(event.target.value as 'gtin' | 'brand_model')}>
                <option value="gtin">GTIN</option>
                <option value="brand_model">Marca e modelo</option>
              </select>
            </label>
            <label className="field" htmlFor="link-reference">
              Referência da evidência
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
          <form className="panel stack" onSubmit={(event) => { event.preventDefault(); void run(async () => { await api.reactivate(id, reason.trim(), new AbortController().signal); setOffer(await api.offer(id, new AbortController().signal)) }) }}>
            <h2>Reativar oferta</h2>
            <label className="field" htmlFor="reactivate-reason">
              Motivo
              <input id="reactivate-reason" required value={reason} disabled={pending} onChange={(event) => setReason(event.target.value)} />
            </label>
            <button className="btn ghost" type="submit" disabled={pending || !reason.trim()}>Reativar</button>
          </form>
        </>
      )}
    </div>
  )
}

function Products({ client, expire }: { client: Keycloak; expire: () => void }) {
  const api = useMemo(() => operationsAPI(client, expire), [client, expire])
  const [items, setItems] = useState<Array<CatalogProduct & { gtin?: string }>>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState('')
  const [title, setTitle] = useState('')
  const [brand, setBrand] = useState('')
  const [model, setModel] = useState('')
  const [gtin, setGtin] = useState('')
  const [variant, setVariant] = useState('')
  const [packaging, setPackaging] = useState('')
  const [units, setUnits] = useState('1')

  useEffect(() => {
    const request = new AbortController()
    void api.products(request.signal).then((page) => {
      if (request.signal.aborted) return
      setItems(page.items)
      setCursor(page.nextCursor)
      setLoading(false)
    }, (error) => {
      if (!request.signal.aborted) {
        setNotice(explainError(error, 'Não foi possível carregar os produtos.'))
        setLoading(false)
      }
    })
    return () => request.abort()
  }, [api])

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const unitCount = Number(units)
    if (!Number.isInteger(unitCount) || unitCount < 1 || pending) return
    setPending(true)
    setNotice('')
    try {
      const created = await api.createProduct(newObjectId(), {
        title: title.trim(),
        ...(brand.trim() ? { brand: brand.trim() } : {}),
        ...(model.trim() ? { model: model.trim() } : {}),
        ...(gtin.trim() ? { gtin: gtin.trim() } : {}),
        variant: { description: variant.trim() },
        packaging: { description: packaging.trim(), unitCount },
      }, new AbortController().signal)
      setItems((current) => [created, ...current])
      setTitle('')
      setBrand('')
      setModel('')
      setGtin('')
      setVariant('')
      setPackaging('')
      setUnits('1')
    } catch (error) {
      setNotice(explainError(error, 'Não foi possível criar o produto.'))
    } finally {
      setPending(false)
    }
  }

  return (
    <div aria-busy={loading || pending}>
      {notice && <p className="form-error" role="alert">{notice}</p>}
      <form className="panel stack" onSubmit={(event) => void create(event)}>
        <h2>Novo produto</h2>
        <label className="field" htmlFor="product-title">Título<input id="product-title" required value={title} disabled={pending} onChange={(event) => setTitle(event.target.value)} /></label>
        <label className="field" htmlFor="product-brand">Marca<input id="product-brand" value={brand} disabled={pending} onChange={(event) => setBrand(event.target.value)} /></label>
        <label className="field" htmlFor="product-model">Modelo<input id="product-model" value={model} disabled={pending} onChange={(event) => setModel(event.target.value)} /></label>
        <label className="field" htmlFor="product-gtin">GTIN<input id="product-gtin" value={gtin} disabled={pending} onChange={(event) => setGtin(event.target.value)} /></label>
        <label className="field" htmlFor="product-variant">Variante<input id="product-variant" required value={variant} disabled={pending} onChange={(event) => setVariant(event.target.value)} /></label>
        <label className="field" htmlFor="product-pack">Embalagem<input id="product-pack" required value={packaging} disabled={pending} onChange={(event) => setPackaging(event.target.value)} /></label>
        <label className="field" htmlFor="product-units">Unidades<input id="product-units" required inputMode="numeric" value={units} disabled={pending} onChange={(event) => setUnits(event.target.value)} /></label>
        <button className="btn" type="submit" disabled={pending}>Criar produto</button>
      </form>
      {loading && <p role="status">Carregando produtos…</p>}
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
      {cursor && <button type="button" className="btn" onClick={() => void api.products(new AbortController().signal, cursor).then((page) => {
        setItems((current) => [...current, ...page.items])
        setCursor(page.nextCursor)
      }).catch((error) => setNotice(explainError(error, 'Não foi possível carregar mais produtos.')))}>Carregar mais</button>}
    </div>
  )
}

function Reviews({ client, expire, navigate }: {
  client: Keycloak
  expire: () => void
  navigate: (event: MouseEvent<HTMLAnchorElement>) => void
}) {
  const api = useMemo(() => operationsAPI(client, expire), [client, expire])
  const [items, setItems] = useState<Review[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [kind, setKind] = useState('')
  const [status, setStatus] = useState('pending')
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    const request = new AbortController()
    void api.reviews(request.signal, { kind, status }).then((page) => {
      if (request.signal.aborted) return
      setItems(page.items)
      setCursor(page.nextCursor)
      setLoading(false)
    }, (error) => {
      if (!request.signal.aborted) {
        setNotice(explainError(error, 'Não foi possível carregar as revisões.'))
        setLoading(false)
      }
    })
    return () => request.abort()
  }, [api, kind, status])

  return (
    <div aria-busy={loading}>
      {notice && <p className="form-error" role="alert">{notice}</p>}
      <div className="panel stack">
        <label className="field" htmlFor="review-kind">
          Tipo
          <select id="review-kind" value={kind} onChange={(event) => { setLoading(true); setKind(event.target.value) }}>
            <option value="">Todos</option>
            <option value="identity">Identidade</option>
            <option value="anomaly">Anomalia</option>
          </select>
        </label>
        <label className="field" htmlFor="review-status">
          Situação
          <select id="review-status" value={status} onChange={(event) => { setLoading(true); setStatus(event.target.value) }}>
            <option value="">Todas</option>
            <option value="pending">Pendentes</option>
            <option value="approved">Aprovadas</option>
            <option value="rejected">Recusadas</option>
          </select>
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
            </li>
          ))}
        </ul>
      )}
      {cursor && <button type="button" className="btn" onClick={() => void api.reviews(new AbortController().signal, { kind, status, cursor }).then((page) => {
        setItems((current) => [...current, ...page.items])
        setCursor(page.nextCursor)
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
  const [products, setProducts] = useState<CatalogProduct[]>([])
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
    void Promise.all([api.review(id, request.signal), api.products(request.signal)]).then(([loaded, page]) => {
      if (request.signal.aborted) return
      setReview(loaded)
      setProducts(page.items)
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

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!review || pending || !reason.trim()) return
    const unitCount = Number(units)
    if (decision === 'approve' && review.kind === 'identity' && (!isObjectId(productId) || !Number.isInteger(unitCount) || unitCount < 1)) return
    setPending(true)
    setNotice('')
    try {
      const identity = decision === 'approve' && review.kind === 'identity'
      setReview(await api.decide(id, {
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
      }, new AbortController().signal))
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
              <dt>Oferta</dt><dd>{review.offerId}</dd>
              {review.productId && <><dt>Produto</dt><dd>{review.productId}</dd></>}
              {review.collectedAt && <><dt>Coletado em</dt><dd>{formatDate(review.collectedAt)}</dd></>}
              {review.decidedAt && <><dt>Decidido em</dt><dd>{formatDate(review.decidedAt)}</dd></>}
              {review.publicationEffect && <><dt>Publicação</dt><dd>{label(review.publicationEffect)}</dd></>}
            </dl>
          </section>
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
                <input id="decision-reason" required value={reason} disabled={pending} onChange={(event) => setReason(event.target.value)} />
              </label>
              {needsIdentity && (
                <>
                  <label className="field" htmlFor="decision-product">
                    Produto
                    <select id="decision-product" required value={productId} disabled={pending} onChange={(event) => setProductId(event.target.value)}>
                      <option value="">Selecione um produto</option>
                      {products.map((product) => <option key={product.id} value={product.id}>{catalogLabel(product)}</option>)}
                    </select>
                  </label>
                  <label className="field" htmlFor="decision-method">
                    Evidência
                    <select id="decision-method" value={method} disabled={pending} onChange={(event) => setMethod(event.target.value as 'gtin' | 'brand_model')}>
                      <option value="gtin">GTIN</option>
                      <option value="brand_model">Marca e modelo</option>
                    </select>
                  </label>
                  <label className="field" htmlFor="decision-reference">Referência<input id="decision-reference" required value={reference} disabled={pending} onChange={(event) => setReference(event.target.value)} /></label>
                  {method === 'gtin'
                    ? <label className="field" htmlFor="decision-gtin">GTIN observado<input id="decision-gtin" required value={gtin} disabled={pending} onChange={(event) => setGtin(event.target.value)} /></label>
                    : <>
                      <label className="field" htmlFor="decision-brand">Marca observada<input id="decision-brand" required value={brand} disabled={pending} onChange={(event) => setBrand(event.target.value)} /></label>
                      <label className="field" htmlFor="decision-model">Modelo observado<input id="decision-model" required value={model} disabled={pending} onChange={(event) => setModel(event.target.value)} /></label>
                    </>}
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

function JobSummary({ job }: { job: CollectionJob }) {
  return (
    <span>
      {label(job.status)}
      {job.outcome ? ` · ${job.outcome}` : ''}
      {job.reason ? ` · ${job.reason}` : ''}
      {job.counts ? ` · novas ${job.counts.new}, repetidas ${job.counts.duplicate}, recusadas ${job.counts.denied}` : ''}
      {job.retryAt ? ` · retoma ${formatDate(job.retryAt)}` : ''}
    </span>
  )
}
