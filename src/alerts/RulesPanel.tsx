import { useEffect, useMemo, useState, type FormEvent } from 'react'
import type Keycloak from 'keycloak-js'
import { centsFromReais, formatCents, formatDate } from '../format'
import { explainError } from '../http/client'
import { alertAPI, type Rule } from './api'

const typeLabel: Record<string, string> = {
  target_price: 'Preço alvo',
  any_drop: 'Qualquer queda',
}

export function RulesPanel({ client, expire, monitoringId }: {
  client: Keycloak
  expire: () => void
  monitoringId: string
}) {
  const api = useMemo(() => alertAPI(client, expire), [client, expire])
  const [rules, setRules] = useState<Rule[]>([])
  const [selected, setSelected] = useState<Rule | null>(null)
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState('')
  const [statusMessage, setStatusMessage] = useState('')
  const [confirmingId, setConfirmingId] = useState('')
  const [type, setType] = useState<'target_price' | 'any_drop'>('target_price')
  const [price, setPrice] = useState('')

  useEffect(() => {
    const request = new AbortController()
    void api.rules(monitoringId, request.signal).then((loaded) => {
      if (!request.signal.aborted) {
        setRules(loaded)
        setLoading(false)
      }
    }, (error) => {
      if (!request.signal.aborted) {
        setNotice(explainError(error, 'Não foi possível carregar as regras.'))
        setLoading(false)
      }
    })
    return () => request.abort()
  }, [api, monitoringId])

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const body = type === 'any_drop'
      ? { type: 'any_drop' as const }
      : { type: 'target_price' as const, targetPriceCents: centsFromReais(price) ?? 0 }
    if (body.type === 'target_price' && body.targetPriceCents < 1) {
      setNotice('Informe um preço alvo maior que zero. Exemplo: 19,90.')
      return
    }
    setPending(true)
    setNotice('')
    setStatusMessage('')
    try {
      const created = await api.createRule(monitoringId, body, new AbortController().signal)
      setRules((current) => [created, ...current])
      setPrice('')
      setStatusMessage('Regra criada.')
    } catch (error) {
      setNotice(explainError(error, 'Não foi possível criar a regra.'))
    } finally {
      setPending(false)
    }
  }

  async function inspect(ruleId: string) {
    if (pending) return
    if (selected?.id === ruleId) {
      setSelected(null)
      return
    }
    setPending(true)
    setNotice('')
    try {
      const detail = await api.rule(monitoringId, ruleId, new AbortController().signal)
      setSelected(detail)
      setRules((current) => current.map((item) => item.id === detail.id ? detail : item))
    } catch (error) {
      setNotice(explainError(error, 'Não foi possível carregar os detalhes da regra.'))
    } finally {
      setPending(false)
    }
  }

  async function remove(rule: Rule) {
    if (pending) return
    setPending(true)
    setNotice('')
    setStatusMessage('')
    try {
      await api.deleteRule(monitoringId, rule.id, new AbortController().signal)
      setRules((current) => current.filter((item) => item.id !== rule.id))
      if (selected?.id === rule.id) setSelected(null)
      setConfirmingId('')
      setStatusMessage('Regra excluída.')
    } catch (error) {
      setNotice(explainError(error, 'Não foi possível excluir a regra.'))
    } finally {
      setPending(false)
    }
  }

  return (
    <section className="panel" aria-busy={loading || pending}>
      <h3>Regras de alerta</h3>
      <p className="muted">Uma regra de preço alvo avisa quando o menor preço elegível chega nesse valor. Qualquer queda avisa quando o preço baixa.</p>
      {notice && <p className="form-error" role="alert">{notice}</p>}
      {statusMessage && <p className="form-success" role="status">{statusMessage}</p>}
      {loading && <p role="status">Carregando regras…</p>}
      <form className="stack" onSubmit={(event) => void create(event)}>
        <label className="field" htmlFor="rule-type">
          Tipo
          <select id="rule-type" value={type} disabled={pending} onChange={(event) => setType(event.target.value as 'target_price' | 'any_drop')}>
            <option value="target_price">Preço alvo</option>
            <option value="any_drop">Qualquer queda</option>
          </select>
        </label>
        {type === 'target_price' && (
          <label className="field" htmlFor="rule-price">
            Preço alvo
            <input id="rule-price" inputMode="decimal" placeholder="19,90" required value={price} disabled={pending} onChange={(event) => setPrice(event.target.value)} />
          </label>
        )}
        <button className="btn" type="submit" disabled={pending}>Criar regra</button>
      </form>
      {!loading && rules.length === 0 && <p>Nenhuma regra neste monitoramento.</p>}
      {rules.length > 0 && (
        <ul className="monitoring-list">
          {rules.map((rule) => (
            <li key={rule.id}>
              <strong>{typeLabel[rule.type] ?? rule.type}</strong>
              {rule.targetPriceCents != null && <span>{formatCents(rule.targetPriceCents)}</span>}
              <span className={rule.armed ? 'status success' : 'status pending'}>{rule.armed ? 'Armada' : 'Aguardando'}</span>
              {rule.referencePriceCents != null && <span className="muted">Referência {formatCents(rule.referencePriceCents)}</span>}
              {rule.lastNotifiedAt && <time dateTime={rule.lastNotifiedAt}>Último aviso {formatDate(rule.lastNotifiedAt)}</time>}
              <button type="button" className="btn ghost" disabled={pending} onClick={() => void inspect(rule.id)}>
                {selected?.id === rule.id ? 'Fechar' : 'Detalhes'}
              </button>
              {confirmingId === rule.id ? (
                <>
                  <button type="button" className="btn danger" disabled={pending} onClick={() => void remove(rule)}>Confirmar exclusão</button>
                  <button type="button" className="btn ghost" disabled={pending} onClick={() => setConfirmingId('')}>Cancelar</button>
                </>
              ) : (
                <button type="button" className="btn ghost" disabled={pending} onClick={() => setConfirmingId(rule.id)}>Excluir</button>
              )}
            </li>
          ))}
        </ul>
      )}
      {selected && (
        <div className="panel">
          <h4>Detalhes da regra</h4>
          <dl className="facts">
            <dt>Identificador</dt><dd>{selected.id}</dd>
            <dt>Tipo</dt><dd>{typeLabel[selected.type] ?? selected.type}</dd>
            <dt>Situação</dt><dd>{selected.armed ? 'Armada' : 'Aguardando'}</dd>
            {selected.targetPriceCents != null && <><dt>Preço alvo</dt><dd>{formatCents(selected.targetPriceCents)}</dd></>}
            {selected.referencePriceCents != null && <><dt>Preço de referência</dt><dd>{formatCents(selected.referencePriceCents)}</dd></>}
            {selected.referenceAt && <><dt>Referência em</dt><dd>{formatDate(selected.referenceAt)}</dd></>}
            {selected.lastNotifiedAt && <><dt>Último aviso</dt><dd>{formatDate(selected.lastNotifiedAt)}</dd></>}
            <dt>Período iniciado em</dt><dd>{formatDate(selected.periodStartedAt)}</dd>
            <dt>Criada em</dt><dd>{formatDate(selected.createdAt)}</dd>
            <dt>Atualizada em</dt><dd>{formatDate(selected.updatedAt)}</dd>
          </dl>
        </div>
      )}
    </section>
  )
}
