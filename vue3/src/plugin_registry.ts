import type {TandoorPlugin, PluginModule} from "@/types/Plugins.ts";

// Runtime plugin discovery. Kept OUT of src/types/Plugins.ts (which stays a
// pure-type module) so vite.config.ts can import the types without pulling this
// Vite-only `import.meta.glob` runtime into the tsconfig.node project.
const pluginModules = import.meta.glob<PluginModule>('@/plugins/*/plugin.ts', {eager: true})
/** the plugins of these modules; a module without one, or with a disabled one, is left out */
export function collectPlugins(modules: Partial<PluginModule>[]): TandoorPlugin[] {
    return modules.map(module => module.plugin).filter((plugin): plugin is TandoorPlugin => !!plugin && !plugin.disabled)
}

export const TANDOOR_PLUGINS = collectPlugins(Object.values(pluginModules))
