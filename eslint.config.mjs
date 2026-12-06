// ESLint flat config (ESLint 9+). Replaces .eslintrc.json ("extends": "next/core-web-vitals"):
// the same Next core-web-vitals set, now from eslint-config-next 16.
import { defineConfig, globalIgnores } from 'eslint/config'
import nextVitals from 'eslint-config-next/core-web-vitals'

export default defineConfig([
  ...nextVitals,
  // eslint-plugin-react-hooks 7 (eslint-config-next 16) React Compiler rules — set-state-in-effect, refs,
  // preserve-manual-memoization, purity — are errors again (launch checklist 1.76: every warning fixed, 6 Dec).
  globalIgnores(['.next/**', 'node_modules/**', 'out/**', 'build/**', 'next-env.d.ts']),
])
