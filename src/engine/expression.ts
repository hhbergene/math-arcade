import { cloneNode, isOp, num, op, type Node } from '../model/node'
import {
  atPath, canonical, distributeInto, domainConditions, equivalent, gcd,
  isSimplified, normalForm, product, replaceAt, shapeKey, sum,
} from './algebra'
import { mergePair } from './merge'

export type ExpressionAction = 'distribute' | 'expand-power' | 'calculate' | 'common-denominator' | 'multiply-fractions' | 'reciprocal'
export type Cancellation = {
  numerator: number[]
  denominator: number[]
  numeratorOriginal: Node
  denominatorOriginal: Node
}
export type ExpressionSnapshot = { expression: Node; cancellations: Cancellation[]; message: string }

function mergeExpressionTerms(left: Node, right: Node): Node | undefined {
  if (isOp(left, 'div') || isOp(right, 'div')) {
    if (!isOp(left, 'div') || !isOp(right, 'div') || !equivalent(left.operands[1], right.operands[1])) return undefined
    return op('div', [sum([cloneNode(left.operands[0]), cloneNode(right.operands[0])]), cloneNode(left.operands[1])])
  }
  return mergePair(left, right)
}

export function transformExpression(node: Node, action: ExpressionAction): Node {
  if (action === 'expand-power') {
    if (!isOp(node, 'pow') || node.operands[1]?.kind !== 'num') throw new Error('Velg en potens.')
    normalForm(node)
    return product(Array.from({ length: node.operands[1].value }, () => cloneNode(node.operands[0])))
  }
  if (action === 'distribute') {
    if (!isOp(node, 'mul')) throw new Error('Velg et produkt med en parentes.')
    const index = node.operands.findIndex(child => isOp(child, 'add'))
    if (index < 0 || node.operands.length < 2) throw new Error('Velg et produkt med en parentes.')
    const factorIndex = index === 0 ? 1 : index - 1
    const expanded = sum(distributeInto(node.operands[factorIndex], node.operands[index]))
    return product(node.operands.filter((_, i) => i !== factorIndex).map((child, i) =>
      i === index - (factorIndex < index ? 1 : 0) ? expanded : child))
  }
  if (action === 'calculate') {
    if (isOp(node, 'add')) {
      if (node.operands.some(child => isOp(child, 'add'))) return sum(node.operands)
      for (let first = 0; first < node.operands.length; first += 1) {
        for (let second = first + 1; second < node.operands.length; second += 1) {
          const merged = mergeExpressionTerms(node.operands[first], node.operands[second])
          if (merged) return sum(node.operands.filter((_, i) => i !== second).map((child, i) => i === first ? merged : child))
        }
      }
      throw new Error('Ingen like ledd å slå sammen i den valgte summen.')
    }
    if (isOp(node, 'mul') && node.operands.some(child => isOp(child, 'add'))) {
      throw new Error('Gang inn i parentesen først.')
    }
    if (isOp(node, 'mul') && node.operands.some(child => isOp(child, 'div'))) {
      throw new Error('Multipliser brøkene først.')
    }
    if (isOp(node, 'pow') && isOp(node.operands[0])) throw new Error('Skriv potensen som produkt først.')
    if (isOp(node, 'div') && node.operands.some(child => !isSimplified(child))) {
      throw new Error('Regn ferdig teller og nevner først. Ved brøkdivisjon: snu brøken og gang.')
    }
    if (!isOp(node)) throw new Error('Denne brikken er allerede ferdig regnet.')
    return canonical(node)
  }
  if (action === 'reciprocal') {
    if (!isOp(node, 'div') || !isOp(node.operands[1], 'div')) {
      throw new Error('Velg divisjonen med en brøk.')
    }
    const [numerator, denominator] = node.operands[1].operands
    if (normalForm(numerator).size !== 1) throw new Error('Brøken du deler på må ha en ikke-null monomteller.')
    return op('mul', [cloneNode(node.operands[0]), op('div', [cloneNode(denominator), cloneNode(numerator)])])
  }
  if (action === 'multiply-fractions') {
    if (!isOp(node, 'mul') || !node.operands.some(child => isOp(child, 'div'))) {
      throw new Error('Velg et produkt som inneholder brøker.')
    }
    const numerators: Node[] = []
    const denominators: Node[] = []
    for (const factor of node.operands) {
      if (isOp(factor, 'div')) {
        numerators.push(cloneNode(factor.operands[0]))
        denominators.push(cloneNode(factor.operands[1]))
      } else numerators.push(cloneNode(factor))
    }
    return op('div', [product(numerators), product(denominators)])
  }
  if (!isOp(node, 'add') || !node.operands.some(child => isOp(child, 'div'))) {
    throw new Error('Velg en sum som inneholder brøker.')
  }
  const denominator = commonDenominator(node.operands)
  const numerators = node.operands.map(child => {
    const n = isOp(child, 'div') ? child.operands[0] : child
    const d = isOp(child, 'div') ? child.operands[1] : num(1)
    const factor = canonical(op('div', [denominator, d]))
    return product([cloneNode(n), factor])
  })
  return op('div', [sum(numerators), denominator])
}

