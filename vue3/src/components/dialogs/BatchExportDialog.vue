<template>
    <dialog-shell v-model="dialog" max-width="400px" :title="$t('Export')" :loading="loading">
        <p>{{ $t('BatchExportSummary', {count: props.items.length}) }}</p>
        <p v-if="exportLog.id && !exportLog.running">
            {{ $t('ExportedRecipesCount', {count: exportLog.exportedRecipes ?? 0}) }}
        </p>

        <template #actions>
            <v-btn
                v-if="!exportLog.id || exportLog.running"
                color="success" prepend-icon="$create"
                :loading="loading" :disabled="props.items.length < 1"
                @click="doExport()"
            >
                {{ $t('Export') }}
            </v-btn>
            <v-btn
                v-else
                color="success"
                data-test="batch-export-download"
                :href="useDjangoUrls().getDjangoUrl(`export-file/${exportLog.id}`)"
            >
                {{ $t('Download') }}
            </v-btn>
        </template>
    </dialog-shell>
</template>

<script setup lang="ts">
import {PropType, ref, watch} from 'vue'
import {ApiApi, ExportLog, RecipeOverview, RecipeSimple} from '@/openapi'
import {useDjangoUrls} from '@/composables/useDjangoUrls'
import {ErrorMessageType, useMessageStore} from '@/stores/MessageStore'
import DialogShell from '@/components/dialogs/DialogShell.vue'
import {pollWhileRunning} from "@/composables/usePolling.ts";

const props = defineProps({
    items: {type: Array as PropType<Array<RecipeOverview>>, required: true},
})

const dialog = defineModel<boolean>({default: false})
const loading = ref(false)
const exportLog = ref({} as ExportLog)

/** counts how often the dialog was opened: what was asked for before the latest opening is nobody's any more */
let opening = 0

/** reset so re-opening the dialog on a new selection starts a fresh export, not a stale one */
watch(dialog, (newValue, oldValue) => {
    if (!oldValue && newValue) {
        opening++
        exportLog.value = {} as ExportLog
        loading.value = false
    }
})

function doExport() {
    const api = new ApiApi()
    const askedIn = opening
    loading.value = true

    api.apiExportCreate({
        exportRequest: {all: false, type: 'LDJSON', recipes: props.items as unknown as RecipeSimple[], customFilter: null},
    }).then(r => {
        if (askedIn !== opening) return
        exportLog.value = r
        pollExportLog()
    }).catch(err => {
        if (askedIn !== opening) return
        loading.value = false
        useMessageStore().addError(ErrorMessageType.CREATE_ERROR, err)
    })
}

function pollExportLog() {
    const id = exportLog.value.id!
    // nobody waits for an export any more once the dialog is closed, or was opened again for another one
    const wanted = () => !!dialog.value && exportLog.value.id === id

    pollWhileRunning(async () => wanted() ? new ApiApi().apiExportLogRetrieve({id}) : {running: false} as ExportLog, r => {
        if (!wanted()) return
        exportLog.value = r
        if (!r.running) {
            loading.value = false
        }
    }, err => {
        if (!wanted()) return
        loading.value = false
        useMessageStore().addError(ErrorMessageType.FETCH_ERROR, err)
    })
}
</script>
