import { cloneNode, isOp, num, op, power, variable, type Node } from '../model/node'

type Rational = { n: bigint; d: bigint }
export type Polynomial = Map<string, Rational>
type Exponents = [number, number]

export function gcd(a: bigint, b: bigint): bigint {
  a = a < 0n ? -a : a
  b = b < 0n ? -b : b
  while (b !== 0n) [a, b] = [b, a % b]
  return a
}

export function integerGcd(a: number, b: number): number {
  if (!Number.isInteger(a) || !Number.isInteger(b)) throw new Error('Fellesfaktor krever heltall.')
  return Number(gcd(BigInt(a), BigInt(b)))
}

export function isMonomial(node: Node): boolean {
  if (node.kind === 'num') return true
  if (node.kind === 'var') return node.value === 'x' || node.value === 'y'
  if (node.kind === 'mul') return node.operands.every(isMonomial)
  return node.kind === 'pow' && node.operands.length === 2 &&
    isMonomial(node.operands[0]) && node.operands[1].kind === 'num'
}

function rational(n: bigint, d = 1n): Rational {
  if (d === 0n) throw new Error('Kan ikke dele på 0.')
  if (d < 0n) [n, d] = [-n, -d]
  const divisor = gcd(n, d)
  return { n: n / divisor, d: d / divisor }
}

function exponents(key: string): Exponents {
  const parts = key.split(',').map(Number)
  return [parts[0], parts[1]]
}

function keyOf(x: number, y: number): string {
  if (Math.abs(x) > 12 || Math.abs(y) > 12) throw new Error('Uttrykket har for høye potenser.')
  return `${x},${y}`
}

function addTo(result: Polynomial, key: string, value: Rational): void {
  const previous = result.get(key) ?? rational(0n)
  const sum = rational(previous.n * value.d + value.n * previous.d, previous.d * value.d)
  if (sum.n === 0n) result.delete(key)
  else result.set(key, sum)
  if (result.size > 256) throw new Error('Uttrykket har for mange ledd.')
}

function multiply(left: Polynomial, right: Polynomial): Polynomial {
  const result: Polynomial = new Map()
  for (const [a, c] of left) {
    const [ax, ay] = exponents(a)
    for (const [b, d] of right) {
      const [bx, by] = exponents(b)
      addTo(result, keyOf(ax + bx, ay + by), rational(c.n * d.n, c.d * d.d))
    }
  }
  return result
}

export function normalForm(node: Node): Polynomial {
  if (node.kind === 'num') {
    if (!Number.isSafeInteger(node.value)) throw new Error('Tallet er utenfor det eksakte heltallsområdet.')
    return node.value === 0 ? new Map() : new Map([['0,0', rational(BigInt(node.value))]])
  }
  if (node.kind === 'var') {
    if (node.value !== 'x' && node.value !== 'y') throw new Error('Bare variablene x og y støttes i dette spillet.')
    return new Map([[node.value === 'x' ? '1,0' : '0,1', rational(1n)]])
  }
  if (node.kind === 'add') {
    const result: Polynomial = new Map()
    for (const term of node.operands) {
      for (const [key, value] of normalForm(term)) addTo(result, key, value)
    }
    return result
  }
  if (node.kind === 'mul') return node.operands.reduce((a, b) => multiply(a, normalForm(b)), normalForm(num(1)))
  if (node.operands.length !== 2) throw new Error('Operasjonen må ha to operander.')
  if (node.kind === 'pow') {
    const exponent = node.operands[1]
    if (exponent.kind !== 'num' || !Number.isInteger(exponent.value) || exponent.value < 0 || exponent.value > 12) {
      throw new Error('Eksponenten må være et heltall fra 0 til 12.')
    }
    const base = normalForm(node.operands[0])
    let result = normalForm(num(1))
    for (let i = 0; i < exponent.value; i += 1) result = multiply(result, base)
    return result
  }
  const numerator = normalForm(node.operands[0])
  const denominator = normalForm(node.operands[1])
  if (denominator.size === 0) throw new Error('Kan ikke dele på 0.')
  if (denominator.size !== 1) throw new Error('Polynomnevnere støttes ikke ennå.')
  const [key, value] = [...denominator][0]
  const [x, y] = exponents(key)
  return multiply(numerator, new Map([[keyOf(-x, -y), rational(value.d, value.n)]]))
}

