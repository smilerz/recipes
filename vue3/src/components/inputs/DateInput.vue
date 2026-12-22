<template>
    <!-- the listeners sit on a wrapper that takes no space, in the capture phase, so they see the keystroke before the field's own date mask does -->
    <div class="date-input" @beforeinput.capture="onBeforeInput" @input.capture="onInput" @paste.capture="onPaste" @focusout.capture="onFocusOut">
        <v-date-input :key="remount" v-bind="$attrs" v-model="model" @update:model-value="markEdited()">
            <template v-for="(_, name) in $slots" #[name]="slotProps">
                <slot :name="name" v-bind="slotProps ?? {}"></slot>
            </template>
        </v-date-input>
    </div>
</template>

<script setup lang="ts">
/**
 * The Vuetify date field, which also takes a date typed or pasted the ISO way (2026-12-20).
 * The field's own mask reads typed digits in the order of the locale (12/20/2026), so the digits of an ISO year landed in its month and day.
 * Typing a year-first date is recognised by four digits followed by a dash: from there the field is typed as plain text until the date is complete.
 * Everything else, including the locale order, is left to the Vuetify field.
 */
import {ref} from 'vue'
import {VDateInput} from 'vuetify/components'
import {acceptIsoChar, parseIsoDate} from '@/utils/iso_date_typing'
import {useDialogEdits} from '@/composables/useDialogEdits'

defineOptions({inheritAttrs: false})

const model = defineModel<any>()
// a day chosen in the calendar fires no event the page can see; the dialog around the field is told (a prefill never reaches this, only the user does)
const {markEdited} = useDialogEdits()

const isoText = ref<string | null>(null) // the ISO date being typed, null while the Vuetify field is the one taking the keystrokes
let digitsTyped = '' // the digits typed in a row into the Vuetify field, to know when four of them are a year
const remount = ref(0) // a new key makes the Vuetify field show the date again

function takeOver(e: Event) {
    e.preventDefault()
    e.stopImmediatePropagation()
}

function isTextBox(e: Event): boolean {
    return (e.target as HTMLElement | null)?.tagName === 'INPUT'
}

function showIsoText(el: HTMLInputElement, text: string | null) {
    isoText.value = text
    el.value = text ?? ''
}

function commit(date: Date) {
    isoText.value = null
    digitsTyped = ''
    model.value = date
}

function onBeforeInput(e: InputEvent) {
    if (!isTextBox(e)) return
    const {inputType, data} = e
    const el = e.target as HTMLInputElement

    if (isoText.value !== null) {
        takeOver(e)
        if (inputType === 'insertText' && data) {
            const next = acceptIsoChar(isoText.value, data)
            if (next === null) return
            showIsoText(el, next)
            const date = parseIsoDate(next)
            if (date) commit(date)
        } else if (inputType === 'deleteContentBackward') {
            const next = isoText.value.slice(0, -1)
            showIsoText(el, next === '' ? null : next)
        }
        return
    }

    if (inputType !== 'insertText' || !data) return
    const replacesAll = el.selectionStart === 0 && el.selectionEnd === el.value.length
    if (el.value === '' || replacesAll) digitsTyped = ''

    if (data === '-' && /^\d{4}$/.test(digitsTyped)) {
        takeOver(e)
        showIsoText(el, digitsTyped + '-')
        return
    }
    digitsTyped = /^\d$/.test(data) ? digitsTyped + data : ''
}

// a browser sends no input event for a keystroke that was cancelled; this keeps the Vuetify field out of it either way
function onInput(e: Event) {
    if (isoText.value !== null && isTextBox(e)) e.stopImmediatePropagation()
}

function onPaste(e: ClipboardEvent) {
    if (!isTextBox(e)) return
    const date = parseIsoDate(e.clipboardData?.getData('text') ?? '')
    if (!date) return
    takeOver(e)
    commit(date)
}

// a date that was started and not finished is dropped and the field shows what it had before
function onFocusOut() {
    digitsTyped = ''
    if (isoText.value === null) return
    isoText.value = null
    remount.value++
}
</script>

<style scoped>
.date-input {
    display: contents;
}
</style>
