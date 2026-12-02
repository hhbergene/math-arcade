import './style.css'
import './styles/arcade.css'
import { isOp } from './model/node'
import { parseExpression } from './model/parser'
import { prettyPrint } from './model/prettyPrint'
import { atPath } from './engine/algebra'
import {
  actionLabels, availableExpressionActions, ExpressionSession, expressionSuggestion,
  type ExpressionAction,
} from './engine/expression'
import {
  answerIsCorrect, createChoiceTask, defaultSettings, expressionTask, fractionNames,
  generateTask, subjectNames, taskIsSolved, type AnswerMode, type Choice, type Settings,
  type Subject, type Task,
} from './modules/tasks'
import { mountEquationGame } from './ui/equationGame'
import { renderEquationRow } from './ui/equationRow'
import { renderExpression } from './ui/expressionView'
import { renderNode } from './ui/renderNode'

const app = document.querySelector<HTMLDivElement>('#app')
if (!app) throw new Error('Fant ikke app-elementet.')
app.innerHTML = `
  <div class="arcade-shell">
    <header class="arcade-header">
      <h1><button id="game-title" type="button" aria-expanded="false" aria-controls="game-menu">Math Arcade</button></h1>
      <nav id="game-menu" class="card game-menu" aria-label="Velg spill" hidden>
        <details class="game-submenu">
          <summary>Likningsspill</summary>
          <div class="answer-mode-menu" role="group" aria-label="Svarmodus for Likningsspill">
            <button type="button" data-game="equation" data-mode="manipulate">Manipuler</button>
            <button type="button" data-game="equation" data-mode="choice">Velg riktig svar</button>
          </div>
        </details>
        <details class="game-submenu">
          <summary>Algebraspill</summary>
          <div class="answer-mode-menu" role="group" aria-label="Svarmodus for Algebraspill">
            <button type="button" data-game="algebra" data-mode="manipulate">Manipuler</button>
            <button type="button" data-game="algebra" data-mode="choice">Velg riktig svar</button>
          </div>
        </details>
        <details class="game-submenu">
          <summary>Brøkspill</summary>
          <div class="answer-mode-menu" role="group" aria-label="Svarmodus for Brøkspill">
            <button type="button" data-game="fraction" data-mode="manipulate">Manipuler</button>
            <button type="button" data-game="fraction" data-mode="choice">Velg riktig svar</button>
          </div>
        </details>
        <button type="button" data-game="choice">Velg riktig svar</button>
      </nav>
    </header>
    <section id="game-settings" class="card game-settings" aria-label="Spillvalg"></section>
    <p id="arcade-status" class="message" role="status" aria-live="polite"></p>
  </div>
  <div id="equation-game" hidden></div>
  <main id="expression-game" class="app-shell" hidden></main>
`

function required<T extends HTMLElement>(selector: string): T {
  const element = app!.querySelector<T>(selector)
  if (!element) throw new Error(`Fant ikke ${selector}.`)
  return element
}
const title = required<HTMLButtonElement>('#game-title')
const menu = required<HTMLElement>('#game-menu')
const settingsPanel = required<HTMLElement>('#game-settings')
const status = required<HTMLElement>('#arcade-status')
const equationHost = required<HTMLDivElement>('#equation-game')
const workspace = required<HTMLElement>('#expression-game')

type GameSession = {
  task: Task
  settings: Settings
  engine?: ExpressionSession
  choices: Choice[]
  attempts: Set<number>
  correct: boolean
  feedback: string
  previous: GameSession[]
}

const sessions = new Map<string, GameSession>()
const subjects: readonly Subject[] = ['equation', 'algebra', 'fraction']
const choiceSubjects = new Set<Subject>(subjects)
let subject: Subject = 'equation'
let mode: AnswerMode = 'manipulate'
let choiceEntry = false
let equationController: ReturnType<typeof mountEquationGame> | undefined
let selection: number[] | undefined
let pairSelection = false
let reorder = false
let drag: { pointerId: number; path: number[]; x: number; y: number; moved: boolean } | undefined
let suppressClick = false
let extensionValue = '2'

