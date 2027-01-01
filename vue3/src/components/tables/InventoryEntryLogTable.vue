<template>

    <request-state v-if="logRead.state === 'error'" :request="logRead" :empty="!items.length" inline></request-state>

    <v-data-table-server
        return-object
        @update:options="loadItems"
        :items="items"
        :items-length="itemCount"
        :loading="tableLoading"
        :headers="tableHeaders"
        :page="page"
        :items-per-page="pageSize"
        disable-sort
        :hide-default-header="mobile"
    >

        <!-- mobile: the 4-5 column table doesn't fit narrow viewports without clipping
             (#39) - collapse each row into a single stacked cell and drop the header instead -->
        <template v-if="mobile" #item="{item}">
            <tr>
                <td :colspan="tableHeaders.length" class="py-2">
                    <div class="d-flex justify-space-between align-center">
                        <div>
                            <v-chip label size="small" color="success" v-if="item.bookingType == 'add'">{{ $t('Added') }}</v-chip>
                            <v-chip label size="small" color="error" v-else-if="item.bookingType == 'remove'">{{ $t('Removed') }}</v-chip>
                            <v-chip label size="small" color="info" v-else>{{ $t('Moved') }}</v-chip>
                            <div class="text-body-small text-medium-emphasis mt-1">{{ DateTime.fromJSDate(item.createdAt).toLocaleString(DateTime.DATE_MED) }}</div>
                        </div>
                        <div class="text-end">
                            <div>
                                <template v-if="item.oldAmount != item.newAmount">{{ $n(item.oldAmount ?? 0) }} <i class="fa-solid fa-arrow-right"></i> {{ $n(item.newAmount ?? 0) }}</template>
                                <template v-else>{{ $n(item.newAmount ?? 0) }}</template>
                            </div>
                            <div class="text-body-small text-medium-emphasis">
                                <template v-if="item.oldInventoryLocation.id != item.newInventoryLocation.id">{{ item.oldInventoryLocation.name }} <i class="fa-solid fa-arrow-right"></i> {{ item.newInventoryLocation.name }}</template>
                                <template v-else>{{ item.newInventoryLocation.name }}</template>
                            </div>
                        </div>
                    </div>
                </td>
            </tr>
        </template>

        <template #item.bookingType="{item}">
            <v-chip label color="success" v-if="item.bookingType == 'add'">{{ $t('Added') }}</v-chip>
            <v-chip label color="error" v-else-if="item.bookingType == 'remove'">{{ $t('Removed') }}</v-chip>
            <v-chip label color="info" v-else>{{ $t('Moved') }}</v-chip>
        </template>

        <template #item.createdAt="{item}">
            {{ DateTime.fromJSDate(item.createdAt).toLocaleString(DateTime.DATETIME_MED) }}
        </template>

        <template #item.amount="{item}">
            <template v-if="item.oldAmount != item.newAmount">
                {{ $n(item.oldAmount ?? 0) }} <i class="fa-solid fa-arrow-right"></i> {{ $n(item.newAmount ?? 0) }}
            </template>
            <template v-else>
                {{ $n(item.newAmount ?? 0) }}
            </template>
        </template>

        <template #item.location="{item}">
            <template v-if="item.oldInventoryLocation.id != item.newInventoryLocation.id">
                {{ item.oldInventoryLocation.name }} <i class="fa-solid fa-arrow-right"></i> {{ item.newInventoryLocation.name }}
            </template>
            <template v-else>
                {{ item.newInventoryLocation.name }}
            </template>
        </template>

        <!-- the paging is the shared bar (below), not the table's -->
        <template #bottom></template>
    </v-data-table-server>

    <pagination-bar :page="page" :items-length="itemCount" :items-per-page="pageSize"
                    @update:page="loadItems({page: $event, itemsPerPage: pageSize})"></pagination-bar>
</template>

<script setup lang="ts">
import PaginationBar from '@/components/common/PaginationBar.vue'
import {computed, PropType, ref, watch} from "vue";
import {ApiInventoryLogListRequest, InventoryEntry, InventoryLog} from "@/openapi";
import {api} from "@/api/client";
import {DateTime} from "luxon";
import {VDataTableUpdateOptions} from "@/vuetify.ts";
import RequestState from "@/components/common/RequestState.vue";
import {useApiRequest} from "@/composables/useApiRequest";
import {useI18n} from "vue-i18n";
import {useDisplay} from "vuetify";

const {t} = useI18n()
const {mobile} = useDisplay()

const props = defineProps({
    inventoryEntry: {type: Object as PropType<InventoryEntry>, required: false},
    updateTrigger: {type: Boolean, required: false},
})

const logRead = useApiRequest((_signal, parameters: ApiInventoryLogListRequest) => api().apiInventoryLogList(parameters))
const tableLoading = computed(() => logRead.state === 'loading')

const items = computed<InventoryLog[]>(() => logRead.data?.results ?? [])
const itemCount = computed(() => logRead.data?.count ?? 0)
const page = ref(1)
const pageSize = ref(10)


const tableHeaders = computed(() => {
    let headers = [
        {title: t('BookingType'), key: 'bookingType'},
        {title: t('Date'), key: 'createdAt'},

    ]

    if (!props.inventoryEntry) {
        headers.push({title: t('Food'), key: 'entry.food.name'})
    }

    headers.push({title: t('Amount'), key: 'amount'})
    headers.push({title: t('InventoryLocation'), key: 'location'})

    return headers
})

watch(() => props.updateTrigger, () => {
    loadItems({page: 1, itemsPerPage: pageSize.value})
})

/**
 * load logs for selected inventory entry
 */
function loadItems(options: VDataTableUpdateOptions) {
    page.value = options.page
    if (options.itemsPerPage != null) {
        pageSize.value = options.itemsPerPage
    }

    let parameters = {page: page.value, pageSize: pageSize.value} as ApiInventoryLogListRequest
    if (props.inventoryEntry) {
        parameters.entryId = props.inventoryEntry.id!
    }

    logRead.run(parameters)
}

</script>

<style scoped>

</style>