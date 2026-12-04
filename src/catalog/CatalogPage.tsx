import { useEffect, useMemo, useState, type FormEvent, type MouseEvent } from 'react'
import type Keycloak from 'keycloak-js'
import { catalogPath, groupsPath } from '../auth/guards'
import { catalogLabel, formatCents, formatDate, formatPrice, isObjectId } from '../format'
import { groupAPI, type InterestGroup } from '../groups/api'
import { APIError, explainError } from '../http/client'
import { monitoringAPI } from '../monitorings/api'
import { catalogAPI, type CatalogProduct, type Comparison, type HistoryEntry, type OfferSummary, type ProductImage, type StoreSummary } from './api'

const detailPath = (id: string) => `${catalogPath}/${encodeURIComponent(id)}`
const pageSizes = [12, 24, 48] as const

const availabilityLabel: Record<string, string> = {
  available: 'Disponível',
  unavailable: 'Indisponível',
  unknown: 'Desconhecido',
}

const freshnessLabel: Record<string, string> = {
  current: 'Atual',
  expired: 'Expirada',
}

const paymentLabel: Record<string, string> = {
  pix: 'PIX',
  cash: 'Dinheiro',
}

function productImageSrc(image: ProductImage | null | undefined) {
  if (!image?.contentType || !image?.dataBase64) return null
  return `data:${image.contentType};base64,${image.dataBase64}`
}

// rfc3339 converts a datetime-local value to the UTC time the history read
// expects. An empty or invalid value is omitted.
function rfc3339(value: string) {
  if (!value) return undefined
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString()
}

type CatalogProps = {
  pathname: string
  navigate: (event: MouseEvent<HTMLAnchorElement>) => void
  client?: Keycloak
  expire?: () => void
  entrepreneur?: boolean
  goTo?: (path: string) => void
}

export function CatalogPage({ pathname, navigate, client, expire, entrepreneur = false, goTo }: CatalogProps) {
  const id = pathname === catalogPath ? undefined : decodeURIComponent(pathname.slice(catalogPath.length + 1))
  if (id !== undefined && (!isObjectId(id) || id.includes('/'))) {
    return (
      <section>
        <p><a className="back" href={catalogPath} onClick={navigate}>← Voltar ao catálogo</a></p>
        <header className="page-head"><h1>Catálogo</h1></header>
        <p className="panel" role="alert">Este produto não está disponível.</p>
      </section>
    )
  }
  return id === undefined
    ? <CatalogList navigate={navigate} />
    : (
      <CatalogDetail
        id={id}
        navigate={navigate}
        client={client}
        expire={expire}
        entrepreneur={entrepreneur}
        goTo={goTo}
      />
    )
}

