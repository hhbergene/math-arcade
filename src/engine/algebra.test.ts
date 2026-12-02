import { describe, expect, it } from 'vitest'
import { cloneNode, isOp, num } from '../model/node'
import { parseEquation, parseExpression } from '../model/parser'
import { prettyPrint } from '../model/prettyPrint'
import { createRandomEquation, isEquationSolved } from '../model/equation'
import { canonical, domainConditions, equivalent, isSimplified, normalForm, shapeKey } from './algebra'
import { ExpressionSession, expressionSuggestion, transformExpression } from './expression'
import {
  answerIsCorrect, defaultSettings, expressionTask, fractionNames, generateChoices,
  generateTask, taskIsSolved, type FractionKind, type Subject,
} from '../modules/tasks'

const parse = parseExpression

function randomSource(seed = 42): () => number {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

function solve(source: string, singleFraction = false): ExpressionSession {
  const session = new ExpressionSession(parse(source))
  for (let step = 0; step < 100; step += 1) {
    if (isSimplified(session.expression, singleFraction)) return session
    const suggestion = expressionSuggestion(session.expression)
    if (!suggestion) throw new Error(`Ingen steg for ${prettyPrint(session.expression)}`)
    session.apply(suggestion.path, suggestion.action)
  }
  throw new Error(`For mange steg for ${prettyPrint(session.expression)}`)
}

describe('shared exact algebra', () => {
  it.each([
    ['2(x+y)-(2-x)+5y', '3x+7y-2'],
    ['xy+yx', '2xy'],
    ['x*x*y', 'x^2*y'],
    ['(x+y)^2', 'x^2+2xy+y^2'],
    ['2x^2*y/(4xy)', 'x/2'],
    ['1/2+1/3', '5/6'],
    ['1/x+1/y', '(x+y)/(xy)'],
    ['(2/3)*(9/4)', '3/2'],
    ['(2/3)/(4/5)', '5/6'],
    ['(x/2)/(y/3)', '3x/(2y)'],
    ['-x^2', '-(x*x)'],
    ['(-x)^2', 'x*x'],
    ['x^0', '1'],
  ])('checks %s exactly against %s', (source, expected) => {
    const node = parse(source)
    const before = cloneNode(node)
    expect(equivalent(node, parse(expected))).toBe(true)
    expect(node).toEqual(before)
    const printed = prettyPrint(node)
    expect(equivalent(parse(printed), node)).toBe(true)
  })

  it('distinguishes x and y, and retains domain restrictions after cancellation', () => {
    expect(equivalent(parse('x'), parse('y'))).toBe(false)
    expect(domainConditions(parse('2x^2*y/(4xy)'))).toEqual(['x', 'y'])
    expect(domainConditions(parse('(x/2)/(y/3)'))).toEqual(['y'])
    expect(domainConditions(parse('1/(x/y)'))).toEqual(['x', 'y'])
  })

  it.each(['1/0', '1/(x+1)', 'x^-1', 'x^1.5', 'x^13', '9007199254740992'])('rejects unsupported input %s', source => {
    expect(() => normalForm(parse(source))).toThrow()
  })

  it('does not silently overflow rendering', () => {
    expect(() => canonical(parse('9007199254740991*2'))).toThrow('for stort')
  })

  it('bounds exponent growth and equation generation attempts', () => {
    expect(() => canonical(parse('x^12*x'))).toThrow('høye potenser')
    expect(() => createRandomEquation(() => 0)).toThrow('Kunne ikke generere')
    expect(() => createRandomEquation(() => Number.NaN)).toThrow('Ugyldig tilfeldig')
  })

  it('checks solved equations from their model rather than display text', () => {
    expect(isEquationSolved(parseEquation('x=3'))).toBe(true)
    expect(isEquationSolved(parseEquation('1/2=x'))).toBe(true)
    expect(isEquationSolved(parseEquation('2x=3'))).toBe(false)
    expect(isEquationSolved(parseEquation('x=1/0'))).toBe(false)
  })

  it('uses conventional division precedence', () => {
    expect(equivalent(parse('6/2*3'), num(9))).toBe(true)
    expect(equivalent(parse('8/2/2'), num(2))).toBe(true)
    expect(parseEquation('2x+3=7').left.kind).toBe('add')
  })

  it.each([
    '2(x+y)-(2-x)+5y', '(x+y)^2-3xy', '2x*y+3y*x-x*y',
    '(6x^2*y+12x*y^2)/(6xy)+2x',
  ])('can solve algebra step by step: %s', source => {
    const session = solve(source)
    expect(isSimplified(session.expression)).toBe(true)
    expect(equivalent(session.expression, parse(source))).toBe(true)
    expect(session.history.length).toBeGreaterThan(0)
  })

  it.each(['1/2+1/3', '1/x+1/y', '(2/3)*(9/4)', '(x/2)/(y/3)', '1/2+(3/4)*(2/3)'])(
    'can solve fractions step by step: %s', source => {
      const session = solve(source, true)
      expect(isSimplified(session.expression, true)).toBe(true)
    })

  it('shows reciprocal and common denominator as explicit steps', () => {
    const flipped = transformExpression(parse('(x/2)/(y/3)'), 'reciprocal')
    expect(isOp(flipped, 'mul')).toBe(true)
    const combined = transformExpression(parse('1/x+1/y'), 'common-denominator')
    expect(isOp(combined, 'div')).toBe(true)
    expect(equivalent(combined, parse('(x+y)/(xy)'))).toBe(true)
  })
})

describe('expression history and cancellation', () => {
  it('supports partial symbolic power cancellation with persistent conditions and undo', () => {
    const session = new ExpressionSession(parse('2x^2*y/(4xy)'))
    session.cancel([0, 1], [1, 1])
    expect(session.cancellations).toHaveLength(1)
    expect(equivalent(session.expression, parse('x/2'))).toBe(true)
    expect(session.conditions).toEqual(['x', 'y'])
    session.finish()
    expect(session.cancellations).toHaveLength(0)
    session.undo()
    expect(session.cancellations).toHaveLength(1)
    session.undo()
    expect(shapeKey(session.expression)).toBe(shapeKey(session.initial))
  })

  it('does not cancel a term in a sum or mutate on failure', () => {
    const session = new ExpressionSession(parse('(x+y)/x'))
    const before = cloneNode(session.expression)
    expect(() => session.cancel([0, 0], [1])).toThrow()
    expect(session.expression).toEqual(before)
    expect(session.history).toHaveLength(0)
    expect(() => session.extend([], parse('y'))).toThrow('nytt')
    expect(session.expression).toEqual(before)
  })

  it('completes only marked factors, preserving unrelated fractions and ones', () => {
    const session = new ExpressionSession(parse('(3(x+2))/3+1*(6/9)'))
    session.cancel([0, 0, 0], [0, 1])
    session.finish()
    expect(prettyPrint(session.expression)).toContain('6/9')
    expect(prettyPrint(session.expression)).toContain('1')
    expect(equivalent(session.expression, session.initial)).toBe(true)
  })

  it('supports two pairs in one fraction and several fractions before completion', () => {
    const session = new ExpressionSession(parse('(6x)/(9x)+4/8'))
    session.cancel([0, 0, 0], [0, 1, 0])
    session.cancel([0, 0, 1], [0, 1, 1])
    session.cancel([1, 0], [1, 1])
    expect(session.cancellations).toHaveLength(3)
    session.finish()
    expect(equivalent(session.expression, session.initial)).toBe(true)
    session.undo()
    expect(session.cancellations).toHaveLength(3)
  })

  it('keeps marks and history intact when another operation fails', () => {
    const session = new ExpressionSession(parse('(6x)/(9x)'))
    session.cancel([0, 0], [1, 0])
    const before = cloneNode(session.expression)
    expect(() => session.extend([], parse('y'))).toThrow('nytt')
    expect(session.expression).toEqual(before)
    expect(session.cancellations).toHaveLength(1)
    expect(session.history).toHaveLength(1)
    session.apply([0], 'calculate')
    expect(session.cancellations).toHaveLength(0)
    session.undo()
    expect(session.cancellations).toHaveLength(1)
  })

  it('keeps reordering undoable without changing signs', () => {
    const session = new ExpressionSession(parse('x-3+y'))
    session.pair([0], [2], true)
    expect(prettyPrint(session.expression)).toBe('y - 3 + x')
    session.undo()
    expect(prettyPrint(session.expression)).toBe('x - 3 + y')
  })

  it('does not expose equation balancing in expression actions', () => {
    const session = new ExpressionSession(parse('x+2'))
    expect(() => session.extend([], num(2))).toThrow()
    expect(() => session.apply([3], 'calculate')).toThrow()
    expect(session.history).toHaveLength(0)
  })
})

describe('tasks and shared multiple choice', () => {
  it('requires simplification rather than value equality alone', () => {
    const task = expressionTask(parse('x+x'), 'algebra', { kind: 'simplify' }, '')
    expect(taskIsSolved(task, parse('x+x'))).toBe(false)
    expect(taskIsSolved(task, parse('2x'))).toBe(true)
    expect(taskIsSolved(task, parse('2x'), true)).toBe(false)
  })

  it.each(['factor', 'denominator'] as const)('checks the actual extension target: %s', by => {
    const source = parse('2/3')
    const task = expressionTask(source, 'fraction',
      { kind: 'expand', by, factor: num(3), target: parse('6/9') }, '')
    expect(answerIsCorrect(task, parse('2/3'))).toBe(false)
    expect(answerIsCorrect(task, parse('6/9'))).toBe(true)
    expect(answerIsCorrect(task, parse('12/18'))).toBe(false)
    const session = new ExpressionSession(source)
    session.extend([], num(3))
    expect(answerIsCorrect(task, session.expression)).toBe(false)
    session.apply([0], 'calculate')
    session.apply([1], 'calculate')
    expect(answerIsCorrect(task, session.expression)).toBe(true)
    for (const count of [2, 3, 4] as const) {
      expect(generateChoices(task, count, randomSource()).filter(choice => answerIsCorrect(task, choice.answer))).toHaveLength(1)
    }
  })

  it('solves all generated expression variants and checks all answer counts reproducibly', () => {
    const random = randomSource()
    for (const subject of ['equation', 'algebra', 'fraction'] as Subject[]) {
      for (const kind of Object.keys(fractionNames) as FractionKind[]) {
        for (const symbolic of [false, true]) {
          for (let iteration = 0; iteration < 4; iteration += 1) {
            const settings = {
              ...defaultSettings(), fractionKind: kind, symbolic,
              extensionGoal: iteration % 2 === 0 ? 'factor' as const : 'denominator' as const,
            }
            const task = generateTask(subject, settings, random)
            expect(answerIsCorrect(task, task.expected)).toBe(true)
            for (const count of [2, 3, 4] as const) {
              const choices = generateChoices(task, count, random)
              expect(choices).toHaveLength(count)
              expect(choices.filter(choice => answerIsCorrect(task, choice.answer))).toHaveLength(1)
              expect(new Set(choices.map(choice => shapeKey(choice.answer))).size).toBe(count)
            }
            if (task.goal.kind === 'expand') {
              const session = new ExpressionSession(task.expression, task.conditions)
              session.extend([], task.goal.factor)
              session.apply([0], 'calculate')
              session.apply([1], 'calculate')
              expect(taskIsSolved(task, session.expression)).toBe(true)
            } else if (subject !== 'equation') {
              const session = solve(prettyPrint(task.expression), subject === 'fraction')
              expect(taskIsSolved(task, session.expression)).toBe(true)
            }
          }
        }
      }
    }
  })
})
