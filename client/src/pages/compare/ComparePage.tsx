import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { Heart, Plus, Scale, SlidersHorizontal, Users, X } from 'lucide-react'
import { apiClient } from '../../api/client'
import { useAuthStore } from '../../store/authStore'
import Navbar from '../../components/Layout/Navbar'
import './compare.css'

type Option = {
  id: string; title: string; country: string; airport: string; route: string; attractions: string
  costs: (number | null)[]; notes: string; source: string; start: string; end: string
  references?: { label: string; url: string }[]
  suggestedDates?: string
}
type Plan = {
  title: string; origin: string; start: string; end: string; budget: number
  rate: number; buffer: number; nights: number; options: Option[]
}
type Board = {
  id: string; owner: number; version: number; data: Plan; trip: number | null; chosen: string | null
  members: { user: number; name: string }[]
  votes: { user: number; optionId: string; favorite: number; comment: string }[]
}
const labels = ['Vuelos para dos', 'Alojamiento o cabina', 'Comida y transporte', 'Actividades y propinas', 'Trámites y seguro']
const money = (amount: number | null, unit = 'USD') => amount === null ? 'Por cotizar' :
  unit + ' ' + amount.toLocaleString('es-CL', { maximumFractionDigits: unit === 'USD' ? 2 : 0 })

function calculate(option: Option, plan: Plan) {
  const base = option.costs.includes(null) ? null : option.costs.reduce<number>((sum, amount) => sum + (amount ?? 0), 0)
  const total = base === null ? null : Math.round(base * (100 + plan.buffer)) / 100
  const margin = total === null ? null : Math.round((plan.budget - total) * 100) / 100
  const otherCosts = option.costs.slice(1)
  const flightLimit = otherCosts.includes(null) ? null :
    Math.max(0, Math.floor(plan.budget * 10000 / (100 + plan.buffer) -
      otherCosts.reduce<number>((sum, value) => sum + Math.round((value ?? 0) * 100), 0)) / 100)
  return { base, total, margin, flightLimit }
}

function Sources({ option }: { option: Option }) {
  const links = option.references ?? []
  return <div className="compare-actions">
    {option.source.startsWith('https://') && <a href={option.source} target="_blank" rel="noreferrer">Fuente principal</a>}
    {links.map(link => <a key={link.url} href={link.url} target="_blank" rel="noreferrer">{link.label}</a>)}
  </div>
}

function blankOption(): Option {
  return { id: crypto.randomUUID(), title: '', country: '', airport: '', route: '', attractions: '',
    costs: Array(5).fill(null), source: '', notes: '', start: '', end: '' }
}

