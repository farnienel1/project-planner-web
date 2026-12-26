import test from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import Route, { generateStaticParams } from '../../app/in-app/[page]/page'

test('the legal pages the phone apps open have no way to the prices, the trial, sign up or a store', async () => {
  const pages = generateStaticParams().map(({ page }) => page)
  assert.deepEqual(pages, ['privacy', 'terms', 'processors'])
  for (const page of pages) {
    const html = renderToStaticMarkup(await Route({ params: Promise.resolve({ page }) }))
    assert.match(html, /<h1>/)
    const links = Array.from(html.matchAll(/href="([^"]*)"/g), (match) => match[1])
    for (const link of links) assert.match(link, /^(#lg\d+|mailto:.+|\/in-app\/(privacy|terms))$/, `${page}: ${link}`)
    assert.doesNotMatch(html, /Start free trial|See our pricing/)
  }
  await assert.rejects(async () => Route({ params: Promise.resolve({ page: 'pricing' }) }))
})
