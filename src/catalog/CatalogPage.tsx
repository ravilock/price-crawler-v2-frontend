import { useEffect, useState, type MouseEvent } from 'react'
import { catalogPath } from '../auth/guards'
import { catalogLabel, formatDate, formatPrice, isObjectId } from '../format'
import { explainError } from '../http/client'
import { catalogAPI, type CatalogProduct, type Comparison, type HistoryEntry } from './api'

const detailPath = (id: string) => `${catalogPath}/${encodeURIComponent(id)}`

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
  const [cursor, setCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    const request = new AbortController()
    void catalogAPI.products(request.signal).then((page) => {
      if (request.signal.aborted) return
      setItems(page.items)
      setCursor(page.nextCursor ?? null)
      setLoading(false)
    }, (error) => {
      if (request.signal.aborted) return
      setNotice(explainError(error, 'Não foi possível carregar o catálogo.'))
      setLoading(false)
    })
    return () => request.abort()
  }, [])

  async function more() {
    if (!cursor || loading) return
    setLoading(true)
    setNotice('')
    try {
      const page = await catalogAPI.products(new AbortController().signal, cursor)
      setItems((current) => [...current, ...page.items])
      setCursor(page.nextCursor ?? null)
    } catch (error) {
      setNotice(explainError(error, 'Não foi possível carregar mais produtos.'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <section aria-busy={loading}>
      <header className="page-head">
        <h1>Catálogo</h1>
        <p>Preços publicados, sem precisar entrar.</p>
      </header>
      {notice && <p className="form-error" role="alert">{notice}</p>}
      {loading && items.length === 0 && <p role="status">Carregando produtos…</p>}
      {!loading && items.length === 0 && !notice && <p className="panel">Nenhum produto publicado ainda.</p>}
      {items.length > 0 && (
        <ul className="monitoring-list panel">
          {items.map((product) => (
            <li key={product.id}>
              <a href={detailPath(product.id)} onClick={navigate}>{catalogLabel(product)}</a>
              <span className="muted">{[product.brand, product.model].filter(Boolean).join(' · ')}</span>
            </li>
          ))}
        </ul>
      )}
      {cursor && <button type="button" className="btn" disabled={loading} onClick={() => void more()}>Carregar mais</button>}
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

  return (
    <section aria-busy={loading}>
      <header className="page-head">
        <h1>{comparison ? catalogLabel(comparison.product) : 'Produto'}</h1>
        {comparison && <p>{[comparison.product.brand, comparison.product.model].filter(Boolean).join(' · ')}</p>}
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
