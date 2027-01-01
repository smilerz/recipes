<template>
    <dialog-shell v-model="listDialog" dismiss="close" max-width="70vw" min-height="80vh" :activator="activator" :title="$t('Messages')">
        <h4>{{ $t('Filter') }}</h4>

        <v-text-field
            class="mt-2"
            v-model="search"
            :label="$t('Search')"
            prepend-inner-icon="$search"
            clearable
            hide-details
            single-line
        ></v-text-field>

        <v-btn-toggle
            class="mt-2"
            v-model="typeFilter"
            variant="outlined"
            divided
            multiple>
            <v-btn :value="MessageType.SUCCESS">
                <v-icon icon="fa-regular fa-eye" color="success" class="me-2"></v-icon>
                {{$t('Success')}}
            </v-btn>
            <v-btn :value="MessageType.INFO">
                <v-icon icon="fa-regular fa-eye" color="info" class="me-2"></v-icon>
                {{$t('Information')}}
            </v-btn>
            <v-btn :value="MessageType.WARNING">
                <v-icon icon="fa-regular fa-eye" color="warning" class="me-2"></v-icon>
                {{$t('Warning')}}
            </v-btn>
            <v-btn :value="MessageType.ERROR">
                <v-icon icon="fa-regular fa-eye" color="error" class="me-2"></v-icon>
                {{$t('Error')}}
            </v-btn>
        </v-btn-toggle>

        <v-data-table
            :headers="tableHeaders"
            :items="displayItems"
            :sort-by="sortBy"
            v-model:page="page"
            :items-per-page="pageSize"
        >

            <template v-slot:item.createdAt="{ value }">
                {{ DateTime.fromSeconds(value).toLocaleString(DateTime.DATETIME_MED) }}
            </template>

            <template v-slot:item.type="{ value }">
                <v-chip :color="value">
                    {{ value }}
                </v-chip>
            </template>

            <template v-slot:item.msg="{ value }">
                <b v-if="value.title">{{ value.title }}<br/></b>
                {{ value.text }}
            </template>

            <template v-slot:item.actions="{ item }">
                <div class="d-flex justify-end ga-1">
                    <v-btn icon="$search" variant="plain" size="small" :aria-label="$t('Details')" :title="$t('Details')"
                           @click="showDetailDialog = true; detailItem = item"></v-btn>
                    <btn-copy variant="plain" color="" size="small" :aria-label="$t('Copy')" :title="$t('Copy')"
                              :copy-value="JSON.stringify({'type': item.type, 'createdAt': item.createdAt, 'msg': item.msg, 'data': item.data})"></btn-copy>
                </div>
            </template>

            <template #bottom>
                <pagination-bar :pinned="false" :page="page" :items-length="displayItems.length" :items-per-page="pageSize" @update:page="page = $event"></pagination-bar>
            </template>
        </v-data-table>

        <template #actions>
            <v-btn @click="deleteAll()" color="error">{{$t('Delete_All')}}</v-btn>
        </template>
    </dialog-shell>

    <dialog-shell v-model="showDetailDialog" dismiss="close" max-width="50vw">
        <template #title>
            {{$t('Created')}} <small>{{ DateTime.fromSeconds(detailItem.createdAt).toLocaleString(DateTime.DATETIME_MED) }}</small>
        </template>

        <v-label>{{ $t('Type')}}</v-label>
        <br/>
        <v-chip :color="detailItem.type">{{ detailItem.type }}</v-chip>
        <br/>

        <v-label class="mt-2">{{$t('Messages')}}</v-label>
        <br/>
        <b v-if="detailItem.msg.title">{{ detailItem.msg.title }}<br/></b>
        <span class="text-pre">{{ detailItem.msg.text }}</span>
        <br/>

        <v-label class="mt-2">{{ $t('Information')}}</v-label>
        <pre style="white-space: pre-wrap;" v-if="detailItem.data != null">{{ detailItem.data }}</pre>
    </dialog-shell>

    <action-confirm-dialog ref="confirmDialog" />
</template>

<script setup lang="ts">
import PaginationBar from '@/components/common/PaginationBar.vue'
import DialogShell from '@/components/dialogs/DialogShell.vue'
import {computed, ref, watch} from 'vue'
import {Message, MessageType, useMessageStore} from "@/stores/MessageStore";
import {DateTime} from "luxon";
import {useI18n} from "vue-i18n";
import BtnCopy from "@/components/buttons/BtnCopy.vue";
import ActionConfirmDialog from "@/components/dialogs/ActionConfirmDialog.vue";
import {useDeleteConfirm} from "@/composables/useDeleteConfirm";

const {t} = useI18n()
const {confirmDialog, askDelete} = useDeleteConfirm()

async function deleteAll() {
    if (await askDelete(t('Messages'))) useMessageStore().deleteAllMessages()
}

const props = defineProps({
    activator: {default: 'parent'}
})

/**
 * loads messages from store and filters them according to the selected message types and the search text
 */
const displayItems = computed(() => {
    let items = [] as Message[]
    useMessageStore().messages.forEach(m => {
        if (typeFilter.value.includes(m.type) && matchesSearch(m)) {
            items.push(m)
        }
    })
    return items
})

/**
 * a message is found by its type, its title or its text (the message column holds an object, which the table cannot search itself)
 */
function matchesSearch(message: Message): boolean {
    const words = `${message.type} ${message.msg?.title ?? ''} ${message.msg?.text ?? ''}`.toLowerCase()
    return words.includes((search.value ?? '').toLowerCase())
}

const sortBy = ref([{key: 'createdAt', order: 'desc' as const}])
const search = ref('')
const tableHeaders = ref([
    {title: t('Type'), key: 'type'},
    {title: t('Created'), key: 'createdAt'},
    {title: t('Message'), key: 'msg'},
    {title: t('Actions'), key: 'actions', align: 'end' as const},
])
const typeFilter = ref([MessageType.SUCCESS, MessageType.INFO, MessageType.WARNING, MessageType.ERROR])
const detailItem = ref({} as Message)
const showDetailDialog = ref(false)
const listDialog = ref(false)

const page = ref(1)
const pageSize = 10
// a different selection of messages starts at its first page
watch([search, typeFilter], () => page.value = 1)

</script>


<style scoped>

</style>