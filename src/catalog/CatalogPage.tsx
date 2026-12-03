import { useEffect, useMemo, useState, type MouseEvent } from 'react'
import { catalogPath } from '../auth/guards'
import { catalogLabel, formatDate, formatPrice, isObjectId } from '../format'
import { explainError } from '../http/client'
import { catalogAPI, type CatalogProduct, type Comparison, type HistoryEntry, type ProductImage } from './api'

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

function normalizeSearch(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

function productImageSrc(image: ProductImage | null | undefined) {
  if (!image?.contentType || !image?.dataBase64) return null
  return `data:${image.contentType};base64,${image.dataBase64}`
}

export function CatalogPage({ pathname, navigate }: {
  pathname: string
  navigate: (event: MouseEvent<HTMLAnchorElement>) => void
}) {
  const id = pathname === catalogPath ? undefined : decodeURIComponent(pathname.slice(catalogPath.length + 1))
  if (id !== undefined && (!isObjectId(id) || id.includes('/'))) {
    return (
      <section>
        <header className="page-head"><h1>Catálogo</h1></header>
        <p className="panel" role="alert">Este produto não está disponível.</p>
      </section>
    )
  }
  return id === undefined
    ? <CatalogList navigate={navigate} />
    : <CatalogDetail id={id} navigate={navigate} />
}

function CatalogList({ navigate }: { navigate: (event: MouseEvent<HTMLAnchorElement>) => void }) {
  const [items, setItems] = useState<CatalogProduct[]>([])
  const [pageSize, setPageSize] = useState<number>(12)
  const [cursors, setCursors] = useState<Array<string | undefined>>([undefined])
  const [pageIndex, setPageIndex] = useState(0)
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [searchPage, setSearchPage] = useState(0)
  const [allProducts, setAllProducts] = useState<CatalogProduct[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState('')

  const trimmedQuery = search.trim()
  const searching = trimmedQuery.length > 0
  const currentCursor = cursors[pageIndex]

  useEffect(() => {
    if (searching) return
    const request = new AbortController()
    setLoading(true)
    setNotice('')
    void catalogAPI.products(request.signal, currentCursor, pageSize).then((page) => {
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
  }, [searching, currentCursor, pageSize])

  useEffect(() => {
    if (!searching || allProducts !== null) return
    const request = new AbortController()
    setLoading(true)
    setNotice('')
    void (async () => {
      try {
        const collected: CatalogProduct[] = []
        let cursor: string | undefined
        for (let pages = 0; pages < 20; pages++) {
          const page = await catalogAPI.products(request.signal, cursor, 100)
          collected.push(...page.items)
          if (!page.nextCursor) break
          cursor = page.nextCursor
        }
        if (!request.signal.aborted) {
          setAllProducts(collected)
          setLoading(false)
        }
      } catch (error) {
        if (!request.signal.aborted) {
          setNotice(explainError(error, 'Não foi possível buscar produtos no catálogo.'))
          setLoading(false)
        }
      }
    })()
    return () => request.abort()
  }, [searching, allProducts])

  const filteredProducts = useMemo(() => {
    if (!searching || !allProducts) return []
    const needle = normalizeSearch(trimmedQuery)
    return allProducts.filter((product) => {
      const haystack = normalizeSearch([
        product.title,
        product.brand,
        product.model,
        product.variant?.description,
        product.packaging?.description,
      ].filter(Boolean).join(' '))
      return haystack.includes(needle)
    })
  }, [searching, allProducts, trimmedQuery])

  const totalSearchPages = Math.max(1, Math.ceil(filteredProducts.length / pageSize))
  const safeSearchPage = Math.min(searchPage, totalSearchPages - 1)
  const visibleItems = searching
    ? filteredProducts.slice(safeSearchPage * pageSize, (safeSearchPage + 1) * pageSize)
    : items

  function changePageSize(nextSize: number) {
    setPageSize(nextSize)
    setCursors([undefined])
    setPageIndex(0)
    setNextCursor(null)
    setSearchPage(0)
  }

  function changeSearch(value: string) {
    setSearch(value)
    setSearchPage(0)
  }

  function prevPage() {
    if (searching) {
      setSearchPage((current) => Math.max(0, current - 1))
    } else if (pageIndex > 0) {
      setPageIndex((current) => current - 1)
    }
  }

  function nextPage() {
    if (searching) {
      if (safeSearchPage + 1 < totalSearchPages) setSearchPage(safeSearchPage + 1)
    } else if (nextCursor) {
      const nextIndex = pageIndex + 1
      setCursors((current) => {
        const updated = current.slice(0, nextIndex)
        updated[nextIndex] = nextCursor
        return updated
      })
      setPageIndex(nextIndex)
    }
  }

  const hasPrev = searching ? safeSearchPage > 0 : pageIndex > 0
  const hasNext = searching ? safeSearchPage + 1 < totalSearchPages : Boolean(nextCursor)
  const displayPage = searching ? safeSearchPage + 1 : pageIndex + 1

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
            placeholder="Nome, marca, modelo ou embalagem…"
            value={search}
            onChange={(event) => changeSearch(event.target.value)}
          />
        </label>
        <label className="field catalog-size" htmlFor="catalog-page-size">
          Por página
          <select id="catalog-page-size" value={pageSize} onChange={(event) => changePageSize(Number(event.target.value))}>
            {pageSizes.map((size) => <option key={size} value={size}>{size}</option>)}
          </select>
        </label>
        {searching && (
          <button type="button" className="btn ghost" onClick={() => changeSearch('')}>Limpar busca</button>
        )}
      </div>
      {notice && <p className="form-error" role="alert">{notice}</p>}
      {loading && <p role="status">{searching ? 'Buscando produtos…' : 'Carregando produtos…'}</p>}
      {!loading && visibleItems.length === 0 && !notice && (
        <p className="panel">
          {searching ? `Nenhum produto encontrado para "${trimmedQuery}".` : 'Nenhum produto publicado ainda.'}
        </p>
      )}
      {!loading && searching && filteredProducts.length > 0 && (
        <p className="muted catalog-count">{filteredProducts.length} produto(s) encontrado(s)</p>
      )}
      {visibleItems.length > 0 && (
        <ul className="catalog-grid">
          {visibleItems.map((product) => {
            const src = productImageSrc(product.image)
            const brandModel = [product.brand, product.model].filter(Boolean).join(' · ')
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
                  </div>
                </a>
              </li>
            )
          })}
        </ul>
      )}
      {(hasPrev || hasNext) && (
        <nav className="pager" aria-label="Paginação do catálogo">
          <button type="button" className="btn ghost" disabled={loading || !hasPrev} onClick={prevPage}>Anterior</button>
          <span className="pager-status">
            {searching ? `Página ${displayPage} de ${totalSearchPages}` : `Página ${displayPage}`}
          </span>
          <button type="button" className="btn" disabled={loading || !hasNext} onClick={nextPage}>Próxima</button>
        </nav>
      )}
    </section>
  )
}

function CatalogDetail({ id, navigate }: {
  id: string
  navigate: (event: MouseEvent<HTMLAnchorElement>) => void
}) {
  const [comparison, setComparison] = useState<Comparison | null>(null)
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    const request = new AbortController()
    void Promise.all([catalogAPI.compare(id, request.signal), catalogAPI.history(id, request.signal)]).then(([compared, page]) => {
      if (request.signal.aborted) return
      setComparison(compared)
      setHistory(page.items)
      setCursor(page.nextCursor ?? null)
      setLoading(false)
    }, (error) => {
      if (request.signal.aborted) return
      setNotice(explainError(error, 'Não foi possível carregar este produto.'))
      setLoading(false)
    })
    return () => request.abort()
  }, [id])

  async function moreHistory() {
    if (!cursor || loadingMore) return
    setLoadingMore(true)
    setNotice('')
    try {
      const page = await catalogAPI.history(id, new AbortController().signal, cursor)
      setHistory((current) => [...current, ...page.items])
      setCursor(page.nextCursor ?? null)
    } catch (error) {
      setNotice(explainError(error, 'Não foi possível carregar mais do histórico.'))
    } finally {
      setLoadingMore(false)
    }
  }

  const best = new Set(comparison?.bestOfferIds ?? [])
  const imageSrc = productImageSrc(comparison?.product.image)

  return (
    <section aria-busy={loading}>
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
      <p><a className="back" href={catalogPath} onClick={navigate}>Voltar ao catálogo</a></p>
      {notice && <p className="form-error" role="alert">{notice}</p>}
      {loading && <p role="status">Carregando comparação…</p>}
      {comparison && (
        <section className="panel">
          <h2>Ofertas</h2>
          {comparison.offers.length === 0 ? <p>Nenhuma oferta publicada.</p> : (
            <ul className="monitoring-list">
              {comparison.offers.map((offer) => (
                <li key={offer.id} className={best.has(offer.id) ? 'best' : undefined}>
                  <strong>{offer.store}</strong>
                  <span>{formatPrice(offer.price)}</span>
                  {offer.price && <span className="muted">{paymentLabel[offer.price.paymentCondition] ?? offer.price.paymentCondition}</span>}
                  <span className={offer.eligible ? 'status success' : 'status pending'}>
                    {offer.eligible ? 'Elegível' : 'Fora da disputa'}
                  </span>
                  <span className="muted">{availabilityLabel[offer.availability] ?? offer.availability} · {freshnessLabel[offer.freshness] ?? offer.freshness}</span>
                  <time dateTime={offer.collectedAt}>{formatDate(offer.collectedAt)}</time>
                  {best.has(offer.id) && <span className="status success">Menor preço</span>}
                  <a href={offer.url}>{offer.url}</a>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {comparison && (
        <section className="panel">
          <h2>Histórico</h2>
          {history.length === 0 ? <p>Nenhuma observação publicada.</p> : (
            <ul className="monitoring-list">
              {history.map((entry) => (
                <li key={entry.observationId}>
                  <strong>{entry.store}</strong>
                  <span>{formatPrice(entry.price)}</span>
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
