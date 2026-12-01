<template>
    <v-select v-model="scopeList" :items="items" :label="$t('TokenScopes')" item-title="title" item-value="value"
              :item-props="(item: ScopeItem) => ({subtitle: item.subtitle})" multiple chips closable-chips></v-select>
</template>

<script setup lang="ts">
import {computed} from 'vue'
import {useI18n} from 'vue-i18n'
import {TOKEN_SCOPES} from '@/utils/access_token_utils'

/** the scopes of a token, kept as one space-separated string */
const model = defineModel<string>({default: ''})

type ScopeItem = { value: string, title: string, subtitle: string }

const {t} = useI18n()

const scopeList = computed({
    get: () => model.value.split(/\s+/).filter(Boolean),
    set: (scopes: string[]) => { model.value = scopes.join(' ') },
})

/** the scopes the server defines, then any other the token already holds (an app's sign-in adds one), so editing a token never drops it */
const items = computed<ScopeItem[]>(() => {
    const known = TOKEN_SCOPES.map(s => ({value: s.scope, title: t(s.nameKey), subtitle: t(s.helpKey)}))
    const others = scopeList.value.filter(scope => !TOKEN_SCOPES.some(s => s.scope === scope)).map(scope => ({value: scope, title: scope, subtitle: ''}))
    return [...known, ...others]
})
</script>
