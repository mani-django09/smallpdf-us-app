// Next 14's interactive lint setup does not discover the existing flat config.
const { FlatESLint } = require('eslint/use-at-your-own-risk')

async function main() {
  const lint = new FlatESLint({ overrideConfigFile: 'eslint.config.mjs' })
  const results = await lint.lintFiles(['pages/**/*.js', 'components/**/*.js', 'hooks/**/*.js', 'lib/**/*.js'])
  const formatter = await lint.loadFormatter('stylish')
  console.log(formatter.format(results))
  if (results.some(result => result.errorCount)) process.exitCode = 1
}

main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
