// Lists the keys of src/locales/en.json that nothing in src refers to. Report only: it changes nothing and fails nothing.
//
// A key counts as used when its name appears in quotes anywhere under src (outside the locale files). A key that is built at run
// time (`$t('Meal_' + type)`) is not seen, so check a listed key before deleting it. Deleting a key also means deleting it from
// every other locale file. Run it with `yarn unused-keys`.
import {readFileSync, readdirSync, statSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

function sourceFiles(directory) {
    return readdirSync(directory).flatMap(name => {
        const path = join(directory, name)
        if (statSync(path).isDirectory()) return name === 'locales' || name === 'openapi' ? [] : sourceFiles(path)
        return /\.(vue|ts|js|mjs)$/.test(name) ? [path] : []
    })
}

const keys = Object.keys(JSON.parse(readFileSync(join(root, 'src/locales/en.json'), 'utf8')))
const text = sourceFiles(join(root, 'src')).map(file => readFileSync(file, 'utf8')).join('\n')
const unused = keys.filter(key => !['\'', '"', '`'].some(quote => text.includes(quote + key + quote)))

console.log(unused.join('\n'))
console.log(`\n${unused.length} of ${keys.length} keys in en.json are not referred to by name (dynamic keys are not seen)`)
