import { History } from './history'
import { isOp, num, op, variable, type EquationSnapshot, type Node, type OpNode } from './node'
import { parseEquation } from './parser'
import { prettyPrintEquation } from './prettyPrint'
import { strings } from '../strings'

const knownEquations = ['2x+3=7', '(x+2)/3=1']

export function isEquationSolved(equation: EquationSnapshot): boolean {
  const isX = (side: OpNode): boolean => side.operands.length === 1 &&
    side.operands[0].kind === 'var' && side.operands[0].value === 'x'
  const isNumber = (side: OpNode): boolean => {
    if (side.operands.length !== 1) return false
    const value = side.operands[0]
    return value.kind === 'num' ? Number.isSafeInteger(value.value)
      : isOp(value, 'div') && value.operands.length === 2 &&
        value.operands.every(child => child.kind === 'num' && Number.isSafeInteger(child.value)) &&
        value.operands[1].kind === 'num' && value.operands[1].value !== 0
  }
  return (isX(equation.left) && isNumber(equation.right)) || (isX(equation.right) && isNumber(equation.left))
}

export class Equation implements EquationSnapshot {
  left: OpNode
  right: OpNode
  readonly history = new History()
  solution?: number

  constructor(left: OpNode, right: OpNode, solution?: number) {
    this.left = left
    this.right = right
    this.solution = solution
  }

  prettyPrint(): string {
    return prettyPrintEquation(this)
  }
}

function makeXTerm(coefficient: number): Node {
  if (coefficient === 1) return variable('x')
  return op('mul', [num(coefficient), variable('x')])
}

export function createEquation(source?: string): Equation {
  const known = source ?? knownEquations.shift()
  if (known) {
    const parsed = parseEquation(known)
    const equation = new Equation(parsed.left, parsed.right)
    equation.history.record(equation, strings.testEquation.replace('{equation}', known))
    return equation
  }

  return createRandomEquation()
}

export function createRandomEquation(random: () => number = Math.random): Equation {
  let a = 0
  let c = 0
  let b = 0
  let d = 0
  let solution = 0
  let attempts = 0
  do {
    if (++attempts > 1000) throw new Error('Kunne ikke generere en likning med heltallsløsning.')
    a = randomInteger(-6, 6, true, random)
    c = randomInteger(-6, 6, true, random)
    b = randomInteger(-12, 12, false, random)
    d = randomInteger(-12, 12, false, random)
    const denominator = a - c
    const numerator = d - b
    if (denominator !== 0 && numerator % denominator === 0) {
      solution = numerator / denominator
      if (solution >= -20 && solution <= 20) break
    }
  } while (true)

  const equation = new Equation(
    op('add', b === 0 ? [makeXTerm(a)] : [makeXTerm(a), num(b)]),
    op('add', d === 0 ? [makeXTerm(c)] : [makeXTerm(c), num(d)]),
    solution,
  )
  equation.history.record(equation, strings.newEquationHistory)
  return equation
}

function randomInteger(minimum: number, maximum: number, excludeZero = false, random: () => number = Math.random): number {
  let value = 0
  let attempts = 0
  do {
    if (++attempts > 1000) throw new Error('Kunne ikke generere en koeffisient forskjellig fra 0.')
    const sample = random()
    if (!Number.isFinite(sample) || sample < 0 || sample >= 1) throw new Error('Ugyldig tilfeldig tall.')
    value = Math.floor(sample * (maximum - minimum + 1)) + minimum
  } while (excludeZero && value === 0)
  return value
}