function key(): string { return `${subject}:${mode}` }

function makeSession(settings: Settings, first = false, taskSubject = subject): GameSession {
  const choice = mode === 'choice' ? createChoiceTask(taskSubject, settings) : undefined
  const task = choice?.task ?? (first && taskSubject === 'algebra'
    ? expressionTask(parseExpression('2(x+y)-(2-x)+5y'), 'algebra', { kind: 'simplify' }, 'Forenkle uttrykket så langt som mulig.')
    : generateTask(taskSubject, settings))
  return {
    task, settings: { ...settings },
    engine: mode === 'manipulate' && taskSubject !== 'equation' ? new ExpressionSession(task.expression, task.conditions) : undefined,
    choices: choice?.choices ?? [], attempts: new Set(), correct: false, feedback: '', previous: [],
  }
}

function current(): GameSession {
  const existing = sessions.get(key())
  if (existing) return existing
  const session = makeSession(defaultSettings(), true)
  sessions.set(key(), session)
  return session
}

function showError(error: unknown): void {
  status.textContent = error instanceof Error ? error.message : 'Handlingen kunne ikke utføres.'
  status.classList.add('message-error')
}

function run(action: () => void): void {
  status.textContent = ''
  status.classList.remove('message-error')
  try {
    action()
  } catch (error) {
    showError(error)
  }
}

function closeMenu(): void {
  menu.hidden = true
  title.setAttribute('aria-expanded', 'false')
}

function cancelInteraction(): void {
  equationController?.cancelInteraction()
  drag = undefined
  document.querySelectorAll('.node-drop-target').forEach(element => element.classList.remove('node-drop-target'))
  selection = undefined
  pairSelection = false
  reorder = false
  extensionValue = '2'
}

function switchGame(nextSubject: Subject, nextMode: AnswerMode, viaChoice: boolean): void {
  // Prepare the destination before leaving the working session.
  const destinationKey = `${nextSubject}:${nextMode}`
  if (!(nextSubject === 'equation' && nextMode === 'manipulate') && !sessions.has(destinationKey)) {
    const previousSubject = subject
    const previousMode = mode
    try {
      subject = nextSubject
      mode = nextMode
      const destination = makeSession(defaultSettings(), true)
      sessions.set(destinationKey, destination)
    } finally {
      subject = previousSubject
      mode = previousMode
    }
  }
  cancelInteraction()
  subject = nextSubject
  mode = nextMode
  choiceEntry = viaChoice
  closeMenu()
  renderApp()
  title.focus()
}

title.addEventListener('click', () => {
  menu.hidden = !menu.hidden
  title.setAttribute('aria-expanded', String(!menu.hidden))
})
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    if (!menu.hidden) { closeMenu(); title.focus() }
    if (subject === 'equation' && mode === 'manipulate') equationController?.cancelInteraction()
    const dragging = drag?.moved ?? false
    drag = undefined
    suppressClick = dragging
    selection = undefined
    pairSelection = false
    reorder = false
    if (subject !== 'equation' || mode !== 'manipulate') run(renderWorkspace)
  }
})
document.addEventListener('click', event => {
  if (event.target instanceof globalThis.Node && !menu.contains(event.target) && !title.contains(event.target)) closeMenu()
})
menu.addEventListener('click', event => {
  const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('[data-game]') : null
  if (!button) return
  run(() => {
    const game = button.dataset.game
    if (game === 'choice') {
      const selectedSubject = choiceSubjects.has(subject) ? subject : subjects.find(candidate => choiceSubjects.has(candidate))
      if (!selectedSubject) throw new Error('Velg minst ett spill som skal være med.')
      switchGame(selectedSubject, 'choice', true)
    }
    else if (game === 'equation' || game === 'algebra' || game === 'fraction') {
      const selectedMode = button.dataset.mode
      if (selectedMode !== 'manipulate' && selectedMode !== 'choice') throw new Error('Velg en svarmodus.')
      switchGame(game, selectedMode, false)
    }
  })
})

