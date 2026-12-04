import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { normalizeSearch } from '../format'

export type PickerProduct = {
  id: string
  title: string
  brand?: string
  model?: string
  gtin?: string
  variant?: string | { description?: string }
  packaging?: string | { description?: string }
}

function description(value: string | { description?: string } | undefined) {
  if (!value) return ''
  return typeof value === 'string' ? value : value.description ?? ''
}

export function pickerLabel(product: PickerProduct) {
  return [product.title, description(product.variant), description(product.packaging)].filter(Boolean).join(' · ')
}

function pickerMeta(product: PickerProduct) {
  return [
    product.brand,
    product.model,
    product.gtin ? `GTIN ${product.gtin}` : '',
  ].filter(Boolean).join(' · ') || product.id
}

export function ProductSearchPicker({
  id,
  products,
  value,
  disabled,
  hasMore,
  onSelect,
  onLoadMore,
  label = 'Produto',
  placeholder = 'Buscar por nome, marca, modelo ou GTIN…',
}: {
  id: string
  products: PickerProduct[]
  value: string
  disabled: boolean
  hasMore: boolean
  onSelect: (productId: string) => void
  onLoadMore: () => void
  label?: string
  placeholder?: string
}) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const selected = products.find((product) => product.id === value)
  const trimmed = query.trim()

  const matches = useMemo(() => {
    if (!trimmed) return products.slice(0, 20)
    const needle = normalizeSearch(trimmed)
    return products.filter((product) => {
      const haystack = normalizeSearch([
        product.title,
        product.brand,
        product.model,
        product.gtin,
        description(product.variant),
        description(product.packaging),
        product.id,
      ].filter(Boolean).join(' '))
      return haystack.includes(needle)
    }).slice(0, 20)
  }, [products, trimmed])

  useEffect(() => {
    setActiveIndex(0)
  }, [trimmed, products.length])

  const listId = `${id}-results`
  const optionId = (index: number) => `${id}-option-${index}`
  const showResults = open && !selected

  function choose(product: PickerProduct) {
    onSelect(product.id)
    setQuery('')
    setOpen(false)
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setOpen(true)
      setActiveIndex((current) => Math.min(current + 1, Math.max(matches.length - 1, 0)))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((current) => Math.max(current - 1, 0))
    } else if (event.key === 'Enter') {
      if (showResults && matches[activeIndex]) {
        event.preventDefault()
        choose(matches[activeIndex])
      }
    } else if (event.key === 'Escape') {
      setOpen(false)
    }
  }

  return (
    <div className="picker">
      <label className="field" htmlFor={id}>
        {label}
        <input
          id={id}
          ref={inputRef}
          type="search"
          role="combobox"
          aria-expanded={showResults}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showResults && matches[activeIndex] ? optionId(activeIndex) : undefined}
          placeholder={placeholder}
          autoComplete="off"
          value={query}
          disabled={disabled}
          onFocus={() => setOpen(true)}
          onChange={(event) => { setQuery(event.target.value); setOpen(true) }}
          onKeyDown={onKeyDown}
        />
      </label>
      {selected ? (
        <div className="picker-selected">
          <div className="picker-selected-info">
            <strong>{pickerLabel(selected)}</strong>
            <span className="muted">{pickerMeta(selected)}</span>
          </div>
          <button type="button" className="btn ghost" disabled={disabled} onClick={() => { onSelect(''); setQuery(''); setOpen(true); inputRef.current?.focus() }}>
            Trocar
          </button>
        </div>
      ) : (
        <>
          {showResults && (
            matches.length === 0 ? (
              <p className="muted">
                {products.length === 0 ? 'Nenhum produto cadastrado.' : `Nenhum produto encontrado para "${trimmed}".`}
              </p>
            ) : (
              <ul className="picker-results" id={listId} role="listbox" aria-label="Produtos encontrados">
                {matches.map((product, index) => (
                  <li key={product.id} role="presentation">
                    <button
                      type="button"
                      role="option"
                      id={optionId(index)}
                      aria-selected={index === activeIndex}
                      className="picker-option"
                      disabled={disabled}
                      tabIndex={-1}
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => choose(product)}
                    >
                      <strong>{pickerLabel(product)}</strong>
                      <span>{pickerMeta(product)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          )}
          {!showResults && !selected && (
            <p className="muted">Digite para buscar ou toque no campo para ver os primeiros produtos.</p>
          )}
          {showResults && hasMore && (
            <button type="button" className="btn ghost" disabled={disabled} onClick={onLoadMore}>
              Carregar mais produtos
            </button>
          )}
        </>
      )}
    </div>
  )
}