function commonDenominator(terms: Node[]): Node {
  const denominators = terms.map(term => isOp(term, 'div') ? canonical(term.operands[1]) : num(1))
  let result: Node = num(1)
  for (const denominator of denominators) {
    const left = [...normalForm(result)]
    const right = [...normalForm(denominator)]
    if (left.length !== 1 || right.length !== 1) throw new Error('Nevneren må være et monom forskjellig fra 0.')
    const [aKey, a] = left[0]
    const [bKey, b] = right[0]
    if (a.d !== 1n || b.d !== 1n) throw new Error('Nevneren må ha heltallig koeffisient.')
    const c = a.n < 0n ? -a.n : a.n
    const d = b.n < 0n ? -b.n : b.n
    const n = c * d
    const coefficient = Number(n / gcd(c, d))
    if (!Number.isSafeInteger(coefficient)) throw new Error('Fellesnevneren er for stor.')
    const aPowers = aKey.split(',').map(Number)
    const bPowers = bKey.split(',').map(Number)
    const factors: Node[] = [num(coefficient)]
    for (const [i, name] of ['x', 'y'].entries()) {
      const exponent = Math.max(aPowers[i], bPowers[i])
      if (exponent < 0) throw new Error('Nevneren må være et monom med ikke-negative potenser.')
      if (exponent) factors.push(exponent === 1 ? { kind: 'var', value: name } : op('pow', [{ kind: 'var', value: name }, num(exponent)]))
    }
    result = product(factors)
  }
  return result
}

export function combinePair(root: Node, first: number[], second: number[], reorder = false): Node {
  atPath(root, first)
  atPath(root, second)
  if (!first.length || !second.length || JSON.stringify(first.slice(0, -1)) !== JSON.stringify(second.slice(0, -1))) {
    throw new Error('Velg to ledd i samme sum eller to faktorer i samme produkt.')
  }
  const parentPath = first.slice(0, -1)
  const parent = atPath(root, parentPath)
  if (!isOp(parent) || (parent.kind !== 'add' && parent.kind !== 'mul')) {
    throw new Error('Brikkene må høre til samme sum eller produkt.')
  }
  const a = first[first.length - 1]
  const b = second[second.length - 1]
  if (a === b) throw new Error('Velg to forskjellige brikker.')
  const children = parent.operands.map(cloneNode)
  if (reorder) {
    ;[children[a], children[b]] = [children[b], children[a]]
  } else {
    const multiplied = op('mul', [children[a], children[b]])
    const merged = parent.kind === 'add' ? mergeExpressionTerms(children[a], children[b])
      : children.some((child, i) => (i === a || i === b) && isOp(child, 'div'))
        ? transformExpression(multiplied, 'multiply-fractions') : canonical(multiplied)
    if (!merged) throw new Error('Disse leddene er ikke likeartede.')
    children[Math.min(a, b)] = merged
    children.splice(Math.max(a, b), 1)
  }
  return replaceAt(root, parentPath, parent.kind === 'add' ? sum(children) : product(children))
}

