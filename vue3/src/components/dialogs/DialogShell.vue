<template>
    <!-- a sheet stops short of the top of the screen, so what is behind it stays in sight and can be tapped; a caller's max-height wins -->
    <component :is="props.sheet ? VBottomSheet : VDialog" v-model="open" :max-height="props.sheet ? SHEET_MAX_HEIGHT : undefined" v-bind="$attrs">
        <v-card ref="card" :loading="props.loading" :style="[dragStyle, bottomInsetStyle]"
                :class="{'dialog-shell__card--sheet': props.sheet, 'dialog-shell__card--no-footer': reachesScreenBottom && !hasFooter}"
                @input.capture="onFieldEdited" @change.capture="onFieldEdited">
            <!-- a sheet can be swiped away by this handle; tapping it closes the sheet too -->
            <div v-if="props.sheet" data-test="sheet-handle" class="sheet-handle" role="button" :aria-label="$t('Close')" @click="open = false"
                 @touchstart.passive="onDragStart" @touchmove="onDragMove" @touchend.passive="onDragEnd">
                <div class="sheet-handle__grip"></div>
            </div>
            <v-closable-card-title scroll-aware v-model="open" :title="props.title" :icon="props.icon" :sub-title="props.subTitle" :hide-close="props.hideClose">
                <template #content v-if="$slots.title">
                    <slot name="title"></slot>
                </template>
                <template #toolbar v-if="$slots.toolbar">
                    <slot name="toolbar"></slot>
                </template>
            </v-closable-card-title>
            <v-divider></v-divider>

            <v-card-text :class="props.flush ? 'pa-0' : 'px-6 text-body-medium'">
                <slot></slot>
            </v-card-text>

            <dialog-actions v-if="hasFooter">
                <slot name="actions-start"></slot>
                <v-spacer></v-spacer>
                <v-btn v-if="dismissMode !== 'none'" class="dialog-dismiss" variant="tonal" :disabled="props.dismissDisabled" @click="open = false">{{ dismissMode === 'close' ? $t('Close') : $t('Cancel') }}</v-btn>
                <slot name="actions"></slot>
            </dialog-actions>
        </v-card>
    </component>
    <action-confirm-dialog v-if="isDirty" ref="discardDialog"></action-confirm-dialog>
</template>

<script setup lang="ts">
import {VBottomSheet, VDialog} from 'vuetify/components'
/**
 * The container for a standard dialog: it owns the v-dialog and its card, a header (title, icon, close), the body and an optional footer.
 * A dialog supplies only its content (default slot) and its buttons (`actions` slot: the main action last; `actions-start` for what sits apart at
 * the far left, such as a Reset); the shell draws the Cancel (or Close) between them, see `dismiss`; tabs or a search box that belong to the header go in the
 * `toolbar` slot, under the title in the same bar.
 *
 * The card is what scrolls, and the shell hands it to the header and footer bars, which pin to it and, on mobile, step aside while the
 * content scrolls (see ScrollChromeBar). Everything else a v-dialog takes (activator, max-width, persistent, ...) is passed through.
 */
import {nextTick, computed, PropType, provide, ref, useAttrs, useSlots, watch} from 'vue'
import VClosableCardTitle from '@/components/dialogs/VClosableCardTitle.vue'
import DialogActions from '@/components/dialogs/DialogActions.vue'
import ActionConfirmDialog from '@/components/dialogs/ActionConfirmDialog.vue'
import {discardChangesQuestion} from '@/composables/useLeaveGuard'
import {useSaveShortcut} from '@/composables/useSaveShortcut'
import {useI18n} from 'vue-i18n'
import {DIALOG_EDITS_KEY} from '@/composables/useDialogEdits'
import {SCROLL_CHROME_PEEK_KEY, SCROLL_CHROME_SCROLLER_KEY} from '@/composables/useScrollChrome'

// the options of the v-dialog go on the dialog, not on the shell's root
defineOptions({inheritAttrs: false})

const props = defineProps({
    title: {type: String, default: ''},
    icon: {type: String, default: ''},
    subTitle: {type: String, default: ''},
    hideClose: {type: Boolean, default: false},
    loading: {type: Boolean, default: false},
    // full-bleed content (a preview, a help page) that brings its own spacing
    flush: {type: Boolean, default: false},
    /** whether the header and footer step aside on a phone; unset leaves the rule (they do when one of them has something in it and there
     * is more than 200px to scroll) */
    peek: {type: Boolean, default: undefined},
    /** a bottom sheet instead of a dialog: the same header, body and footer, sliding up from the bottom */
    sheet: {type: Boolean, default: false},
    /**
     * The one neutral button that leaves the dialog, drawn beside the actions so no dialog writes its own: `cancel` (a pending action is given up;
     * the default when the dialog has actions), `close` (nothing is pending: a Close, alone in the footer if there are no actions) or `none` (the
     * dialog has its own way out). The header's close button is always there as well, unless hide-close.
     */
    dismiss: {type: String as PropType<'cancel' | 'close' | 'none'>, default: undefined},
    /** the dismiss button is not usable (while an action that must not be walked away from runs) */
    dismissDisabled: {type: Boolean, default: false},
    /**
     * The dialog holds input that is not saved: every way out (Cancel, the close button, a click outside, Escape) asks first, as an editor does.
     * Unset, the shell notices the user's edits itself (typed text, and what the shared inputs report through useDialogEdits), except in a Close
     * dialog, where nothing is pending. Set, it decides:
     * true always asks, false never does (a search box, or a dialog that applies each change at once).
     */
    dirty: {type: Boolean, default: undefined},
})

