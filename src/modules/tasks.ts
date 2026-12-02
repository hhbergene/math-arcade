import { createRandomEquation } from '../model/equation'
import { cloneNode, isOp, num, op, type EquationSnapshot, type Node } from '../model/node'
import { parseExpression } from '../model/parser'
import { canonical, domainConditions, equivalent, isSimplified, normalForm, shapeKey, sum } from '../engine/algebra'

export type Subject = 'equation' | 'algebra' | 'fraction'
export type AnswerMode = 'manipulate' | 'choice'
export type FractionKind = 'reduce' | 'extend' | 'add' | 'multiply' | 'divide' | 'mixed'
export type Settings = {
  fractionKind: FractionKind
  symbolic: boolean
  extensionGoal: 'factor' | 'denominator'
  choiceCount: 2 | 3 | 4
}
export type Goal =
  | { kind: 'simplify' }
  | { kind: 'fraction' }
  | { kind: 'expand'; target: Node; factor: Node; by: 'factor' | 'denominator' }
  | { kind: 'solve' }
export type Task = {
  subject: Subject
  expression: Node
  equation?: EquationSnapshot
  goal: Goal
  expected: Node
  conditions: string[]
  prompt: string
}
export type Choice = { answer: Node; explanation: string }

export const subjectNames: Record<Subject, string> = {
  equation: 'Likningsspill', algebra: 'Algebraspill', fraction: 'Brøkspill',
}
export const fractionNames: Record<FractionKind, string> = {
  reduce: 'Forkorte', extend: 'Utvide', add: 'Summere',
  multiply: 'Multiplikasjon', divide: 'Divisjon', mixed: 'Blanding',
}
export const defaultSettings = (): Settings => ({
  fractionKind: 'reduce', symbolic: false, extensionGoal: 'factor', choiceCount: 4,
})

function integer(random: () => number, minimum: number, maximum: number): number {
  const sample = random()
  if (!Number.isFinite(sample) || sample < 0 || sample >= 1) throw new Error('Ugyldig tilfeldig tall.')
  return minimum + Math.floor(sample * (maximum - minimum + 1))
}

export function expressionTask(expression: Node, subject: 'algebra' | 'fraction', goal: Goal, prompt: string): Task {
  const expected = goal.kind === 'expand' ? cloneNode(goal.target) : canonical(expression, subject === 'fraction')
  const conditions = [...new Set([...domainConditions(expression), ...domainConditions(expected)])].sort()
  return { subject, expression, expected, goal, prompt, conditions }
}

export function generateTask(subject: Subject, settings: Settings, random: () => number = Math.random): Task {
  if (subject === 'equation') {
    const equation = createRandomEquation(random)
    if (equation.solution === undefined) throw new Error('Likningen mangler fasit.')
    return {
      subject, expression: equation.left, equation, goal: { kind: 'solve' },
      expected: num(equation.solution), conditions: [], prompt: 'Finn verdien av x.',
    }
  }
  const a = integer(random, 2, 5)
  const b = integer(random, 2, 6)
  const c = integer(random, 2, 5)
  if (subject === 'algebra') {
    const templates = [
      `${a}(x+y)-(${b}-x)+${c}y`,
      `${a}x*y+${b}y*x-x*y`,
      `${a}x*(x+${b}y)-x^2+${c}x*y`,
      `(${a}x^2*y+${a * b}x*y^2)/(${a}x*y)+${c}x`,
      `(x+y)^2-${b}x*y`,
    ]
    return expressionTask(parseExpression(templates[integer(random, 0, templates.length - 1)]),
      subject, { kind: 'simplify' }, 'Forenkle uttrykket så langt som mulig.')
  }
  const symbolic = settings.symbolic
  const x = symbolic ? 'x' : ''
  const y = symbolic ? 'y' : ''
  const left = `(${a}${x})/(${b}${y})`
  const right = `(${c}${y})/(${a}${x})`
  if (settings.fractionKind === 'reduce') {
    return expressionTask(parseExpression(symbolic
      ? `(${a * b}x^2*y)/(${a * c}x*y^2)` : `${a * b}/${a * c}`),
    subject, { kind: 'fraction' }, 'Forkort brøken så langt som mulig.')
  }
  if (settings.fractionKind === 'extend') {
    const expression = parseExpression(symbolic ? `${a}x/(${b}y)` : `${a}/${b}`)
    if (!isOp(expression, 'div')) throw new Error('Utvidelsesoppgaven må være en brøk.')
    const factor = parseExpression(symbolic ? `${c}y` : `${c}`)
    const target = op('div', expression.operands.map(part => canonical(op('mul', [part, factor]))))
    return expressionTask(expression, subject,
      { kind: 'expand', factor, target, by: settings.extensionGoal }, 'Utvid brøken til den oppgitte formen.')
  }
  const source = settings.fractionKind === 'add' ? `${left}+${right}`
    : settings.fractionKind === 'multiply' ? `(${left})*(${right})`
    : settings.fractionKind === 'divide' ? `(${left})/(${right})`
    : `(${left})+(${right})*(${left})`
  return expressionTask(parseExpression(source), subject, { kind: 'fraction' },
    settings.fractionKind === 'mixed' ? 'Regn ut. Husk regnerekkefølgen.' : 'Regn ut og forkort svaret.')
}