function selectControl<T extends string>(
  label: string, values: readonly T[], names: Record<T, string>, selected: T, change: (value: T) => void,
): HTMLLabelElement {
  const wrapper = document.createElement('label')
  wrapper.append(label, ' ')
  const select = document.createElement('select')
  select.setAttribute('aria-label', label)
  values.forEach(value => {
    const option = document.createElement('option')
    option.value = value
    option.textContent = names[value]
    option.selected = value === selected
    select.append(option)
  })
  select.addEventListener('change', () => {
    const value = values.find(candidate => candidate === select.value)
    if (value === undefined) throw new Error('Ugyldig spillvalg.')
    run(() => change(value))
  })
  wrapper.append(select)
  return wrapper
}

function renderSettings(): void {
  settingsPanel.replaceChildren()
  settingsPanel.hidden = !choiceEntry && mode === 'manipulate' && subject !== 'fraction'
  if (choiceEntry) {
    const group = document.createElement('fieldset')
    group.className = 'choice-subjects'
    const legend = document.createElement('legend')
    legend.textContent = 'Spill som skal være med'
    group.append(legend)
    for (const candidate of subjects) {
      const label = document.createElement('label')
      const checkbox = document.createElement('input')
      checkbox.type = 'checkbox'
      checkbox.checked = choiceSubjects.has(candidate)
      checkbox.addEventListener('change', () => run(() => {
        if (!checkbox.checked && choiceSubjects.size === 1) {
          checkbox.checked = true
          throw new Error('Velg minst ett spill som skal være med.')
        }
        if (checkbox.checked) choiceSubjects.add(candidate)
        else choiceSubjects.delete(candidate)
        status.textContent = 'Spillvalgene gjelder fra neste oppgave.'
      }))
      label.append(checkbox, subjectNames[candidate])
      group.append(label)
    }
    settingsPanel.append(group)
  }
  if (subject === 'equation' && mode === 'manipulate') return
  const session = current()
  const update = (settings: Partial<Settings>): void => {
    Object.assign(current().settings, settings)
    status.textContent = 'Valgene gjelder neste oppgave. Klikk Ny oppgave for å bruke dem.'
    renderSettings()
  }
  if (subject === 'fraction') {
    settingsPanel.append(
      selectControl('Brøkvalg', ['reduce', 'extend', 'add', 'multiply', 'divide', 'mixed'], fractionNames, session.settings.fractionKind,
        value => update({ fractionKind: value })),
      selectControl('Innhold', ['numbers', 'letters'], { numbers: 'Tallbrøker', letters: 'Bokstavbrøker' },
        session.settings.symbolic ? 'letters' : 'numbers', value => update({ symbolic: value === 'letters' })),
    )
    if (session.settings.fractionKind === 'extend') {
      settingsPanel.append(selectControl('Utvidelsesmål', ['factor', 'denominator'],
        { factor: 'Oppgitt faktor', denominator: 'Oppgitt nevner' }, session.settings.extensionGoal,
        value => update({ extensionGoal: value })))
    }
  }
  if (mode === 'choice') settingsPanel.append(selectControl('Antall alternativer', ['2', '3', '4'],
    { '2': '2', '3': '3', '4': '4' }, session.settings.choiceCount === 2 ? '2' : session.settings.choiceCount === 3 ? '3' : '4',
    value => update({ choiceCount: value === '2' ? 2 : value === '3' ? 3 : 4 })))
}

function button(text: string, action: () => void, disabled = false): HTMLButtonElement {
  const result = document.createElement('button')
  result.type = 'button'
  result.className = 'tool-button'
  result.textContent = text
  result.disabled = disabled
  result.addEventListener('click', () => run(action))
  return result
}

function nextTask(): void {
  const old = current()
  const included = subjects.filter(candidate => choiceSubjects.has(candidate))
  const nextSubject = choiceEntry ? included[Math.floor(Math.random() * included.length)] : subject
  if (!nextSubject) throw new Error('Velg minst ett spill som skal være med.')
  const previous = sessions.get(`${nextSubject}:${mode}`)
  const settings = { ...(previous?.settings ?? defaultSettings()), choiceCount: old.settings.choiceCount }
  const next = makeSession(choiceEntry ? settings : old.settings, false, nextSubject)
  next.previous = previous ? [...previous.previous, { ...previous, previous: [] }] : []
  subject = nextSubject
  sessions.set(key(), next)
  selection = undefined
  pairSelection = false
  reorder = false
  extensionValue = '2'
  renderSettings()
  renderWorkspace()
}