function polynomialKey(polynomial: Polynomial): string {
  return [...polynomial].sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}:${value.n}/${value.d}`).join(';')
}

export function equivalent(left: Node, right: Node): boolean {
  return polynomialKey(normalForm(left)) === polynomialKey(normalForm(right))
}

function safeNumber(value: bigint): number {
  const result = Number(value)
  if (!Number.isSafeInteger(result)) throw new Error('Resultatet er for stort til å vises eksakt.')
  return result
}

export function product(nodes: Node[]): Node {
  const flattened = nodes.flatMap(node => isOp(node, 'mul') ? node.operands : [node])
    .filter(node => node.kind !== 'num' || node.value !== 1)
  if (flattened.some(node => node.kind === 'num' && node.value === 0)) return num(0)
  return flattened.length === 0 ? num(1) : flattened.length === 1 ? flattened[0] : op('mul', flattened)
}

export function sum(nodes: Node[]): Node {
  const flattened = nodes.flatMap(node => isOp(node, 'add') ? node.operands : [node])
    .filter(node => node.kind !== 'num' || node.value !== 0)
  return flattened.length === 0 ? num(0) : flattened.length === 1 ? flattened[0] : op('add', flattened)
}

export function distributeInto(factor: Node, addition: Node, after = false): Node[] {
  if (!isOp(addition, 'add')) throw new Error('Velg en faktor og en parentes med en sum.')
  return addition.operands.map(term => op('mul', (after
    ? [cloneNode(term), cloneNode(factor)] : [cloneNode(factor), cloneNode(term)])
    .flatMap(node => isOp(node, 'mul') ? node.operands : [node])))
}

export function mergeMonomials(left: Node, right: Node): Node | undefined {
  const a = normalForm(left)
  const b = normalForm(right)
  if (a.size > 1 || b.size > 1) return undefined
  if (a.size && b.size && [...a.keys()][0] !== [...b.keys()][0]) return undefined
  return canonical(op('add', [left, right]))
}

function monomial(coefficient: bigint, x: number, y: number): Node {
  const factors: Node[] = [num(safeNumber(coefficient))]
  for (const [name, exponent] of [['x', x], ['y', y]] as const) {
    if (exponent > 0) factors.push(exponent === 1 ? variable(name) : power(variable(name), exponent))
  }
  return product(factors)
}

export function canonical(node: Node, singleFraction = false): Node {
  const polynomial = normalForm(node)
  const entries = [...polynomial].sort(([a], [b]) => {
    const [ax, ay] = exponents(a)
    const [bx, by] = exponents(b)
    return bx + by - ax - ay || bx - ax
  })
  if (!singleFraction) {
    return sum(entries.map(([key, value]) => {
      const [x, y] = exponents(key)
      const numerator = monomial(value.n, Math.max(x, 0), Math.max(y, 0))
      const denominator = monomial(value.d, Math.max(-x, 0), Math.max(-y, 0))
      return denominator.kind === 'num' && denominator.value === 1 ? numerator : op('div', [numerator, denominator])
    }))
  }
  let d = 1n
  let dx = 0
  let dy = 0
  for (const [key, value] of entries) {
    d = d * value.d / gcd(d, value.d)
    const [x, y] = exponents(key)
    dx = Math.max(dx, -x)
    dy = Math.max(dy, -y)
  }
  const numerator = sum(entries.map(([key, value]) => {
    const [x, y] = exponents(key)
    return monomial(value.n * (d / value.d), x + dx, y + dy)
  }))
  const denominator = monomial(d, dx, dy)
  return denominator.kind === 'num' && denominator.value === 1 ? numerator : op('div', [numerator, denominator])
}

export function shapeKey(node: Node): string {
  if (!isOp(node)) return `${node.kind}:${node.value}`
  if ((node.kind === 'add' || node.kind === 'mul') && node.operands.length === 1) return shapeKey(node.operands[0])
  const children = node.operands.map(shapeKey)
  if (node.kind === 'add' || node.kind === 'mul') children.sort()
  return `${node.kind}(${children.join(';')})`
}

export function isSimplified(node: Node, singleFraction = false): boolean {
  return shapeKey(node) === shapeKey(canonical(node, singleFraction))
}

export function domainConditions(node: Node): string[] {
  const result = new Set<string>()
  const visit = (part: Node): void => {
    if (!isOp(part)) return
    if (part.kind === 'div') {
      const denominator = normalForm(part.operands[1])
      if (denominator.size === 0) throw new Error('Kan ikke dele på 0.')
      if (denominator.size !== 1) throw new Error('Polynomnevnere støttes ikke ennå.')
      const [x, y] = exponents([...denominator.keys()][0])
      if (x !== 0) result.add('x')
      if (y !== 0) result.add('y')
    }
    part.operands.forEach(visit)
  }
  visit(node)
  normalForm(node)
  return [...result].sort()
}

export function atPath(root: Node, path: readonly number[]): Node {
  let node = root
  for (const index of path) {
    if (!isOp(node) || !Number.isInteger(index) || index < 0 || index >= node.operands.length) {
      throw new Error('Den valgte brikken finnes ikke.')
    }
    node = node.operands[index]
  }
  return node
}

export function replaceAt(root: Node, path: readonly number[], replacement: Node): Node {
  if (path.length === 0) return cloneNode(replacement)
  atPath(root, path)
  const result = cloneNode(root)
  const parent = atPath(result, path.slice(0, -1))
  if (!isOp(parent)) throw new Error('Brikken har ingen operander.')
  parent.operands[path[path.length - 1]] = cloneNode(replacement)
  return result
}