function CatalogList({ navigate }: { navigate: (event: MouseEvent<HTMLAnchorElement>) => void }) {
  const [items, setItems] = useState<CatalogProduct[]>([])
  const [stores, setStores] = useState<StoreSummary[]>([])
  const [pageSize, setPageSize] = useState<number>(12)
  const [cursors, setCursors] = useState<Array<string | undefined>>([undefined])
  const [pageIndex, setPageIndex] = useState(0)
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [brand, setBrand] = useState('')
  const [store, setStore] = useState('')
  const [availability, setAvailability] = useState('')
  const [sort, setSort] = useState('title')
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState('')

  const currentCursor = cursors[pageIndex]
  const hasFilters = q.trim() !== '' || brand.trim() !== '' || store !== '' || availability !== '' || sort !== 'title'

  useEffect(() => {
    const request = new AbortController()
    void catalogAPI.stores(request.signal, undefined, 100).then((page) => {
      if (!request.signal.aborted) setStores(page.items)
    }, () => undefined)
    return () => request.abort()
  }, [])

  useEffect(() => {
    const request = new AbortController()
    setLoading(true)
    setNotice('')
    void catalogAPI.products(request.signal, {
      q: q.trim(), brand: brand.trim(), store, availability, sort, cursor: currentCursor, limit: pageSize,
    }).then((page) => {
      if (request.signal.aborted) return
      setItems(page.items)
      setNextCursor(page.nextCursor ?? null)
      setLoading(false)
    }, (error) => {
      if (request.signal.aborted) return
      setNotice(explainError(error, 'Não foi possível carregar o catálogo.'))
      setLoading(false)
    })
    return () => request.abort()
  }, [q, brand, store, availability, sort, currentCursor, pageSize])

  function resetToFirstPage() {
    setCursors([undefined])
    setPageIndex(0)
    setNextCursor(null)
  }

  function changeFilter(apply: () => void) {
    apply()
    resetToFirstPage()
  }

  function clearFilters() {
    setQ('')
    setBrand('')
    setStore('')
    setAvailability('')
    setSort('title')
    resetToFirstPage()
  }

  function prevPage() {
    if (pageIndex > 0) setPageIndex((current) => current - 1)
  }

  function nextPage() {
    if (!nextCursor) return
    const nextIndex = pageIndex + 1
    setCursors((current) => {
      const updated = current.slice(0, nextIndex)
      updated[nextIndex] = nextCursor
      return updated
    })
    setPageIndex(nextIndex)
  }

  return (
    <section aria-busy={loading}>
      <header className="page-head">
        <h1>Catálogo</h1>
        <p>Preços publicados, sem precisar entrar.</p>
      </header>
      <div className="panel catalog-toolbar">
        <label className="field catalog-search" htmlFor="catalog-search">
          Buscar produto
          <input
            id="catalog-search"
            type="search"
            placeholder="Nome, marca, modelo ou GTIN…"
            value={q}
            onChange={(event) => changeFilter(() => setQ(event.target.value))}
          />
        </label>
        <label className="field" htmlFor="catalog-brand">
          Marca
          <input id="catalog-brand" placeholder="Ex.: Marca" value={brand} onChange={(event) => changeFilter(() => setBrand(event.target.value))} />
        </label>
        <label className="field catalog-store-select" htmlFor="catalog-store">
          Loja
          <select id="catalog-store" value={store} onChange={(event) => changeFilter(() => setStore(event.target.value))}>
            <option value="">Todas</option>
            {stores.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
          </select>
        </label>
        <label className="field" htmlFor="catalog-availability">
          Disponibilidade
          <select id="catalog-availability" value={availability} onChange={(event) => changeFilter(() => setAvailability(event.target.value))}>
            <option value="">Todas</option>
            <option value="available">Disponível</option>
            <option value="unavailable">Indisponível</option>
            <option value="unknown">Desconhecido</option>
          </select>
        </label>
        <label className="field" htmlFor="catalog-sort">
          Ordenar
          <select id="catalog-sort" value={sort} onChange={(event) => changeFilter(() => setSort(event.target.value))}>
            <option value="title">Nome</option>
            <option value="best_price">Menor preço</option>
          </select>
        </label>
        <label className="field catalog-size" htmlFor="catalog-page-size">
          Por página
          <select id="catalog-page-size" value={pageSize} onChange={(event) => changeFilter(() => setPageSize(Number(event.target.value)))}>
            {pageSizes.map((size) => <option key={size} value={size}>{size}</option>)}
          </select>
        </label>
        {hasFilters && (
          <button type="button" className="btn ghost" onClick={clearFilters}>Limpar filtros</button>
        )}
      </div>
      {notice && <p className="form-error" role="alert">{notice}</p>}
      {loading && <p role="status">Carregando produtos…</p>}
      {!loading && items.length === 0 && !notice && (
        <div className="panel empty-state">
          <p>{hasFilters ? 'Nenhum produto encontrado com esses filtros.' : 'Nenhum produto publicado ainda.'}</p>
          {hasFilters && <button type="button" className="btn ghost" onClick={clearFilters}>Ver todos os produtos</button>}
        </div>
      )}
      {items.length > 0 && (
        <ul className="catalog-grid">
          {items.map((product) => {
            const src = productImageSrc(product.image)
            const brandModel = [product.brand, product.model].filter(Boolean).join(' · ')
            const eligible = product.eligibleOfferCount ?? 0
            const offers = product.offerCount ?? 0
            return (
              <li key={product.id} className="product-card">
                <a className="product-card-link" href={detailPath(product.id)} onClick={navigate}>
                  <div className="product-thumb">
                    {src
                      ? <img src={src} alt={product.title} loading="lazy" />
                      : <span className="product-thumb-empty">Sem imagem</span>}
                  </div>
                  <div className="product-card-body">
                    <strong className="product-title">{product.title}</strong>
                    {brandModel && <span className="muted product-brand">{brandModel}</span>}
                    <div className="product-meta">
                      {product.variant?.description && <span className="product-tag">{product.variant.description}</span>}
                      {product.packaging?.description && (
                        <span className="product-tag">
                          {product.packaging.description}
                          {product.packaging.unitCount > 1 ? ` (${product.packaging.unitCount} un.)` : ''}
                        </span>
                      )}
                    </div>
                    {product.bestPrice
                      ? <span className="price">{formatPrice(product.bestPrice)}</span>
                      : <span className="muted">Sem preço elegível</span>}
                    <span className="muted">{eligible} de {offers} oferta(s) com preço elegível</span>
                  </div>
                </a>
              </li>
            )
          })}
        </ul>
      )}
      {items.length > 0 && (pageIndex > 0 || nextCursor) && (
        <nav className="pager" aria-label="Paginação do catálogo">
          <button type="button" className="btn ghost" disabled={loading || pageIndex === 0} onClick={prevPage}>Anterior</button>
          <span className="pager-status">Página {pageIndex + 1}</span>
          <button type="button" className="btn" disabled={loading || !nextCursor} onClick={nextPage}>Próxima</button>
        </nav>
      )}
    </section>
  )
}

function bestOffer(comparison: Comparison): OfferSummary | undefined {
  const flagged = comparison.bestOfferIds
    .map((offerId) => comparison.offers.find((offer) => offer.id === offerId))
    .find((offer) => offer?.price)
  if (flagged) return flagged
  return comparison.offers
    .filter((offer) => offer.eligible && offer.price)
    .reduce<OfferSummary | undefined>((lowest, offer) =>
      !lowest || offer.price!.amountCents < lowest.price!.amountCents ? offer : lowest, undefined)
}

function CatalogDetail({ id, navigate, client, expire, entrepreneur, goTo }: {
  id: string
  navigate: (event: MouseEvent<HTMLAnchorElement>) => void
  client?: Keycloak
  expire?: () => void
  entrepreneur: boolean
  goTo?: (path: string) => void
}) {
  const [comparison, setComparison] = useState<Comparison | null>(null)
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const [stores, setStores] = useState<StoreSummary[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [historyLoading, setHistoryLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [notice, setNotice] = useState('')
  const [offerId, setOfferId] = useState('')
  const [store, setStore] = useState('')
  const [availability, setAvailability] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')

  useEffect(() => {
    const request = new AbortController()
    void catalogAPI.compare(id, request.signal).then((compared) => {
      if (request.signal.aborted) return
      setComparison(compared)
      setLoading(false)
    }, (error) => {
      if (request.signal.aborted) return
      setNotice(explainError(error, 'Não foi possível carregar este produto.'))
      setLoading(false)
    })
    return () => request.abort()
  }, [id])

  useEffect(() => {
    const request = new AbortController()
    void catalogAPI.stores(request.signal, undefined, 100).then((page) => {
      if (!request.signal.aborted) setStores(page.items)
    }, () => undefined)
    return () => request.abort()
  }, [])

  useEffect(() => {
    const request = new AbortController()
    setHistoryLoading(true)
    setNotice('')
    void catalogAPI.history(id, request.signal, {
      offerId: offerId || undefined,
      from: rfc3339(from),
      to: rfc3339(to),
      store: store || undefined,
      availability: availability || undefined,
    }).then((page) => {
      if (request.signal.aborted) return
      setHistory(page.items)
      setCursor(page.nextCursor ?? null)
      setHistoryLoading(false)
    }, (error) => {
      if (request.signal.aborted) return
      setHistory([])
      setCursor(null)
      setNotice(explainError(error, 'Não foi possível carregar o histórico.'))
      setHistoryLoading(false)
    })
    return () => request.abort()
  }, [id, offerId, from, to, store, availability])

  function changeHistoryFilter(apply: () => void) {
    apply()
    setHistory([])
    setCursor(null)
  }

  async function moreHistory() {
    if (!cursor || loadingMore) return
    setLoadingMore(true)
    setNotice('')
    try {
      const page = await catalogAPI.history(id, new AbortController().signal, {
        offerId: offerId || undefined,
        from: rfc3339(from),
        to: rfc3339(to),
        store: store || undefined,
        availability: availability || undefined,
        cursor,
      })
      setHistory((current) => [...current, ...page.items])
      setCursor(page.nextCursor ?? null)
    } catch (error) {
      setNotice(explainError(error, 'Não foi possível carregar mais do histórico.'))
    } finally {
      setLoadingMore(false)
    }
  }

  const bestIds = new Set(comparison?.bestOfferIds ?? [])
  const imageSrc = productImageSrc(comparison?.product.image)
  const winner = comparison ? bestOffer(comparison) : undefined
  const eligibleCount = comparison?.offers.filter((offer) => offer.eligible).length ?? 0

  return (
    <section aria-busy={loading}>
      <p><a className="back" href={catalogPath} onClick={navigate}>← Voltar ao catálogo</a></p>
      <header className="page-head detail-head">
        {imageSrc && (
          <div className="detail-thumb">
            <img src={imageSrc} alt={comparison?.product.title ?? 'Produto'} />
          </div>
        )}
        <div>
          <h1>{comparison ? catalogLabel(comparison.product) : 'Produto'}</h1>
          {comparison && <p>{[comparison.product.brand, comparison.product.model].filter(Boolean).join(' · ')}</p>}
        </div>
      </header>
      {notice && <p className="form-error" role="alert">{notice}</p>}
      {loading && <p role="status">Carregando comparação…</p>}
      {comparison && winner && (
        <section className="panel detail-hero">
          <div>
            <p className="detail-hero-label">Menor preço</p>
            <p className="detail-hero-price">{formatPrice(winner.price)}</p>
            <p className="detail-hero-meta">
              {winner.store}
              {winner.price && ` · ${paymentLabel[winner.price.paymentCondition] ?? winner.price.paymentCondition}`}
              {' · '}
              {eligibleCount} oferta(s) elegível(is)
            </p>
          </div>
          <a className="btn" href={winner.url} target="_blank" rel="noopener noreferrer">Ver na loja ↗</a>
        </section>
      )}
      {comparison && client && expire && entrepreneur && (
        <CatalogActions productId={id} client={client} expire={expire} navigate={navigate} goTo={goTo} />
      )}
      {comparison && (
        <section className="panel">
          <h2>Ofertas</h2>
          {comparison.offers.length === 0 ? <p>Nenhuma oferta publicada.</p> : (
            <ul className="offer-list">
              {comparison.offers.map((offer) => (
                <li key={offer.id} className={`offer-row${bestIds.has(offer.id) ? ' best' : ''}`}>
                  <div className="offer-row-main">
                    <strong>{offer.store}</strong>
                    {bestIds.has(offer.id) && <span className="status success">Menor preço</span>}
                  </div>
                  <span className="price">{formatPrice(offer.price)}</span>
                  <span className={offer.eligible ? 'status success' : 'status pending'}>
                    {offer.eligible ? 'Elegível' : 'Fora da disputa'}
                  </span>
                  <span className="muted">
                    {offer.price ? `${paymentLabel[offer.price.paymentCondition] ?? offer.price.paymentCondition} · ` : ''}
                    {availabilityLabel[offer.availability] ?? offer.availability} · {freshnessLabel[offer.freshness] ?? offer.freshness}
                    {' · '}
                    <time dateTime={offer.collectedAt}>{formatDate(offer.collectedAt)}</time>
                  </span>
                  <a className="offer-store-link" href={offer.url} target="_blank" rel="noopener noreferrer">Ver na loja ↗</a>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {comparison && (
        <section className="panel">
          <h2>Histórico de preços</h2>
          <div className="stack">
            <label className="field" htmlFor="history-offer">
              Oferta
              <select id="history-offer" value={offerId} onChange={(event) => changeHistoryFilter(() => setOfferId(event.target.value))}>
                <option value="">Todas</option>
                {comparison.offers.map((offer) => <option key={offer.id} value={offer.id}>{offer.store}</option>)}
              </select>
            </label>
            <label className="field" htmlFor="history-store">
              Loja
              <select id="history-store" value={store} onChange={(event) => changeHistoryFilter(() => setStore(event.target.value))}>
                <option value="">Todas</option>
                {stores.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
              </select>
            </label>
            <label className="field" htmlFor="history-availability">
              Disponibilidade
              <select id="history-availability" value={availability} onChange={(event) => changeHistoryFilter(() => setAvailability(event.target.value))}>
                <option value="">Todas</option>
                <option value="available">Disponível</option>
                <option value="unavailable">Indisponível</option>
                <option value="unknown">Desconhecido</option>
              </select>
            </label>
            <label className="field" htmlFor="history-from">
              De
              <input id="history-from" type="datetime-local" value={from} onChange={(event) => changeHistoryFilter(() => setFrom(event.target.value))} />
            </label>
            <label className="field" htmlFor="history-to">
              Até
              <input id="history-to" type="datetime-local" value={to} onChange={(event) => changeHistoryFilter(() => setTo(event.target.value))} />
            </label>
          </div>
          <PriceChart history={history} />
          {historyLoading ? <p role="status">Carregando histórico…</p> : history.length === 0 ? <p>Nenhuma observação publicada.</p> : (
            <ul className="monitoring-list">
              {history.map((entry) => (
                <li key={entry.observationId}>
                  <strong>{entry.store}</strong>
                  <span className="price">{formatPrice(entry.price)}</span>
                  {entry.price && <span className="muted">{paymentLabel[entry.price.paymentCondition] ?? entry.price.paymentCondition}</span>}
                  <span className="muted">{availabilityLabel[entry.availability] ?? entry.availability}</span>
                  <time dateTime={entry.collectedAt}>{formatDate(entry.collectedAt)}</time>
                </li>
              ))}
            </ul>
          )}
          {cursor && <button type="button" className="btn" disabled={loadingMore} onClick={() => void moreHistory()}>Carregar mais</button>}
        </section>
      )}
    </section>
  )
}

function PriceChart({ history }: { history: HistoryEntry[] }) {
  const points = history
    .flatMap((entry) => entry.price
      ? [{ at: Date.parse(entry.collectedAt), cents: entry.price.amountCents }]
      : [])
    .filter((point) => !Number.isNaN(point.at))
    .sort((left, right) => left.at - right.at)

  if (points.length < 2) return null

  const width = 640
  const height = 160
  const pad = 24
  const values = points.map((point) => point.cents)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const firstAt = points[0].at
  const lastAt = points[points.length - 1].at
  const span = lastAt - firstAt
  const x = (at: number) => span === 0
    ? width / 2
    : pad + ((at - firstAt) / span) * (width - pad * 2)
  const y = (cents: number) => max === min
    ? height / 2
    : height - pad - ((cents - min) / (max - min)) * (height - pad * 2)
  const latest = points[points.length - 1]

  return (
    <div className="chart">
      <svg viewBox={`0 0 ${width} ${height}`} role="img"
        aria-label={`Histórico de preços com ${points.length} observações. Menor ${formatCents(min)}, maior ${formatCents(max)}, último ${formatCents(latest.cents)}.`}>
        <line x1={pad} y1={height - pad} x2={width - pad} y2={height - pad} stroke="#e6e1ef" strokeWidth="1" />
        <polyline points={points.map((point) => `${x(point.at).toFixed(1)},${y(point.cents).toFixed(1)}`).join(' ')}
          fill="none" stroke="#c8176b" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={x(latest.at)} cy={y(latest.cents)} r="4" fill="#c8176b" />
      </svg>
      <p className="chart-summary">
        Menor {formatCents(min)} · Maior {formatCents(max)} · Último {formatCents(latest.cents)}
      </p>
    </div>
  )
}

function CatalogActions({ productId, client, expire, navigate, goTo }: {
  productId: string
  client: Keycloak
  expire: () => void
  navigate: (event: MouseEvent<HTMLAnchorElement>) => void
  goTo?: (path: string) => void
}) {
  const monitoring = useMemo(() => monitoringAPI(client, expire), [client, expire])
  const groups = useMemo(() => groupAPI(client, expire), [client, expire])
  const [available, setAvailable] = useState<InterestGroup[]>([])
  const [groupId, setGroupId] = useState('')
  const [pending, setPending] = useState<'monitor' | 'group' | ''>('')
  const [notice, setNotice] = useState('')
  const [noticeError, setNoticeError] = useState(false)

  useEffect(() => {
    const request = new AbortController()
    void groups.list(request.signal).then((loaded) => {
      if (request.signal.aborted) return
      setAvailable(loaded)
      setGroupId((current) => current || loaded[0]?.id || '')
    }, () => undefined)
    return () => request.abort()
  }, [groups])

  async function monitor() {
    if (pending) return
    setPending('monitor')
    setNotice('')
    setNoticeError(false)
    try {
      await monitoring.create(productId, new AbortController().signal)
      setNotice('Produto adicionado aos seus monitoramentos.')
    } catch (error) {
      if (error instanceof APIError && error.status === 409) {
        setNotice('Você já monitora este produto.')
      } else {
        setNoticeError(true)
        setNotice(explainError(error, 'Não foi possível monitorar este produto.'))
      }
    } finally {
      setPending('')
    }
  }

  async function saveToGroup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!groupId || pending) return
    setPending('group')
    setNotice('')
    setNoticeError(false)
    try {
      await groups.addProduct(groupId, productId, new AbortController().signal)
      setNotice('Produto salvo no grupo.')
    } catch (error) {
      if (error instanceof APIError && error.status === 409) {
        setNotice('Este produto já está no grupo.')
      } else {
        setNoticeError(true)
        setNotice(explainError(error, 'Não foi possível salvar o produto no grupo.'))
      }
    } finally {
      setPending('')
    }
  }

  return (
    <section className="panel" aria-busy={Boolean(pending)}>
      <h2>Usar este produto</h2>
      <div className="actions">
        <button type="button" className="btn" disabled={Boolean(pending)} onClick={() => void monitor()}>
          Monitorar produto
        </button>
      </div>
      {notice && (
        <p className={noticeError ? 'form-error' : 'form-success'} role={noticeError ? 'alert' : 'status'}>{notice}</p>
      )}
      <form className="stack" onSubmit={(event) => void saveToGroup(event)}>
        <label className="field" htmlFor="catalog-action-group">
          Salvar em um grupo
          {available.length === 0 ? (
            <span className="field-hint">
              Você ainda não tem grupos. <a className="linkish" href={groupsPath} onClick={navigate}>Criar um grupo</a>.
            </span>
          ) : (
            <select id="catalog-action-group" value={groupId} disabled={Boolean(pending)} onChange={(event) => setGroupId(event.target.value)}>
              {available.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
            </select>
          )}
        </label>
        <div className="actions">
          <button type="submit" className="btn ghost" disabled={Boolean(pending) || !groupId}>Salvar no grupo</button>
          <button type="button" className="btn ghost" disabled={Boolean(pending)} onClick={() => goTo?.(groupsPath)}>Ver meus grupos</button>
        </div>
      </form>
    </section>
  )
}