function renderWorkspace(): void {
  if (subject === 'equation' && mode === 'manipulate') return
  const session = current()
  const { task, engine } = session
  workspace.replaceChildren()
  const prompt = document.createElement('p')
  prompt.className = 'task-prompt'
  prompt.textContent = task.prompt
  if (task.goal.kind === 'expand') {
    const target = task.goal.by === 'factor' ? task.goal.factor
      : isOp(task.goal.target, 'div') ? task.goal.target.operands[1] : task.goal.target
    prompt.append(task.goal.by === 'factor' ? ' Faktor: ' : ' Målnevner: ', renderNode(target))
  }
  workspace.append(prompt)
  if (task.conditions.length) {
    const conditions = document.createElement('p')
    conditions.className = 'domain-conditions'
    conditions.textContent = `Vilkår for hele oppgaven: ${task.conditions.map(name => `${name} ≠ 0`).join(', ')}`
    workspace.append(conditions)
  }
  const toolbar = document.createElement('section')
  toolbar.className = 'toolbar card'
  toolbar.setAttribute('aria-label', 'Oppgaveverktøy')
  toolbar.append(button('Ny oppgave', nextTask))
  toolbar.append(button('Angre', () => {
    if (engine?.history.length) engine.undo()
    else {
      const previous = session.previous[session.previous.length - 1]
      if (!previous) throw new Error('Ingen tidligere oppgave.')
      sessions.set(key(), { ...previous, previous: session.previous.slice(0, -1), settings: { ...session.settings } })
    }
    selection = undefined
    renderWorkspace()
  }, mode === 'choice' || (!engine?.history.length && !session.previous.length)))
  workspace.append(toolbar)
  const card = document.createElement('section')
  card.className = 'card expression-card'
  card.setAttribute('aria-label', 'Oppgave')
  const solved = engine ? taskIsSolved(task, engine.expression, engine.cancellations.length > 0) : session.correct
  if (solved) {
    const badge = document.createElement('p')
    badge.className = 'arcade-solved'
    badge.textContent = 'Løst!'
    card.append(badge)
  }
  if (!engine) {
    if (task.equation) card.append(renderEquationRow(task.equation))
    else {
      const question = document.createElement('div')
      question.className = 'expression-row static-expression'
      question.append(renderNode(task.expression))
      card.append(question)
    }
    const choices = document.createElement('div')
    choices.className = 'answer-choices'
    session.choices.forEach((choice, index) => {
      const option = button('', () => {
        session.attempts.add(index)
        session.correct = answerIsCorrect(task, choice.answer)
        session.feedback = choice.explanation
        renderWorkspace()
      }, session.correct)
      option.classList.add('answer-choice')
      option.setAttribute('aria-label', `Svar ${index + 1}: ${prettyPrint(choice.answer)}`)
      option.append(renderNode(choice.answer))
      if (session.attempts.has(index)) option.classList.add(answerIsCorrect(task, choice.answer) ? 'answer-correct' : 'answer-wrong')
      choices.append(option)
    })
    card.append(choices)
    const feedback = document.createElement('p')
    feedback.setAttribute('role', 'status')
    feedback.textContent = session.feedback
    card.append(feedback)
    workspace.append(card)
    return
  }
  const instructions = document.createElement('p')
  instructions.className = 'interaction-help'
  instructions.textContent = 'Velg en brikke eller et regnetegn og bruk verktøyene. Dra en faktor inn i en parentes, to like ledd sammen eller en tellerfaktor til nevneren. Esc avbryter.'
  card.append(instructions)
  const stage = document.createElement('div')
  stage.id = 'expression-stage'
  stage.append(renderExpression(engine.expression, engine.cancellations, selection))
  card.append(stage)
  const controls = document.createElement('div')
  controls.className = 'toolbar expression-controls'
  controls.append(
    button('Velg hele uttrykket', () => { selection = []; renderWorkspace() }),
    button('Velg overordnet', () => { selection = selection?.slice(0, -1) ?? []; renderWorkspace() }),
    button(pairSelection ? 'Avbryt to brikker' : 'Velg to brikker', () => {
      pairSelection = !pairSelection; reorder = false; selection = undefined; renderWorkspace()
    }),
    button(reorder ? 'Avbryt omordning' : 'Bytt plass på to brikker', () => {
      reorder = !reorder; pairSelection = reorder; selection = undefined; renderWorkspace()
    }),
  )
  const selectedNode = selection === undefined ? undefined : atPath(engine.expression, selection)
  const available = selectedNode ? availableExpressionActions(selectedNode) : []
  for (const [action, label] of Object.entries(actionLabels) as [ExpressionAction, string][]) {
    controls.append(button(label, () => {
      if (selection === undefined) throw new Error('Velg uttrykket du vil regne med.')
      engine.apply(selection, action)
      selection = undefined
      renderWorkspace()
    }, !available.includes(action)))
  }
  controls.append(button('Fullfør forkortinger', () => {
    engine.finish(); selection = undefined; renderWorkspace()
  }, !engine.cancellations.length))
  const extendLabel = document.createElement('label')
  extendLabel.textContent = 'Utvid med '
  const input = document.createElement('input')
  input.className = 'extension-input'
  input.value = extensionValue
  input.setAttribute('aria-label', 'Utvidelsesfaktor')
  input.addEventListener('input', () => { extensionValue = input.value })
  extendLabel.append(input)
  controls.append(extendLabel, button('Utvid valgt brøk', () => {
    if (selection === undefined) throw new Error('Velg en brøk først.')
    engine.extend(selection, parseExpression(extensionValue))
    selection = undefined
    renderWorkspace()
  }, !selectedNode || !isOp(selectedNode, 'div')))
  if (!solved && task.goal.kind !== 'expand' && !engine.cancellations.length) {
    const suggestion = expressionSuggestion(engine.expression)
    if (suggestion) controls.append(button(`Neste steg: ${actionLabels[suggestion.action]}`, () => {
      engine.apply(suggestion.path, suggestion.action)
      selection = undefined
      renderWorkspace()
    }))
  }
  card.append(controls)
  const state = document.createElement('p')
  state.className = 'expression-status'
  state.setAttribute('role', 'status')
  state.textContent = pairSelection ? (selection ? 'Velg den andre brikken.' : 'Velg den første brikken.') : engine.message
  card.append(state)
  const history = document.createElement('section')
  history.className = 'card expression-history'
  const historyTitle = document.createElement('h2')
  historyTitle.textContent = 'Historikk'
  const list = document.createElement('ol')
  for (const snapshot of [...engine.history, { expression: engine.expression, message: engine.message }]) {
    const entry = document.createElement('li')
    entry.textContent = `${prettyPrint(snapshot.expression)} — ${snapshot.message}`
    list.append(entry)
  }
  history.append(historyTitle, list)
  workspace.append(card, history)
}

