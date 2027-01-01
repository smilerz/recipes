<template>
    <dialog-shell ref="shell" v-model="dialog" max-width="600px" :title="$t('CreateUser')" :icon="TUserSpace.icon" :loading="loading">
        <v-form @submit.prevent="createUser">
            <v-text-field v-model="username" :label="$t('Username')" autocomplete="off" data-test="create-user-username"></v-text-field>
            <v-text-field v-model="password" :label="$t('Password')" autocomplete="new-password" data-test="create-user-password"
                          :type="showPassword ? 'text' : 'password'"
                          :append-inner-icon="showPassword ? 'fa-solid fa-eye-slash' : 'fa-solid fa-eye'"
                          @click:append-inner="showPassword = !showPassword"></v-text-field>
            <v-text-field v-model="email" :label="$t('Email')" type="email" autocomplete="off" data-test="create-user-email"></v-text-field>
            <v-select v-model="group" @update:model-value="shell?.markEdited()" :label="$t('Group')" :items="groups" data-test="create-user-group"></v-select>
            <!-- the Create button sits outside the form; without a submit button inside it, Enter in a field would do nothing -->
            <button type="submit" class="d-none" tabindex="-1" aria-hidden="true"></button>
        </v-form>

        <template #actions>
            <v-btn color="success" :loading="loading" :disabled="!canSubmit" data-test="create-user-submit" @click="createUser">{{ $t('Create') }}</v-btn>
        </template>
    </dialog-shell>
</template>

<script setup lang="ts">
import {computed, ref, watch} from "vue";
import {useI18n} from "vue-i18n";
import {GroupEnum, UserSpaceCreateUser} from "@/openapi";
import {api} from "@/api/client";
import {TUserSpace} from "@/types/Models.ts";
import {ErrorMessageType, MessageType, useMessageStore} from "@/stores/MessageStore.ts";
import DialogShell from '@/components/dialogs/DialogShell.vue'

const emit = defineEmits(['created'])

const {t} = useI18n()

const dialog = defineModel<boolean>({default: false})

const username = ref('')
const password = ref('')
const email = ref('')
const group = ref<GroupEnum>(GroupEnum.User)
const showPassword = ref(false)
const loading = ref(false)

// a choice in the list fires no event the shell can see
const shell = ref<InstanceType<typeof DialogShell> | null>(null)

const groups = [
    {title: t('Guest'), value: GroupEnum.Guest},
    {title: t('User'), value: GroupEnum.User},
    {title: t('Admin'), value: GroupEnum.Admin},
]

const canSubmit = computed(() => username.value.trim() !== '' && password.value !== '' && !loading.value)

// a closed dialog must not keep the last password around
watch(dialog, (open) => {
    if (!open) {
        username.value = ''
        password.value = ''
        email.value = ''
        group.value = GroupEnum.User
        showPassword.value = false
    }
})

/**
 * create the user; the server validates the password and reports why it refuses one
 */
function createUser() {
    if (!canSubmit.value) return

    const request: UserSpaceCreateUser = {username: username.value.trim(), password: password.value, group: group.value}
    if (email.value.trim() !== '') request.email = email.value.trim()

    loading.value = true
    api().apiUserSpaceCreateUserCreate({userSpaceCreateUser: request}).then(() => {
        useMessageStore().addMessage(MessageType.SUCCESS, t('UserCreated'), 5000)
        emit('created')
        dialog.value = false
    }).catch(err => {
        useMessageStore().addError(ErrorMessageType.CREATE_ERROR, err)
    }).finally(() => {
        loading.value = false
    })
}
</script>
