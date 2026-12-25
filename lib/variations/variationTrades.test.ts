import { test } from 'node:test'
import assert from 'node:assert/strict'
import { VARIATION_STANDARD_TRADES, variationTradeOptions } from '@/lib/canonical'

test('variation trades keep the iOS standard order and sort custom names', () => {
  const options = variationTradeOptions(['Welder', '  zulu fitter  ', 'Alpha mate', 'Electrician', ''])
  assert.equal(options[0], 'Electrician')
  assert.equal(options[VARIATION_STANDARD_TRADES.length - 1], 'Labourer')
  assert.deepEqual(options.slice(VARIATION_STANDARD_TRADES.length), ['Alpha mate', 'zulu fitter'])
})
