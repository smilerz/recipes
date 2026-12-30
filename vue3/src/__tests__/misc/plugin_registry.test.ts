import {describe, it, expect} from 'vitest'
import {collectPlugins} from '@/plugin_registry'

describe('plugin registry', () => {
    it('leaves out a module without a plugin and a disabled one', () => {
        const plugins = collectPlugins([{plugin: {name: 'a'}}, {}, {plugin: {name: 'b', disabled: true}}] as any)

        expect(plugins.map(p => p.name)).toEqual(['a'])
    })
})