const dialog = defineModel<boolean>({default: false})
const {t} = useI18n()
// while the dialog is open it is on top: Ctrl+S does not save an editor behind it
useSaveShortcut(undefined, dialog)

const discardDialog = ref<InstanceType<typeof ActionConfirmDialog> | null>(null)

// what the user entered since the dialog was opened, when the dialog does not say (see the dirty prop)
const edited = ref(false)
// a dialog whose way out is Close has nothing pending (a search, a share link, the options of an export), so there is nothing to give up
const isDirty = computed(() => props.dirty ?? (dismissMode.value !== 'close' && edited.value))
// for the dialog around the shell, which the shell does not provide to: it knows of a change the shell cannot see, or saved what was entered and stays open
defineExpose({markEdited: () => { edited.value = true }, markClean: () => { edited.value = false }})
provide(DIALOG_EDITS_KEY, {markEdited: () => { edited.value = true }, markClean: () => { edited.value = false }})
watch(dialog, opened => { if (opened) edited.value = false })

// typed text and ticked boxes reach the card as events; what is typed into a dropdown's search box only narrows its choices, it is not an edit
function onFieldEdited(event: Event) {
    if ((event.target as HTMLElement | null)?.closest('.v-autocomplete, .v-select, .v-combobox')) return
    edited.value = true
}
// what the header, the dismiss button, the handle and the dialog itself write to, so all of them ask when there is something to lose
const open = computed({
    get: () => dialog.value,
    set: (value: boolean) => {
        if (value) dialog.value = value
        else requestClose()
    },
})

// some fields (a date) only take what was typed once they are left, so leave the field before deciding whether there is something to lose
function requestClose() {
    const field = document.activeElement
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
        field.blur()
        nextTick(closeOrAsk)
    } else {
        closeOrAsk()
    }
}

async function closeOrAsk() {
    if (!isDirty.value) {
        dialog.value = false
        return
    }
    await nextTick()
    askToDiscard()
}

async function askToDiscard() {
    const discard = await discardDialog.value?.open(discardChangesQuestion(t))
    if (discard) dialog.value = false
}

const slots = useSlots()
const dismissMode = computed(() => props.dismiss ?? (slots.actions ? 'cancel' : 'none'))
const hasFooter = computed(() => !!slots.actions || !!slots['actions-start'] || dismissMode.value !== 'none')

// a scrollable dialog scrolls its body, not its card, which the bars follow: they would silently do nothing
if (import.meta.env.DEV && useAttrs().scrollable !== undefined) {
    console.warn('DialogShell: a scrollable dialog scrolls its body, so the header and footer bars of the shell do nothing; keep the dialog\'s own card for now')
}

// dvh, not vh: on an iPhone vh is the height with the browser's toolbars away, more than what is in sight while they show
const SHEET_MAX_HEIGHT = '80dvh'

// a sheet follows the finger on its handle, and closes when it is let go far enough down
const CLOSE_DISTANCE = 100
const dragStart = ref<number | null>(null)
const dragOffset = ref(0)
const dragStyle = computed(() => dragOffset.value > 0 ? {transform: `translateY(${dragOffset.value}px)`} : undefined)

// a sheet and a full-screen dialog reach the bottom edge of the screen, where a phone keeps a strip for itself (an iPhone's home indicator): the
// footer's buttons (see DialogActions), or the end of the card when there is no footer, are lifted by it. A dialog in the middle of the screen needs none.
const attrs = useAttrs()
const reachesScreenBottom = computed(() => props.sheet || (attrs.fullscreen !== undefined && attrs.fullscreen !== false))
const bottomInsetStyle = computed(() => (reachesScreenBottom.value ? {'--dialog-bottom-inset': 'env(safe-area-inset-bottom, 0px)'} : undefined))

function onDragStart(event: TouchEvent) {
    dragStart.value = event.touches[0]!.clientY
}

function onDragMove(event: TouchEvent) {
    if (dragStart.value != null) dragOffset.value = Math.max(0, event.touches[0]!.clientY - dragStart.value)
}

function onDragEnd() {
    if (dragOffset.value > CLOSE_DISTANCE) open.value = false
    dragStart.value = null
    dragOffset.value = 0
}

// the card only exists while the dialog is open, so the bars inside it are handed it as soon as it is there
const card = ref<{ $el: HTMLElement } | null>(null)
provide(SCROLL_CHROME_SCROLLER_KEY, computed(() => card.value?.$el ?? null))
provide(SCROLL_CHROME_PEEK_KEY, computed(() => props.peek))
</script>

<style scoped>
.dialog-shell__card--no-footer {
    padding-bottom: var(--dialog-bottom-inset, 0px);
}

/* the card is what scrolls: the handle stays at its top, and the header bar pins under it instead of over it */
.dialog-shell__card--sheet :deep(> .chrome-bar--top) {
    top: 24px;
}

.sheet-handle {
    position: sticky;
    top: 0;
    z-index: 4;
    flex: 0 0 24px;
    background: inherit;
    display: flex;
    align-items: center;
    justify-content: center;
    height: 24px;
    cursor: pointer;
    touch-action: none;
}

.sheet-handle__grip {
    width: 48px;
    height: 5px;
    border-radius: 3px;
    background: rgba(var(--v-theme-on-surface), 0.3);
}
</style>
