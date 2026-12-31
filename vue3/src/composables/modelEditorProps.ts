import type {PropType} from "vue"

/** What a record editor is given: the item or the id of the one to edit, the defaults of a new one, and whether it is shown in a dialog. */
export function modelEditorProps<T>() {
    return {
        item: {type: Object as PropType<T>, required: false, default: null},
        itemId: {type: [Number, String] as PropType<number | string>, required: false, default: undefined},
        itemDefaults: {type: Object as PropType<T>, required: false, default: () => ({} as T)},
        dialog: {type: Boolean, default: false},
    }
}

/** What a record editor says to the page or dialog around it. */
export const modelEditorEmits = ['create', 'save', 'delete', 'close', 'changedState']