export function answerIsCorrect(task: Task, answer: Node): boolean {
  if (task.goal.kind === 'expand') {
    const target = task.goal.target
    if (!isOp(answer, 'div') || !isOp(target, 'div') || answer.operands.length !== 2) return false
    return answer.operands.every((part, i) =>
      equivalent(part, target.operands[i]) &&
      isSimplified(part))
  }
  if (!equivalent(answer, task.expected)) return false
  return isSimplified(answer, task.goal.kind === 'fraction')
}

export function taskIsSolved(task: Task, expression: Node, pendingCancellations = false): boolean {
  return !pendingCancellations && answerIsCorrect(task, expression)
}

function semanticKey(node: Node): string {
  return [...normalForm(node)].sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}:${value.n}/${value.d}`).join(';')
}

function shuffle<T>(values: T[], random: () => number): T[] {
  const result = [...values]
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = integer(random, 0, i)
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

export function generateChoices(task: Task, count: 2 | 3 | 4, random: () => number = Math.random): Choice[] {
  const candidates: Choice[] = []
  const expected = cloneNode(task.expected)
  const add = (answer: Node, explanation: string): void => { candidates.push({ answer, explanation }) }
  if (task.goal.kind === 'expand' && isOp(task.expression, 'div') && isOp(expected, 'div')) {
    add(cloneNode(task.expression), 'Brøken har samme verdi, men er ikke utvidet til den oppgitte formen.')
    add(op('div', [expected.operands[0], task.expression.operands[1]]), 'Både teller og nevner må utvides med samme faktor.')
    add(op('div', [task.expression.operands[0], expected.operands[1]]), 'Husk å utvide telleren også.')
    const double = op('div', expected.operands.map(part => canonical(op('mul', [num(2), part]))))
    add(double, 'Verdien er riktig, men utvidelsesfaktoren eller målnevneren er ikke den oppgitte.')
  } else {
    add(canonical(op('mul', [num(-1), expected]), task.subject === 'fraction'), 'Kontroller fortegnene i regningen.')
    if (isOp(expected, 'div') && normalForm(expected.operands[0]).size === 1) {
      add(canonical(op('div', [expected.operands[1], expected.operands[0]]), task.subject === 'fraction'),
        'Kontroller hvilken brøk som skal snus ved divisjon.')
    }
    if (isOp(task.expression, 'add')) {
      add(canonical(task.expression.operands[0], task.subject === 'fraction'), 'Alle leddene må være med i utregningen.')
    }
  }
  for (const offset of [1, -1, 2, -2, 3, -3, 4]) {
    add(canonical(sum([expected, num(offset)]), task.subject === 'fraction'),
      task.subject === 'equation' ? 'Sett verdien inn i likningen og kontroller begge sider.' : 'Kontroller sammenslåing, fortegn og fellesnevner.')
  }
  const choices: Choice[] = [{ answer: expected, explanation: 'Riktig!' }]
  const key = (node: Node): string => task.goal.kind === 'expand' ? shapeKey(node) : semanticKey(node)
  const seen = new Set([key(expected)])
  for (const candidate of shuffle(candidates, random)) {
    if (answerIsCorrect(task, candidate.answer) || seen.has(key(candidate.answer))) continue
    seen.add(key(candidate.answer))
    choices.push(candidate)
    if (choices.length === count) break
  }
  if (choices.length !== count) throw new Error('Kunne ikke lage nok ulike svaralternativer.')
  return shuffle(choices, random)
}

export function createChoiceTask(subject: Subject, settings: Settings, random: () => number = Math.random): { task: Task; choices: Choice[] } {
  const task = generateTask(subject, settings, random)
  return { task, choices: generateChoices(task, settings.choiceCount, random) }
}
