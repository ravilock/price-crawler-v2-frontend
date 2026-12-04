import { useEffect, useMemo, useState, type FormEvent, type MouseEvent } from 'react'
import type Keycloak from 'keycloak-js'
import { groupsPath } from '../auth/guards'
import { catalogAPI, type CatalogProduct } from '../catalog/api'
import { ProductSearchPicker } from '../components/ProductSearchPicker'
import { formatDate, isObjectId } from '../format'
import { APIError, explainError } from '../http/client'
import { groupAPI, type GroupDetail, type InterestGroup } from './api'

const detailPath = (id: string) => `${groupsPath}/${id}`

export function GroupsPage({ pathname, client, expire, navigate, goTo }: {
  pathname: string
  client: Keycloak
  expire: () => void
  navigate: (event: MouseEvent<HTMLAnchorElement>) => void
  goTo: (path: string) => void
}) {
  const id = pathname === groupsPath ? undefined : pathname.slice(groupsPath.length + 1)
  if (id !== undefined && (!isObjectId(id) || id.includes('/'))) {
    return (
      <section>
        <p><a className="back" href={groupsPath} onClick={navigate}>← Voltar aos grupos</a></p>
        <header className="page-head"><h1>Grupos</h1></header>
        <p className="panel" role="alert">Este grupo não está disponível.</p>
      </section>
    )
  }
  return id === undefined
    ? <GroupList client={client} expire={expire} navigate={navigate} goTo={goTo} />
    : <GroupView id={id} client={client} expire={expire} navigate={navigate} goTo={goTo} />
}