function directFactorPath(root: Node, path: number[], fractionPath: number[], part: number): boolean {
  if (path.length <= fractionPath.length || !fractionPath.every((n, i) => path[i] === n) ||
    path[fractionPath.length] !== part) return false
  let node = atPath(root, [...fractionPath, part])
  for (const index of path.slice(fractionPath.length + 1)) {
    if (!isOp(node, 'mul') || !node.operands[index]) return false
    node = node.operands[index]
  }
  return !isOp(node, 'add') && !isOp(node, 'div')
}

export function cancelPair(root: Node, first: number[], second: number[]): { expression: Node; cancellation: Cancellation } {
  const length = Math.min(first.length, second.length)
  for (let depth = length - 1; depth >= 0; depth -= 1) {
    const path = first.slice(0, depth)
    const fraction = atPath(root, path)
    if (!isOp(fraction, 'div')) continue
    const numerator = directFactorPath(root, first, path, 0) ? first : second
    const denominator = numerator === first ? second : first
    if (!directFactorPath(root, numerator, path, 0) || !directFactorPath(root, denominator, path, 1)) continue
    const a = atPath(root, numerator)
    const b = atPath(root, denominator)
    const aForm = [...normalForm(a)]
    const bForm = [...normalForm(b)]
    if (aForm.length !== 1 || bForm.length !== 1) throw new Error('Velg monomfaktorer forskjellig fra 0.')
    const [aKey, av] = aForm[0]
    const [bKey, bv] = bForm[0]
    if (av.d !== 1n || bv.d !== 1n) throw new Error('Velg faktorer med heltallig koeffisient.')
    const n = gcd(av.n, bv.n)
    const aPowers = aKey.split(',').map(Number)
    const bPowers = bKey.split(',').map(Number)
    const common: Node[] = [num(Number(n))]
    for (const [i, name] of ['x', 'y'].entries()) {
      const exponent = Math.min(aPowers[i], bPowers[i])
      if (exponent > 0) common.push(exponent === 1 ? { kind: 'var', value: name } : op('pow', [{ kind: 'var', value: name }, num(exponent)]))
    }
    const divisor = product(common)
    if (shapeKey(divisor) === shapeKey(num(1))) throw new Error('Faktorene har ingen felles faktor.')
    const aReduced = canonical(op('div', [a, divisor]))
    const bReduced = canonical(op('div', [b, divisor]))
    const expression = replaceAt(replaceAt(root, numerator, aReduced), denominator, bReduced)
    return { expression, cancellation: {
      numerator: [...numerator], denominator: [...denominator],
      numeratorOriginal: cloneNode(a), denominatorOriginal: cloneNode(b),
    } }
  }
  throw new Error('Forkorting krever faktorer i teller og nevner i samme brøk, utenfor summer.')
}

function complete(root: Node, cancellations: Cancellation[]): Node {
  const marked = new Set(cancellations.flatMap(c => [JSON.stringify(c.numerator), JSON.stringify(c.denominator)]))
  const visit = (node: Node, path: number[]): { node: Node; changed: boolean } => {
    if (!isOp(node)) return { node, changed: marked.has(JSON.stringify(path)) }
    const results = node.operands.map((child, i) => visit(child, [...path, i]))
    const changed = marked.has(JSON.stringify(path)) || results.some(result => result.changed)
    if (!changed) return { node, changed }
    let children = results.map(result => result.node)
    if (node.kind === 'mul') {
      children = children.filter((child, i) => !(results[i].changed && child.kind === 'num' && child.value === 1))
      if (children.length === 0) return { node: num(1), changed }
      if (children.length === 1) return { node: children[0], changed }
    }
    if (node.kind === 'div' && results[1].changed && children[1].kind === 'num' && children[1].value === 1) {
      return { node: children[0], changed }
    }
    return {
      node: children.length === node.operands.length && children.every((child, i) => child === node.operands[i])
        ? node : op(node.kind, children),
      changed,
    }
  }
  return visit(root, []).node
}