export default function ComparePage() {
  const details = useRef<HTMLDialogElement>(null)
  const user = useAuthStore(state => state.user)
  const [boards, setBoards] = useState<{ id: string; title: string }[]>([])
  const [sampleTitle, setSampleTitle] = useState<string>()
  const [board, setBoard] = useState<Board>()
  const [selected, select] = useState<string[]>([])
  const [view, setView] = useState<'all' | 'favorites' | 'comparison'>('all')
  const [editing, edit] = useState<Option>()
  const [settings, configure] = useState<Plan>()
  const [error, fail] = useState('')
  const [busy, setBusy] = useState(false)
  const [code, setCode] = useState('')
  const [ready, setReady] = useState(false)
  const owner = board?.owner === user?.id
  const plan = board?.data
  const canEdit = owner && !board?.chosen

  async function run(action: () => Promise<void>) {
    setBusy(true)
    fail('')
    try { await action() }
    catch (err) {
      const status = (err as { response?: { status: number } }).response?.status
      fail(status === 409 ? 'La comparación cambió. Recarga la página antes de seguir.' :
        status === 404 ? 'El código venció, ya se usó o no tienes acceso.' :
        status === 400 ? 'Revisa los montos, el nombre y las fechas dentro de la ventana del viaje.' :
        'No se pudo completar la operación. Revisa la conexión y los permisos de tu cuenta.')
    } finally { setBusy(false) }
  }

  async function open(id?: string) {
    const { boards: list, sample } = (await apiClient.get('/compare')).data
    setSampleTitle(sample)
    setBoards(list)
    const target = id || list[0]?.id
    setBoard(target ? (await apiClient.get('/compare/' + target)).data : undefined)
    select([])
    setView('all')
    edit(undefined)
    configure(undefined)
    setCode('')
    setReady(true)
  }

  useEffect(() => { void run(() => open()) }, [])

  function add(sample: boolean) {
    const title = sample ? sampleTitle : window.prompt('Nombre de la comparación')
    if (title?.trim()) void run(async () => {
      const { data } = await apiClient.post('/compare', { title, sample })
      await open(data.id)
    })
  }

  function save(data: Plan) {
    if (!board) return
    void run(async () => {
      const result = await apiClient.put('/compare/' + board.id, { data, version: board.version })
      setBoard(result.data)
      edit(undefined)
      configure(undefined)
    })
  }

  function vote(optionId: string, favorite: boolean, comment: string) {
    void run(async () => {
      const result = await apiClient.post('/compare/' + board?.id + '/vote', { optionId, favorite, comment })
      setBoard(result.data)
    })
  }

  function toggle(id: string) {
    if (selected.includes(id)) select(selected.filter(key => key !== id))
    else if (selected.length < 4) select([...selected, id])
    else fail('Selecciona hasta cuatro alternativas.')
  }

  function convert(item: Option) {
    if (!board || !plan) return
    const dates = item.start ? item.start + ' al ' + item.end : (plan.nights + 1) + ' días sin fechas'
    if (!window.confirm('Crear «' + item.title + '» en Mis viajes (' + dates + ') y cerrar esta comparación. ¿Continuar?')) return
    void run(async () => {
      const result = await apiClient.post('/compare/' + board.id + '/convert', { optionId: item.id, version: board.version })
      setBoard(result.data)
    })
  }

  const visible = plan?.options.filter(o => view !== 'favorites' || board?.votes.some(v => v.optionId === o.id && v.favorite)) ?? []
  const chosen = plan?.options.filter(o => selected.includes(o.id)) ?? []
  return <>
    <Navbar />
    <main className="compare-page">
      <div className="compare-inner">
        {ready && !board && (
          <div className="compare-actions">
            <button disabled={busy} onClick={() => add(false)}><Plus size={16} /> Nueva comparación</button>
            <button disabled={busy} onClick={() => {
              const code = window.prompt('Código de invitación')
              if (code) void run(async () => open((await apiClient.post('/compare/join', { code: code.trim() })).data.id))
            }}>Unirme</button>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        {!ready && !error && <p>Cargando alternativas…</p>}
        {ready && sampleTitle &&
          <button className="primary" disabled={busy} onClick={() => add(true)}>Cargar {sampleTitle}</button>}
        {plan && board && <>
          <header className="compare-nav">
            <select aria-label="Comparación activa" value={board.id} disabled={busy} onChange={e => void run(() => open(e.target.value))}>
              {boards.map(b => <option key={b.id} value={b.id}>{b.title}</option>)}
            </select>
            <button aria-pressed={view === 'all'} onClick={() => setView('all')}>Alternativas ({plan.options.length})</button>
            <button aria-pressed={view === 'favorites'} onClick={() => setView('favorites')}>Favoritos</button>
            <button className="primary" disabled={selected.length < 2} onClick={() => setView('comparison')}><Scale size={16} /> Comparar {selected.length}/4</button>
            <button className="compare-details" aria-label="Detalles y ajustes" title="Detalles y ajustes" onClick={() => details.current?.showModal()}>
              <SlidersHorizontal size={17} />
            </button>
          </header>
          <dialog ref={details} aria-labelledby="compare-details-title" onClose={() => setCode('')}>
            <div className="compare-line">
              <h2 id="compare-details-title">{plan.title}</h2>
              <button aria-label="Cerrar" onClick={() => details.current?.close()}><X size={17} /></button>
            </div>
            <p>{plan.origin} · 2 personas · {plan.nights} noches {plan.start && ' · ' + plan.start + ' al ' + plan.end}</p>
            <div className="compare-summary">
              <span>Tope <strong>{money(plan.budget)}</strong></span>
              <span>Imprevistos <strong>{plan.buffer} %</strong></span>
              <span>1 USD <strong>{money(plan.rate, 'CLP')}</strong></span>
              <span>Dentro del tope <strong>{plan.options.filter(o => (calculate(o, plan).margin ?? -1) >= 0).length} de {plan.options.length}</strong></span>
            </div>
            <p>Participantes · {board.members.map(m => m.name).join(' y ')}</p>
            <div className="compare-actions">
              {canEdit && <button onClick={() => { details.current?.close(); configure(plan) }}>Ajustar presupuesto</button>}
              {canEdit && <button onClick={() => { details.current?.close(); edit(blankOption()) }}><Plus size={16} /> Agregar ruta</button>}
              {owner && <button disabled={busy} onClick={() => void run(async () => setCode((await apiClient.post('/compare/' + board.id + '/invite')).data.code))}>
                <Users size={16} /> Invitar
              </button>}
              <button disabled={busy} onClick={() => void run(async () => setBoard((await apiClient.get('/compare/' + board.id)).data))}>Actualizar</button>
              <button disabled={busy} onClick={() => { details.current?.close(); add(false) }}>Nueva comparación</button>
              <button disabled={busy} onClick={() => {
                details.current?.close()
                const invite = window.prompt('Código de invitación')
                if (invite) void run(async () => open((await apiClient.post('/compare/join', { code: invite.trim() })).data.id))
              }}>Unirme</button>
            </div>
            {code && <p>Comparte el código. Válido por 24 horas y un solo uso. <input readOnly value={code} onClick={e => e.currentTarget.select()} /></p>}
            {error && <p role="alert">{error}</p>}
          </dialog>
          {board.chosen && <p>Elegida · {plan.options.find(o => o.id === board.chosen)?.title}
            {board.trip ? <> · <Link to={'/trips/' + board.trip}>Abrir viaje</Link> · Comparte el viaje desde sus ajustes.</> : ' · Revisa Mis viajes antes de volver a crear la salida.'}
          </p>}
          {view === 'comparison' ? <div className="compare-table">
            <table><thead><tr><th>Por dos personas</th>{chosen.map(o => <th key={o.id}>{o.title}</th>)}</tr></thead>
              <tbody>{[...labels, 'Subtotal', 'Imprevistos', 'Total USD', 'Total CLP', 'Margen', 'Ruta', 'Fechas', 'Atractivos', 'Notas', 'Preferencias', 'Tope de vuelos con equipaje', 'Fuentes'].map((label, index) =>
                <tr key={label}><th>{label}</th>{chosen.map(o => {
                  const { base, total, margin, flightLimit } = calculate(o, plan)
                  const values = [...o.costs.map(c => money(c)), money(base), money(base === null || total === null ? null : total - base),
                    money(total), money(total === null ? null : total * plan.rate, 'CLP'), money(margin), o.route,
                    o.start ? o.start + ' al ' + o.end : o.suggestedDates || 'Por definir', o.attractions, o.notes,
                    board.votes.filter(v => v.optionId === o.id && v.favorite).map(v => board.members.find(m => m.user === v.user)?.name).join(', '),
                    money(flightLimit), <Sources option={o} />]
                  return <td key={o.id}>{values[index] || 'Sin datos'}</td>
                })}</tr>)}
                {canEdit && <tr><th>Elegir ruta</th>{chosen.map(o => <td key={o.id}><button disabled={busy} onClick={() => convert(o)}>Crear viaje</button></td>)}</tr>}
              </tbody>
            </table>
          </div> : <div className="compare-grid">
            {visible.map((o, index) => {
              const { total, margin, flightLimit } = calculate(o, plan)
              const votes = board.votes.filter(v => v.optionId === o.id)
              const mine = votes.find(v => v.user === user?.id)
              return <article key={o.id} className={selected.includes(o.id) ? 'selected' : ''}>
                <div className="compare-cover" style={{ backgroundPosition: (index % 3) * 50 + '% center' }}>
                  <span>{o.country} · {plan.origin} → {o.airport}</span>
                  <button disabled={busy || !!board.chosen} aria-label={'Favorito ' + o.title} aria-pressed={!!mine?.favorite}
                    onClick={() => vote(o.id, !mine?.favorite, mine?.comment ?? '')}><Heart size={19} fill={mine?.favorite ? 'currentColor' : 'none'} /></button>
                </div>
                <div className="compare-card">
                  <h2>{o.title}</h2>
                  <span>{o.start ? o.start + ' al ' + o.end : o.suggestedDates || 'Fechas por definir'} · Estimación para dos</span>
                  <strong>{money(total)}</strong>
                  <span>{money(total === null ? null : total * plan.rate, 'CLP')}</span>
                  {margin !== null && <span className={margin < 0 ? 'over' : 'under'}>{margin < 0 ? 'Exceso' : 'Margen'} {money(Math.abs(margin))}</span>}
                  <details><summary>Ruta y costos</summary>
                    <p>{o.route}</p><p>{o.attractions}</p>
                    {labels.map((label, i) => <div className="compare-line" key={label}>{label}<b>{money(o.costs[i])}</b></div>)}
                    <p>Máximo para vuelos con equipaje, manteniendo los demás gastos {money(flightLimit)}</p>
                    <p>{o.notes}</p>
                    <Sources option={o} />
                  </details>
                  {votes.filter(v => v.comment || v.favorite).map(v => <span key={v.user}>{v.favorite ? '♥ ' : ''}{board.members.find(m => m.user === v.user)?.name} {v.comment}</span>)}
                  <div className="compare-actions">
                    <button aria-pressed={selected.includes(o.id)} onClick={() => toggle(o.id)}>{selected.includes(o.id) ? 'Quitar' : 'Comparar'}</button>
                    {canEdit && <button onClick={() => edit(o)}>Editar</button>}
                    {canEdit && <button onClick={() => edit({ ...o, id: crypto.randomUUID(), title: o.title + ' (variante)' })}>Duplicar</button>}
                    {!board.chosen && <button disabled={busy} onClick={() => {
                      const comment = window.prompt('Comentario para tus compañeros', mine?.comment ?? '')
                      if (comment !== null) vote(o.id, !!mine?.favorite, comment)
                    }}>Comentar</button>}
                  </div>
                </div>
              </article>
            })}
          </div>}
          {editing && <dialog open><form onSubmit={e => {
            e.preventDefault()
            const options = plan.options.some(o => o.id === editing.id) ? plan.options.map(o => o.id === editing.id ? editing : o) : [...plan.options, editing]
            save({ ...plan, options })
          }}>
            <h2>Alternativa de viaje</h2>
            {(['title','country','airport','route','attractions','notes','source','start','end'] as const).map((field, i) =>
              <label key={field}>{['Nombre','País','Aeropuerto','Recorrido','Atractivos','Condiciones y equipaje','Fuente','Salida','Llegada a Chile'][i]}
                <input required={field === 'title'} type={i >= 7 ? 'date' : field === 'source' ? 'url' : 'text'} value={editing[field]}
                  onChange={e => edit({ ...editing, [field]: e.target.value })} />
              </label>)}
            {labels.map((label, i) => <label key={label}>{label} (USD)
              <input type="number" min="0" step="0.01" value={editing.costs[i] ?? ''} placeholder="Por cotizar" onChange={e => {
                const costs = [...editing.costs]
                costs[i] = e.target.value === '' ? null : Number(e.target.value)
                edit({ ...editing, costs })
              }} />
            </label>)}
            {error && <p role="alert">{error}</p>}
            <div className="compare-actions"><button type="button" onClick={() => edit(undefined)}>Cancelar</button><button disabled={busy} className="primary">Guardar</button></div>
          </form></dialog>}
          {settings && <dialog open><form onSubmit={e => { e.preventDefault(); save(settings) }}>
            <h2>Parámetros del viaje</h2>
            {(['title','origin','start','end','nights','budget','buffer','rate'] as const).map((field, i) =>
              <label key={field}>{['Nombre','Origen','Desde','Hasta','Noches','Tope USD','Imprevistos (%)','CLP por USD'][i]}
                <input type={i < 2 ? 'text' : i < 4 ? 'date' : 'number'} step="any" required={i !== 2 && i !== 3}
                  value={settings[field]} onChange={e => configure({ ...settings, [field]: i < 4 ? e.target.value : Number(e.target.value) })} />
              </label>)}
            {error && <p role="alert">{error}</p>}
            <div className="compare-actions"><button type="button" onClick={() => configure(undefined)}>Cancelar</button><button disabled={busy} className="primary">Guardar</button></div>
          </form></dialog>}
        </>}
      </div>
    </main>
  </>
}