function GroupList({ client, expire, navigate, goTo }: {
  client: Keycloak
  expire: () => void
  navigate: (event: MouseEvent<HTMLAnchorElement>) => void
  goTo: (path: string) => void
}) {
  const api = useMemo(() => groupAPI(client, expire), [client, expire])
  const [groups, setGroups] = useState<InterestGroup[]>([])
  const [name, setName] = useState('')
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    const request = new AbortController()
    void api.list(request.signal).then((loaded) => {
      if (!request.signal.aborted) {
        setGroups(loaded)
        setLoading(false)
      }
    }, (error) => {
      if (!request.signal.aborted) {
        setNotice(explainError(error, 'Não foi possível carregar os grupos.'))
        setLoading(false)
      }
    })
    return () => request.abort()
  }, [api])

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed || trimmed.length > 100 || pending) return
    setPending(true)
    setNotice('')
    try {
      const created = await api.create(trimmed, new AbortController().signal)
      goTo(detailPath(created.id))
    } catch (error) {
      setNotice(explainError(error, 'Não foi possível criar o grupo.'))
      setPending(false)
    }
  }

  return (
    <section aria-busy={loading || pending}>
      <header className="page-head">
        <h1>Grupos de interesse</h1>
        <p>Listas privadas dos produtos que você acompanha.</p>
      </header>
      {notice && <p className="form-error" role="alert">{notice}</p>}
      <form className="panel stack" onSubmit={(event) => void create(event)}>
        <label className="field" htmlFor="group-name">
          Nome
          <input id="group-name" required maxLength={100} value={name} disabled={pending} onChange={(event) => setName(event.target.value)} />
        </label>
        <button className="btn" type="submit" disabled={pending || !name.trim()}>Criar grupo</button>
      </form>
      {loading && <p role="status">Carregando grupos…</p>}
      {!loading && groups.length === 0 && <p className="panel">Você ainda não tem grupos.</p>}
      {groups.length > 0 && (
        <ul className="monitoring-list panel">
          {groups.map((group) => (
            <li key={group.id}>
              <a href={detailPath(group.id)} onClick={navigate}>{group.name}</a>
              <span className="muted">{group.itemCount} produto(s)</span>
              <time dateTime={group.updatedAt}>{formatDate(group.updatedAt)}</time>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function GroupView({ id, client, expire, navigate, goTo }: {
  id: string
  client: Keycloak
  expire: () => void
  navigate: (event: MouseEvent<HTMLAnchorElement>) => void
  goTo: (path: string) => void
}) {
  const api = useMemo(() => groupAPI(client, expire), [client, expire])
  const [group, setGroup] = useState<GroupDetail | null>(null)
  const [products, setProducts] = useState<CatalogProduct[]>([])
  const [productsCursor, setProductsCursor] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [productId, setProductId] = useState('')
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [notice, setNotice] = useState('')
  const [statusMessage, setStatusMessage] = useState('')

  useEffect(() => {
    const request = new AbortController()
    void api.get(id, request.signal).then((loaded) => {
      if (request.signal.aborted) return
      setGroup(loaded)
      setName(loaded.name)
      setLoading(false)
    }, (error) => {
      if (request.signal.aborted) return
      setNotice(explainError(error, 'Não foi possível carregar o grupo.'))
      setLoading(false)
    })
    void catalogAPI.products(request.signal, { limit: 100 }).then((page) => {
      if (request.signal.aborted) return
      setProducts(page.items)
      setProductsCursor(page.nextCursor ?? null)
    }, () => undefined)
    return () => request.abort()
  }, [api, id])

  async function moreProducts() {
    if (!productsCursor || pending) return
    setPending(true)
    setNotice('')
    try {
      const page = await catalogAPI.products(new AbortController().signal, { cursor: productsCursor, limit: 100 })
      setProducts((current) => [...current, ...page.items])
      setProductsCursor(page.nextCursor ?? null)
    } catch (error) {
      setNotice(explainError(error, 'Não foi possível carregar mais produtos do catálogo.'))
    } finally {
      setPending(false)
    }
  }

  async function rename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed || trimmed.length > 100 || pending) return
    setPending(true)
    setNotice('')
    setStatusMessage('')
    try {
      setGroup(await api.rename(id, trimmed, new AbortController().signal))
      setStatusMessage('Grupo renomeado.')
    } catch (error) {
      setNotice(explainError(error, 'Não foi possível renomear o grupo.'))
    } finally {
      setPending(false)
    }
  }

  async function addProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!isObjectId(productId) || pending) {
      setNotice('Selecione um produto válido.')
      return
    }
    setPending(true)
    setNotice('')
    setStatusMessage('')
    try {
      await api.addProduct(id, productId, new AbortController().signal)
      setGroup(await api.get(id, new AbortController().signal))
      setProductId('')
      setStatusMessage('Produto adicionado ao grupo.')
    } catch (error) {
      setNotice(error instanceof APIError && error.status === 409
        ? 'Este produto já está no grupo.'
        : explainError(error, 'Não foi possível adicionar o produto.'))
    } finally {
      setPending(false)
    }
  }

  async function removeProduct(product: string) {
    if (pending) return
    setPending(true)
    setNotice('')
    setStatusMessage('')
    try {
      await api.removeProduct(id, product, new AbortController().signal)
      setGroup(await api.get(id, new AbortController().signal))
      setStatusMessage('Produto removido do grupo.')
    } catch (error) {
      setNotice(explainError(error, 'Não foi possível remover o produto.'))
    } finally {
      setPending(false)
    }
  }

  async function removeGroup() {
    if (pending) return
    setPending(true)
    setNotice('')
    try {
      await api.remove(id, new AbortController().signal)
      goTo(groupsPath)
    } catch (error) {
      setNotice(explainError(error, 'Não foi possível excluir o grupo.'))
      setPending(false)
    }
  }

  return (
    <section aria-busy={loading || pending}>
      <header className="page-head">
        <h1>{group?.name ?? 'Grupo'}</h1>
      </header>
      <p><a className="back" href={groupsPath} onClick={navigate}>Voltar aos grupos</a></p>
      {notice && <p className="form-error" role="alert">{notice}</p>}
      {statusMessage && <p className="form-success" role="status">{statusMessage}</p>}
      {loading && <p role="status">Carregando grupo…</p>}
      {group && (
        <>
          <form className="panel stack" onSubmit={(event) => void rename(event)}>
            <label className="field" htmlFor="rename-group">
              Nome
              <input id="rename-group" required maxLength={100} value={name} disabled={pending} onChange={(event) => setName(event.target.value)} />
            </label>
            <button className="btn" type="submit" disabled={pending || !name.trim()}>Renomear</button>
          </form>
          <form className="panel stack" onSubmit={(event) => void addProduct(event)}>
            <h2>Adicionar produto</h2>
            <ProductSearchPicker
              id="group-product"
              products={products}
              value={productId}
              disabled={pending}
              hasMore={Boolean(productsCursor)}
              onSelect={setProductId}
              onLoadMore={() => void moreProducts()}
            />
            <button className="btn" type="submit" disabled={pending || !isObjectId(productId)}>Adicionar</button>
          </form>
          {group.items.length === 0 ? <p className="panel">Este grupo ainda não tem produtos.</p> : (
            <ul className="monitoring-list panel">
              {group.items.map((item) => (
                <li key={item.productId}>
                  <strong>{[item.title, item.variant, item.packaging].filter(Boolean).join(' · ')}</strong>
                  <time dateTime={item.addedAt}>{formatDate(item.addedAt)}</time>
                  <button type="button" className="btn ghost" disabled={pending} onClick={() => void removeProduct(item.productId)}>Remover</button>
                </li>
              ))}
            </ul>
          )}
          {confirming ? (
            <div className="actions">
              <button type="button" className="btn danger" disabled={pending} onClick={() => void removeGroup()}>Confirmar exclusão</button>
              <button type="button" className="btn ghost" disabled={pending} onClick={() => setConfirming(false)}>Cancelar</button>
            </div>
          ) : (
            <button type="button" className="btn ghost" disabled={pending} onClick={() => setConfirming(true)}>Excluir grupo</button>
          )}
        </>
      )}
    </section>
  )
}