export function pathTo(root: Node, target: Node): number[] | undefined {
  if (root === target) return []
  if (isOp(root)) {
    for (const [index, child] of root.operands.entries()) {
      const path = pathTo(child, target)
      if (path) return [index, ...path]
    }
  }
  return undefined
}

export class ExpressionSession {
  readonly initial: Node
  expression: Node
  cancellations: Cancellation[] = []
  readonly history: ExpressionSnapshot[] = []
  readonly conditions: string[]
  message = 'Startet ny oppgave'

  constructor(initial: Node, conditions: readonly string[] = []) {
    this.initial = cloneNode(initial)
    this.expression = cloneNode(initial)
    this.conditions = [...new Set([...domainConditions(initial), ...conditions])].sort()
  }

  private commit(expression: Node, cancellations: Cancellation[], message: string): void {
    if (!equivalent(this.initial, expression)) throw new Error('Handlingen endrer verdien av uttrykket.')
    const conditions = domainConditions(expression)
    if (conditions.some(condition => !this.conditions.includes(condition))) {
      throw new Error('Handlingen krever et nytt ikke-null-vilkår.')
    }
    if (JSON.stringify(expression) === JSON.stringify(this.expression) && cancellations.length === this.cancellations.length) {
      throw new Error('Handlingen gir ingen endring.')
    }
    this.history.push({ expression: this.expression, cancellations: this.cancellations, message: this.message })
    this.expression = expression
    this.cancellations = cancellations
    this.message = message
  }

  finish(): void {
    if (!this.cancellations.length) throw new Error('Ingen markerte forkortinger å fullføre.')
    this.commit(complete(this.expression, this.cancellations), [], 'Fullførte markerte forkortinger')
  }

  private prepared(paths: number[][]): { expression: Node; paths: number[][] } {
    if (!this.cancellations.length) return { expression: this.expression, paths }
    const targets = paths.map(path => atPath(this.expression, path))
    const expression = complete(this.expression, this.cancellations)
    const remapped = targets.map((target, i) => {
      if (!paths[i].length) return []
      const result = pathTo(expression, target)
      if (!result) throw new Error('Den valgte brikken ryddes bort ved fullføring. Fullfør forkortingen og velg på nytt.')
      return result
    })
    return { expression, paths: remapped }
  }

  apply(path: number[], action: ExpressionAction): void {
    const prepared = this.prepared([path])
    const currentPath = prepared.paths[0]
    this.commit(replaceAt(prepared.expression, currentPath, transformExpression(atPath(prepared.expression, currentPath), action)),
      [], actionLabels[action])
  }

  pair(first: number[], second: number[], reorder = false): void {
    const prepared = this.prepared([first, second])
    this.commit(combinePair(prepared.expression, prepared.paths[0], prepared.paths[1], reorder), [],
      reorder ? 'Byttet plass på brikker' : 'Regnet sammen valgte brikker')
  }

  distribute(factor: number[], addition: number[]): void {
    const prepared = this.prepared([factor, addition])
    const [a, b] = prepared.paths
    if (!a.length || !b.length || JSON.stringify(a.slice(0, -1)) !== JSON.stringify(b.slice(0, -1))) {
      throw new Error('Faktoren og parentesen må høre til samme produkt.')
    }
    const parentPath = a.slice(0, -1)
    const parent = atPath(prepared.expression, parentPath)
    if (!isOp(parent, 'mul')) throw new Error('Velg en faktor i produktet til parentesen.')
    const ai = a[a.length - 1]
    const bi = b[b.length - 1]
    const expanded = sum(distributeInto(parent.operands[ai], parent.operands[bi]))
    const result = product(parent.operands.filter((_, i) => i !== ai).map((child, i) =>
      i === bi - (ai < bi ? 1 : 0) ? expanded : child))
    this.commit(replaceAt(prepared.expression, parentPath, result), [], 'Ganget faktoren inn i parentesen')
  }

