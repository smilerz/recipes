import {computed, nextTick, Ref, ref, watch} from 'vue'

/**
 * Whether a dialog holds input that is not saved: its fields differ from how they were once it had opened (a default is not input).
 * `snapshot` returns the fields as plain data. A dialog that fills its fields in after it has opened (rows it loads) calls `markClean` when
 * they are in, so that is the starting point. Pass `dirty` to DialogShell, which asks before the dialog is closed.
 */
export function useUnsavedInput(open: Ref<boolean>, snapshot: () => unknown) {
    const start = ref<string | null>(null)
    const current = () => JSON.stringify(snapshot())

    function markClean() {
        start.value = current()
    }

    watch(open, async (isOpen) => {
        if (!isOpen) {
            start.value = null
            return
        }
        await nextTick()
        markClean()
    }, {immediate: true})

    const dirty = computed(() => open.value && start.value != null && current() !== start.value)
    return {dirty, markClean}
}
