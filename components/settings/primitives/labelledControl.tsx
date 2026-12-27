import { cloneElement, createElement, Fragment, isValidElement, type ReactElement, type ReactNode } from 'react'
import { Input } from './Input'
import { Select } from './Select'
import { Textarea } from './Textarea'

type Control = ReactElement<{ id?: string; 'aria-label'?: string; 'aria-labelledby'?: string }>

const CONTROLS: unknown[] = ['input', 'select', 'textarea', Input, Select, Textarea]

const needsLabel = (child: unknown): child is Control => {
  if (!isValidElement(child) || !CONTROLS.includes(child.type)) return false
  const { props } = child as Control
  return !props.id && !props['aria-label'] && !props['aria-labelledby']
}

/**
 * The one control of a labelled field gets the id its label points at: a screen reader then says the label, and a
 * click on the label lands in the field. A group, two controls, or a control with its own name stay as they are
 * (`htmlFor` is then undefined).
 */
export function labelledControl(children: ReactNode, id: string): { htmlFor?: string; control: ReactNode } {
  if (needsLabel(children)) return { htmlFor: id, control: cloneElement(children, { id }) }
  if (Array.isArray(children) && children.filter(needsLabel).length === 1) {
    const named = children.map((child) => (needsLabel(child) ? cloneElement(child, { id }) : child))
    return { htmlFor: id, control: createElement(Fragment, null, ...named) }
  }
  return { control: children }
}
