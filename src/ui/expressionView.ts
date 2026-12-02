import { isOp, type Node } from '../model/node'
import { prettyPrint } from '../model/prettyPrint'
import type { Cancellation } from '../engine/expression'
import { renderNode } from './renderNode'

export function renderExpression(
  root: Node,
  cancellations: readonly Cancellation[],
  selection: readonly number[] | undefined,
): HTMLElement {
  const originals = new Map<string, Node>()
  for (const cancellation of cancellations) {
    for (const part of ['numerator', 'denominator'] as const) {
      const key = JSON.stringify(cancellation[part])
      if (!originals.has(key)) originals.set(key, cancellation[`${part}Original`])
    }
  }
  const visit = (node: Node, path: number[]): HTMLElement => {
    const wrapper = document.createElement('span')
    wrapper.className = 'expression-node'
    wrapper.dataset.nodePath = JSON.stringify(path)
    wrapper.tabIndex = 0
    wrapper.setAttribute('role', 'button')
    wrapper.setAttribute('aria-label', `Velg ${prettyPrint(node)}`)
    const selected = selection !== undefined && JSON.stringify(selection) === JSON.stringify(path)
    wrapper.classList.toggle('node-selected', selected)
    wrapper.setAttribute('aria-pressed', String(selected))
    const original = originals.get(JSON.stringify(path))
    if (original) {
      wrapper.classList.add('marked-factor')
      const before = document.createElement('span')
      before.className = 'cancelled-original'
      before.append(renderNode(original))
      const after = document.createElement('span')
      after.className = 'cancelled-result'
      after.append(renderNode(node))
      wrapper.append(before, after)
      return wrapper
    }
    if (!isOp(node)) {
      wrapper.append(renderNode(node))
      return wrapper
    }
    if (node.kind === 'div') {
      wrapper.classList.add('fraction')
      node.operands.forEach((child, i) => {
        const part = document.createElement('span')
        part.className = `fraction-part ${i === 0 ? 'numerator' : 'denominator'}`
        part.append(visit(child, [...path, i]))
        wrapper.append(part)
      })
      return wrapper
    }
    if (node.kind === 'pow') {
      wrapper.classList.add('power-node')
      const base = visit(node.operands[0], [...path, 0])
      if (isOp(node.operands[0]) || (node.operands[0].kind === 'num' && node.operands[0].value < 0)) wrapper.append('(', base, ')')
      else wrapper.append(base)
      const exponent = document.createElement('sup')
      exponent.className = 'power-exponent'
      exponent.append(visit(node.operands[1], [...path, 1]))
      wrapper.append(exponent)
      return wrapper
    }
    wrapper.classList.add(node.kind === 'add' ? 'nested-addition' : 'product-node')
    node.operands.forEach((child, i) => {
      if (i) {
        const operator = document.createElement('span')
        operator.className = 'inline-operator expression-operator'
        operator.textContent = node.kind === 'add' ? '+' : '·'
        operator.setAttribute('aria-label', node.kind === 'add' ? 'Velg summen' : 'Velg produktet')
        wrapper.append(operator)
      }
      const rendered = visit(child, [...path, i])
      if (node.kind === 'mul' && (isOp(child, 'add') || isOp(child, 'div'))) wrapper.append('(', rendered, ')')
      else wrapper.append(rendered)
    })
    return wrapper
  }
  const row = document.createElement('div')
  row.className = 'expression-row'
  row.append(visit(root, []))
  return row
}
