import { useEffect, useMemo, useState, type FormEvent, type MouseEvent } from 'react'
import type Keycloak from 'keycloak-js'
import { groupsPath } from '../auth/guards'
import { catalogAPI, type CatalogProduct } from '../catalog/api'
import { catalogLabel, formatDate, isObjectId } from '../format'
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
    void catalogAPI.products(request.signal, undefined, 100).then((page) => {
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
      const page = await catalogAPI.products(new AbortController().signal, productsCursor, 100)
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
    try {
      setGroup(await api.rename(id, trimmed, new AbortController().signal))
    } catch (error) {
      setNotice(explainError(error, 'Não foi possível renomear o grupo.'))
    } finally {
      setPending(false)
    }
  }

  async function addProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!isObjectId(productId) || pending) {
      setNotice('Informe o identificador do produto, com 24 caracteres.')
      return
    }
    setPending(true)
    setNotice('')
    try {
      await api.addProduct(id, productId, new AbortController().signal)
      setGroup(await api.get(id, new AbortController().signal))
      setProductId('')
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
    try {
      await api.removeProduct(id, product, new AbortController().signal)
      setGroup(await api.get(id, new AbortController().signal))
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
            <label className="field" htmlFor="group-product">
              Produto publicado
              <select id="group-product" value={products.some((product) => product.id === productId) ? productId : ''} disabled={pending}
                onChange={(event) => setProductId(event.target.value)}>
                <option value="">Selecione ou informe o identificador</option>
                {products.map((product) => <option key={product.id} value={product.id}>{catalogLabel(product)}</option>)}
              </select>
            </label>
            {productsCursor && (
              <button type="button" className="btn ghost" disabled={pending} onClick={() => void moreProducts()}>
                Carregar mais produtos do catálogo
              </button>
            )}
            <label className="field" htmlFor="group-product-id">
              Identificador
              <input id="group-product-id" value={productId} disabled={pending} onChange={(event) => setProductId(event.target.value.trim())} />
            </label>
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
              <button type="button" className="btn" disabled={pending} onClick={() => void removeGroup()}>Confirmar exclusão</button>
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