function interactiveTarget(x: number, y: number): HTMLElement | null {
  return document.elementFromPoint(x, y)?.closest<HTMLElement>('#expression-stage [data-node-path]') ?? null
}

function readPath(element: HTMLElement): number[] {
  const path: unknown = JSON.parse(element.dataset.nodePath ?? '')
  if (!Array.isArray(path) || !path.every(index => Number.isInteger(index) && index >= 0)) throw new Error('Ugyldig brikkeadresse.')
  return path
}

function interact(engine: ExpressionSession, first: number[], second: number[], swapping: boolean): void {
  const a = atPath(engine.expression, first)
  const b = atPath(engine.expression, second)
  if (swapping) { engine.pair(first, second, true); return }
  if (isOp(b, 'add') && JSON.stringify(first.slice(0, -1)) === JSON.stringify(second.slice(0, -1))) {
    engine.distribute(first, second); return
  }
  if (isOp(a, 'add') && JSON.stringify(first.slice(0, -1)) === JSON.stringify(second.slice(0, -1))) {
    engine.distribute(second, first); return
  }
  if (JSON.stringify(first.slice(0, -1)) === JSON.stringify(second.slice(0, -1))) {
    const parent = first.length ? atPath(engine.expression, first.slice(0, -1)) : undefined
    if (parent && isOp(parent) && (parent.kind === 'add' || parent.kind === 'mul')) {
      engine.pair(first, second); return
    }
  }
  engine.cancel(first, second)
}

