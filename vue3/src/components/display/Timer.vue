<template>
    <v-progress-linear :model-value="timerProgress" color="primary" height="5"></v-progress-linear>
    <v-alert :color="timerColor" class="rounded-0" variant="tonal">
        <v-alert-title><i class="fas fa-stopwatch mr-1"></i> {{ Duration.fromMillis(durationSeconds * 1000).toFormat('hh:mm:ss') }}</v-alert-title>
        {{$t('FinishedAt')}} {{ formatFinishTime(durationSeconds) }}
        <template #close>
            <v-btn-group divided>
                <v-btn width="40" @click="changeTimer(-60)"><i class="fas fa-minus"></i>1</v-btn>
                <v-btn width="40" @click="changeTimer(+60)"><i class="fas fa-plus"></i>1</v-btn>
                <v-btn width="40" @click="timerRunning = !timerRunning"><i class="fas fa-fw" :class="{'fa-pause': timerRunning, 'fa-play': !timerRunning}"></i></v-btn>
                <v-btn width="40" @click="stopTimer()"><i class="fas fa-stop"></i></v-btn>
            </v-btn-group>
        </template>
    </v-alert>
</template>

<script setup lang="ts">
import {useI18n} from "vue-i18n";

const emit = defineEmits(['stop'])

import {computed, onBeforeUnmount, onMounted, ref, watch} from "vue";
import {DateTime, Duration} from "luxon";

const props = defineProps({
    seconds: {type: Number, required: true}
})

const {t} = useI18n()

const initialDurationSeconds = ref(props.seconds)
const durationSeconds = ref(initialDurationSeconds.value)
const timerRunning = ref(true)

// the time left is read from the clock, not counted in ticks: a hidden tab or a screen that is off gets few ticks or none
let deadline = Date.now() + props.seconds * 1000 // when a running timer ends
let pausedMs = 0 // what was left when it was paused

const remainingMs = () => timerRunning.value ? Math.max(0, deadline - Date.now()) : pausedMs

function setRemaining(ms: number) {
    if (timerRunning.value) deadline = Date.now() + ms
    else pausedMs = ms
    durationSeconds.value = Math.ceil(ms / 1000)
}

// sync: the clock is read at the moment the button is pressed
watch(timerRunning, running => {
    if (running) deadline = Date.now() + pausedMs
    else pausedMs = Math.max(0, deadline - Date.now())
    durationSeconds.value = Math.ceil(remainingMs() / 1000)
}, {flush: 'sync'})

/**
 * Change timer color based on if the timer has time left or if its finished
 */
let timerColor = computed(() => {
    return (durationSeconds.value > 0) ? 'primary' : 'warning'
})

/**
 * calculate timer progress based on initial time and remaining time
 */
const timerProgress = computed(() => {
    if (initialDurationSeconds.value == 0) {
        return 100
    }
    return (1 - (durationSeconds.value / initialDurationSeconds.value)) * 100
})

let interval: number | undefined

/**
 * lifecycle hook onMounted
 * start interval running the timer
 */
onMounted(() => {
    // several times a second, so a tick that comes a little early or late does not hold a second on screen for two
    interval = window.setInterval(() => {
        if (timerRunning.value) durationSeconds.value = Math.ceil(remainingMs() / 1000)
    }, 250)
})

onBeforeUnmount(() => window.clearInterval(interval))

/**
 * utility function to change the timer duration
 * also changes initial duration to keep progress correct
 * @param seconds number of seconds to change (positive to add time, negative to remove time)
 */
function changeTimer(seconds: number) {
    setRemaining(Math.max(0, remainingMs() + seconds * 1000))
    initialDurationSeconds.value = Math.max(0, initialDurationSeconds.value + seconds)
}

/**
 * stops the timer emitting the stop event and resetting the time to time initially passed via prop so it can be started again
 */
function stopTimer() {
    setRemaining(props.seconds * 1000)
    initialDurationSeconds.value = props.seconds
    emit('stop')
}

/**
* formats when the timer ends: its deadline while running, otherwise this many seconds from now
* displays the time in "hh:mm" format and adds a "+Xd" suffix if the target day differs from today
*/
function formatFinishTime(durationSeconds: number): string {
    const now = DateTime.now()
    // a running timer ends at its deadline, which may already be past; a paused one would end this long after now
    const target = timerRunning.value ? DateTime.fromMillis(deadline) : now.plus({ seconds: durationSeconds })
    let timeString = target.toLocaleString(DateTime.TIME_SIMPLE)
    const daysDifference = Math.floor(
        target.startOf('day').diff(now.startOf('day'), 'days').days
    )
    if (daysDifference >= 1) {
        const label = daysDifference === 1 ? t('Day') : t('Days');
        timeString += ` +${daysDifference} ${label}`;
    }
    return timeString
}

</script>

<style scoped>

</style>