  cancel(first: number[], second: number[]): void {
    const result = cancelPair(this.expression, first, second)
    this.commit(result.expression, [...this.cancellations, result.cancellation], 'Markerte fellesfaktorer for forkorting')
  }

  extend(path: number[], factor: Node): void {
    const prepared = this.prepared([path])
    const fraction = atPath(prepared.expression, prepared.paths[0])
    if (!isOp(fraction, 'div')) throw new Error('Velg brøken som skal utvides.')
    const normalized = [...normalForm(factor)]
    if (normalized.length !== 1 || normalized[0][1].d !== 1n || normalized[0][1].n <= 0n ||
      normalized[0][0].split(',').some(exponent => Number(exponent) < 0)) {
      throw new Error('Utvid med et positivt heltall eller monom.')
    }
    const result = op('div', fraction.operands.map(part => op('mul', [cloneNode(part), cloneNode(factor)])))
    this.commit(replaceAt(prepared.expression, prepared.paths[0], result), [], 'Utvidet teller og nevner')
  }

  undo(): void {
    const previous = this.history.pop()
    if (!previous) throw new Error('Ingen steg å angre.')
    this.expression = previous.expression
    this.cancellations = previous.cancellations
    this.message = previous.message
  }
}

export const actionLabels: Record<ExpressionAction, string> = {
  distribute: 'Gang inn i parentes',
  'expand-power': 'Skriv potens som produkt',
  calculate: 'Regn / samle like ledd',
  'common-denominator': 'Lag fellesnevner',
  'multiply-fractions': 'Multipliser brøker',
  reciprocal: 'Snu brøken og gang',
}

export function availableExpressionActions(node: Node): ExpressionAction[] {
  if (!isOp(node)) return []
  const actions: ExpressionAction[] = []
  if (node.kind === 'pow') {
    if (isOp(node.operands[0])) actions.push('expand-power')
    else if (shapeKey(canonical(node)) !== shapeKey(node)) actions.push('calculate')
  }
  if (node.kind === 'mul') {
    if (node.operands.some(child => isOp(child, 'add'))) actions.push('distribute')
    else if (node.operands.some(child => isOp(child, 'div'))) actions.push('multiply-fractions')
    else if (shapeKey(canonical(node)) !== shapeKey(node)) actions.push('calculate')
  }
  if (node.kind === 'div') {
    if (isOp(node.operands[1], 'div')) actions.push('reciprocal')
    else if (node.operands.every(child => isSimplified(child)) && shapeKey(canonical(node)) !== shapeKey(node)) actions.push('calculate')
  }
  if (node.kind === 'add') {
    if (node.operands.some(child => isOp(child, 'add')) || node.operands.some((child, first) =>
      node.operands.some((other, second) => first < second && mergeExpressionTerms(child, other) !== undefined))) actions.push('calculate')
    if (node.operands.some(child => isOp(child, 'div'))) actions.push('common-denominator')
  }
  return actions
}

export function expressionSuggestion(root: Node): { path: number[]; action: ExpressionAction } | undefined {
  const visit = (node: Node, path: number[]): { path: number[]; action: ExpressionAction } | undefined => {
    if (!isOp(node)) return undefined
    for (const [index, child] of node.operands.entries()) {
      const suggestion = visit(child, [...path, index])
      if (suggestion) return suggestion
    }
    for (const action of availableExpressionActions(node)) {
      const result = transformExpression(node, action)
      if (shapeKey(result) !== shapeKey(node)) return { path, action }
    }
    return undefined
  }
  return visit(root, [])
}