workspace.addEventListener('click', event => {
  if (suppressClick) { suppressClick = false; return }
  const target = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-node-path]') : null
  if (!target) return
  run(() => {
    const path = readPath(target)
    const engine = current().engine
    if (!engine) return
    if (target.classList.contains('marked-factor')) {
      engine.finish(); selection = undefined
    } else if (pairSelection && selection !== undefined && JSON.stringify(path) !== JSON.stringify(selection)) {
      interact(engine, selection, path, reorder)
      selection = undefined
      pairSelection = false
      reorder = false
    } else selection = path
    renderWorkspace()
  })
})
workspace.addEventListener('keydown', event => {
  if ((event.key === 'Enter' || event.key === ' ') && event.target instanceof HTMLElement && event.target.matches('[data-node-path]')) {
    event.preventDefault()
    event.target.click()
    workspace.querySelector<HTMLElement>('.node-selected')?.focus()
  }
})
workspace.addEventListener('pointerdown', event => {
  const target = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-node-path]') : null
  if (!target || event.button !== 0 || !current().engine) return
  drag = { pointerId: event.pointerId, path: readPath(target), x: event.clientX, y: event.clientY, moved: false }
  suppressClick = false
})
document.addEventListener('pointermove', event => {
  if (!drag || drag.pointerId !== event.pointerId) return
  if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6 && !drag.moved) return
  drag.moved = true
  event.preventDefault()
  workspace.querySelectorAll('.node-drop-target').forEach(node => node.classList.remove('node-drop-target'))
  const target = interactiveTarget(event.clientX, event.clientY)
  if (!target) return
  run(() => {
    const engine = current().engine
    if (!engine || !drag) return
    const preview = new ExpressionSession(engine.initial, engine.conditions)
    preview.expression = engine.expression
    preview.cancellations = engine.cancellations
    interact(preview, drag.path, readPath(target), event.shiftKey)
    target.classList.add('node-drop-target')
    status.textContent = preview.message
  })
}, { passive: false })
document.addEventListener('pointerup', event => {
  if (!drag || drag.pointerId !== event.pointerId) return
  const previous = drag
  drag = undefined
  if (!previous.moved) return
  suppressClick = true
  workspace.querySelectorAll('.node-drop-target').forEach(node => node.classList.remove('node-drop-target'))
  const target = interactiveTarget(event.clientX, event.clientY)
  if (!target) return
  run(() => {
    const engine = current().engine
    if (!engine) return
    interact(engine, previous.path, readPath(target), event.shiftKey)
    selection = undefined
    renderWorkspace()
  })
})
document.addEventListener('pointercancel', () => {
  drag = undefined
  workspace.querySelectorAll('.node-drop-target').forEach(node => node.classList.remove('node-drop-target'))
})

function renderApp(): void {
  title.textContent = `Math Arcade · ${choiceEntry ? 'Velg riktig svar' : subjectNames[subject]} ▾`
  menu.querySelectorAll<HTMLButtonElement>('[data-game]').forEach(button => {
    const active = choiceEntry ? button.dataset.game === 'choice'
      : button.dataset.game === subject && button.dataset.mode === mode
    if (active) button.setAttribute('aria-current', 'true')
    else button.removeAttribute('aria-current')
  })
  const equationActive = subject === 'equation' && mode === 'manipulate'
  equationHost.hidden = !equationActive
  workspace.hidden = equationActive
  if (equationActive && !equationController) equationController = mountEquationGame(equationHost)
  renderSettings()
  if (!equationActive) renderWorkspace()
}

run(renderApp)
