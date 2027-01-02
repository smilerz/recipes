<template>
    <v-app>
        <!-- the strip a phone keeps at the top of its screen (status bar, notch) is reserved here, once, as the first row of the layout: the app
             bars, drawers, page and snackbar all stack below it through the layout's own top value -->
        <v-system-bar v-if="safeTop > 0 && !useUserPreferenceStore().isPrintMode" :order="-1" :height="safeTop" class="app-safe-top d-print-none" aria-hidden="true"
                      :color="useUserPreferenceStore().isAuthenticated ? useUserPreferenceStore().navBarColor : 'tandoor'"></v-system-bar>
        <v-app-bar color="tandoor" flat density="comfortable" v-if="!useUserPreferenceStore().isAuthenticated && !useUserPreferenceStore().isPrintMode">

        </v-app-bar>
        <v-app-bar :color="useUserPreferenceStore().navBarColor"
                   flat density="comfortable" v-if="useUserPreferenceStore().isAuthenticated && !useUserPreferenceStore().isPrintMode"
                   :absolute="!useUserPreferenceStore().userSettings.navSticky"
                   :scroll-behavior="useUserPreferenceStore().userSettings.navSticky ? 'elevate' : ''">
            <router-link :to="{ name: 'StartPage', params: {} }">
                <v-img src="../../assets/brand_logo.svg" width="140px" class="ms-2"
                       v-if="useUserPreferenceStore().userSettings.navShowLogo && !useUserPreferenceStore().activeSpace.navLogo"></v-img>
                <v-img :src="useUserPreferenceStore().activeSpace.navLogo?.preview" width="140px" class="ms-2"
                       v-if="useUserPreferenceStore().userSettings.navShowLogo && useUserPreferenceStore().activeSpace.navLogo != undefined"></v-img>
            </router-link>


            <v-spacer></v-spacer>
            <global-search-dialog></global-search-dialog>
            <v-btn :aria-label="$t('Add')" :title="$t('Add')" icon="$create" class="d-print-none">
                <v-icon icon="$create" class="fa-fw"></v-icon>
                <v-menu activator="parent">
                    <v-list>
                        <v-list-item prepend-icon="$create" :to="{ name: 'ModelEditPage', params: {model: 'recipe'} }">{{ $t('Create Recipe') }}</v-list-item>
                        <v-list-item prepend-icon="fa-solid fa-globe" :to="{ name: 'RecipeImportPage', params: {} }">{{ $t('Import Recipe') }}</v-list-item>
                    </v-list>
                </v-menu>
            </v-btn>

            <v-avatar color="primary" class="me-2 cursor-pointer d-print-none">
                <v-img v-if="useUserPreferenceStore().userSettings.image?.preview" :src="useUserPreferenceStore().userSettings.image?.preview" />
                <span v-else>{{ useUserPreferenceStore().userSettings.user.displayName.charAt(0) }}</span>
                <v-menu activator="parent">

                    <v-list density="compact">
                        <menu-user-info></menu-user-info>
                        <v-divider></v-divider>

                        <template v-for="(item, idx) in useNavigation().getUserNavigation()" :key="`user-nav-${idx}`">
                            <v-divider v-if="item.component === VDivider"></v-divider>
                            <component v-else :is="item.component" :prepend-icon="item.prependIcon" :title="item.title" :to="item.to" :href="item.href" @click="item.onClick"></component>
                        </template>
                    </v-list>
                </v-menu>
            </v-avatar>

        </v-app-bar>
        <v-app-bar color="info"
                   v-if="useUserPreferenceStore().isAuthenticated && useUserPreferenceStore().activeSpace.maxRecipes == 10 && useUserPreferenceStore().serverSettings.hosted">
            <p class="text-center w-100">
                {{ $t('HostedFreeVersion') }}
                <v-btn color="primary" size="small" variant="flat" :to="{name: 'EnterpriseSettingsBillingSubscription'}">{{ $t('UpgradeNow') }}</v-btn>
            </p>
        </v-app-bar>
        <v-app-bar color="warning" v-if="useUserPreferenceStore().isAuthenticated && isSpaceAboveLimit(useUserPreferenceStore().activeSpace)">
            <p class="text-center w-100">
                {{ $t('SpaceLimitExceeded') }}
                <v-btn color="primary" size="small" variant="flat" :to="{name: 'SpaceSettings'}">{{ $t('SpaceSettings') }}</v-btn>
            </p>
        </v-app-bar>

        <v-app-bar color="info" density="compact" v-if="useUserPreferenceStore().isAuthenticated && useUserPreferenceStore().activeSpace.message != '' && !useUserPreferenceStore().isPrintMode">
            <p class="text-center w-100">
                {{ useUserPreferenceStore().activeSpace.message }}
            </p>
        </v-app-bar>

        <v-main class="app-main">
            <router-view></router-view>
        </v-main>

        <!-- completely hide in print mode because setting d-print-node keeps layout -->
        <v-navigation-drawer v-if="!mobile && useUserPreferenceStore().isAuthenticated && !useUserPreferenceStore().isPrintMode" class="app-nav-drawer" :width="256 + safeLeft">
            <v-list>
                <menu-user-info></menu-user-info>
                <v-divider></v-divider>
                <component :is="item.component" v-bind="{prependIcon: item.prependIcon, title: item.title, to: item.to, href: item.href, onClick: item.onClick}" :key="item.title" v-for="item in useNavigation().getNavigationDrawer()"></component>

            </v-list>

            <template #append>
                <v-list nav>
                    <v-list-item prepend-icon="fas fa-sliders" :title="$t('Settings')" :to="{ name: 'SettingsPage', params: {} }"></v-list-item>
                    <v-list-item prepend-icon="fa-solid fa-heart" link>
                        Tandoor {{ useUserPreferenceStore().serverSettings.version }}
                        <help-dialog></help-dialog>
                    </v-list-item>
                </v-list>
            </template>

        </v-navigation-drawer>

        <v-bottom-navigation ref="bottomNav" grow class="app-bottom-nav" :class="{'app-bottom-nav--at-edge': bottomNavAtEdge}" :style="bottomNavStyle" @focusin="expandBottomNav" v-if="useUserPreferenceStore().isAuthenticated && mobile && !useUserPreferenceStore().isPrintMode">
            <v-btn v-for="page in BOTTOM_NAV_PAGES" :key="page.route" :value="page.route" :to="{ name: page.route }">
                <v-icon :icon="page.icon"></v-icon>
            </v-btn>

            <v-btn value="nearby">
                <v-icon icon="fa-fw fas fa-bars"></v-icon>
                <v-bottom-sheet activator="parent" close-on-content-click>
                    <v-list nav class="app-sheet-list">
                        <component :is="item.component" v-bind="{prependIcon: item.prependIcon, title: item.title, to: item.to, href: item.href, onClick: item.onClick}" :key="item.title" v-for="item in useNavigation().getBottomNavigation()"></component>
                    </v-list>
                </v-bottom-sheet>
            </v-btn>
        </v-bottom-navigation>
        <!-- the strip a phone keeps at the bottom of its screen (an iPhone's home indicator) is reserved here, once, as the last row of the layout: the
             bottom navigation, the page bars and the floating buttons all stack above it through the layout's own bottom value -->
        <v-footer v-if="mobile && safeBottom > 0 && !useUserPreferenceStore().isPrintMode" app :order="-1" :height="safeBottom" color="background" class="app-safe-bottom d-print-none"
                  aria-hidden="true"></v-footer>
        <scroll-peek-button v-if="useUserPreferenceStore().isAuthenticated && mobile && !useUserPreferenceStore().isPrintMode" data-test="nav-peek" class="app-nav-peek d-print-none" aria-expanded="false"
                            edge="bottom" :shown="bottomNavCollapsed && pageBottomButtons === 0" @click="openBottomNav"></scroll-peek-button>

        <v-snackbar-queued
            :vertical="true"
            location="top center"
        ></v-snackbar-queued>

        <recipe-view-settings-drawer v-if="useUserPreferenceStore().isAuthenticated" />

    </v-app>

</template>

<script lang="ts" setup>
import GlobalSearchDialog from "@/components/inputs/GlobalSearchDialog.vue"
import RecipeViewSettingsDrawer from "@/components/inputs/RecipeViewSettingsDrawer.vue"

import {useDisplay, useLocale} from "vuetify"
import {VDivider} from "vuetify/components"
import {toVuetifyLocale} from "@/vuetify"
import VSnackbarQueued from "@/components/display/VSnackbarQueued.vue";
import {useUserPreferenceStore} from "@/stores/UserPreferenceStore";
import {computed, nextTick, onMounted, ref, watch} from "vue";
import {setupPageAfterStart} from "@/utils/setup_pages";
import {bottomNavOffset, useScrollChrome, showPageBars, pageBottomButtons, pagePeek} from "@/composables/useScrollChrome";
import {BOTTOM_NAV_PAGES, currentPageName} from "@/utils/bottom_nav";
import ScrollPeekButton from '@/components/common/ScrollPeekButton.vue'
import {usePrefersReducedMotion} from "@/composables/usePrefersReducedMotion";
import {useSafeAreaBottom, useSafeAreaInset} from "@/composables/useSafeAreaBottom";
import {isSpaceAboveLimit} from "@/utils/logic_utils";
import {useTitle} from "@vueuse/core";
import HelpDialog from "@/components/dialogs/HelpDialog.vue";
import {useNavigation} from "@/composables/useNavigation.ts";
import {useRouter, useRoute} from "vue-router";
import {useI18n} from "vue-i18n";
import {useRecipeViewSettings} from '@/composables/useRecipeViewSettings'
import MenuUserInfo from "@/components/display/MenuUserInfo.vue";

const {mobile} = useDisplay()
const safeBottom = useSafeAreaBottom()
const safeTop = useSafeAreaInset('top')
const safeLeft = useSafeAreaInset('left')

// on a phone the bottom navigation goes and comes with the header and footer of the page. It does not count by itself: with nothing in
// those it stays. It keeps its place in the layout, so the page does not change height while it moves.
const reduceMotion = usePrefersReducedMotion()
const bottomNav = ref<{ $el: HTMLElement } | null>(null)
const bottomNavElement = computed(() => bottomNav.value?.$el ?? null)
const {hidden: bottomNavHidden, collapsed: bottomNavCollapsed, atEdge: bottomNavAtEdge, expand: expandBottomNav} = useScrollChrome(
    bottomNavElement, 'bottom', () => mobile.value && !reduceMotion.value, undefined, () => bottomNavElement.value?.offsetHeight || 56, {counts: false},
)
watch(bottomNavHidden, offset => bottomNavOffset.value = offset)

/** the navigation's own peek button: it must not keep focus once it has hidden itself */
function openBottomNav() {
    showPageBars()
    nextTick(() => bottomNavElement.value?.querySelector<HTMLElement>('a[href], button')?.focus({preventScroll: true}))
}
const bottomNavStyle = computed(() => (bottomNavHidden.value > 0 ? {transform: `translateY(${bottomNavHidden.value}px)`} : undefined))
const {t} = useI18n()

const title = useTitle()
const router = useRouter()
const route = useRoute()
const {isOpen: recipeSettingsOpen} = useRecipeViewSettings()

// a page can say for itself whether its bars step aside; whichever it is, it starts with them shown
watch(() => route.path, () => {
    currentPageName.value = route.name as string | undefined
    pagePeek.value = route.meta.peek as boolean | undefined
    showPageBars()
}, {immediate: true})
watch(() => route.name, (name) => {
    if (name !== 'RecipeViewPage') recipeSettingsOpen.value = false
})

onMounted(() => {
    useUserPreferenceStore().init().then(() => {
        if (useUserPreferenceStore().activeSpace.spaceSetupCompleted != undefined && !useUserPreferenceStore().activeSpace.spaceSetupCompleted) {
            router.push({name: 'WelcomePage'})
        }
    })


    const {current} = useLocale()
    let locale = document.querySelector('html')!.getAttribute('lang')
    if (locale != null) {
        current.value = toVuetifyLocale(locale.toLowerCase())
    }
})

/**
 * global title update handler, might be overridden by page specific handlers
 */
router.afterEach((to, from) => {
    if (to.name == 'StartPage') {
        const preferences = useUserPreferenceStore()
        const page = setupPageAfterStart({
            initCompleted: preferences.initCompleted,
            spaceSetupCompleted: !!preferences.activeSpace?.spaceSetupCompleted,
            householdSetupCompleted: !!preferences.activeSpace?.householdSetupCompleted,
            createdById: preferences.activeSpace?.createdBy?.id,
            userId: preferences.userSettings.user?.id,
            hasHousehold: preferences.activeUserSpace?.household != null,
        })
        if (page) router.push({name: page})
    }
    nextTick(() => {
        if (to.meta.title) {
            title.value = t(to.meta.title as string)
        } else {
            title.value = 'Tandoor'
        }
    })
})

</script>

<style>
/* a double tap is two taps, not a zoom: the browser waits and zooms on the second, which also delays the first. Pinching still zooms */
html {
    touch-action: manipulation;
}

/* a menu or dialog closes on a click on its backdrop, and iOS gives a tap no click on an element that does not look clickable */
@media (hover: none) {
    .v-overlay__scrim {
        cursor: pointer;
        -webkit-tap-highlight-color: transparent;
    }
}

/* the fade of the clipped side of anything that scrolls sideways (the toolbar rows, the shopping tabs): used as a mask-image */
:root {
    /* the width of a page's container (set once, in vuetify.ts) */
    --page-max-width: 1400px;
    --side-fade: 96px;
    --side-fade-right: linear-gradient(to right, black calc(100% - var(--side-fade)), transparent);
    --side-fade-left: linear-gradient(to left, black calc(100% - var(--side-fade)), transparent);
    --side-fade-both: linear-gradient(to right, transparent, black var(--side-fade), black calc(100% - var(--side-fade)), transparent);
}

/* the bottom navigation goes and comes over Vuetify's layout motion; at the end of the content it is there at once, as a footer is */
.app-bottom-nav {
    transition: transform 0.2s cubic-bezier(0.4, 0, 0.2, 1);
}

.app-bottom-nav--at-edge {
    transition: none;
}


.v-theme--dark {

    a:not([class]) {
        color: #b98766;
        text-decoration: none;
        background-color: transparent
    }

    a:hover {
        color: #fff;
        text-decoration: none
    }

    a:not([href]):not([tabindex]), a:not([href]):not([tabindex]):focus, a:not([href]):not([tabindex]):hover {
        color: inherit;
        text-decoration: none
    }

    a:not([href]):not([tabindex]):focus {
        outline: 0
    }

    /* Meal-Plan */

    .cv-header {
        background-color: #303030 !important;
    }

    .cv-weeknumber, .cv-header-day {
        background-color: #303030 !important;
        color: #fff !important;
    }

    .cv-day.past {
        background-color: #333333 !important;
    }

    .cv-day.today {
        background-color: rgba(185, 135, 102, 0.2) !important;
    }

    .cv-day.outsideOfMonth {
        background-color: #0d0d0d !important;
    }

    .cv-item {
        background-color: #4E4E4E !important;
    }

    .d01 .cv-day-number {
        background-color: #b98766 !important;
    }

    /* mavon-editor link/image dialog */

    .add-image-link {
        background-color: #212121 !important;
        color: #fff !important;
    }

    .add-image-link > i {
        color: rgba(255, 255, 255, 0.7) !important;
    }

    .add-image-link .input-wrapper {
        border-color: #555 !important;
    }

    .add-image-link .input-wrapper input {
        background-color: #212121 !important;
        color: #fff !important;
    }

    .add-image-link .op-btn {
        color: #fff !important;
    }

    /* mavon-editor dark mode — container + toolbar */

    .v-note-wrapper {
        background-color: #212121 !important;
        border-color: #555 !important;
    }

    .v-note-wrapper .v-note-op {
        background-color: #303030 !important;
        border-bottom-color: #555 !important;
    }

    /* mavon-editor dark mode — toolbar icons */

    .v-note-wrapper .op-icon {
        color: rgba(255, 255, 255, 0.7) !important;
    }

    .v-note-wrapper .op-icon:hover {
        color: #fff !important;
        background-color: rgba(255, 255, 255, 0.1) !important;
    }

    .v-note-wrapper .op-icon.selected {
        color: #fff !important;
        background-color: rgba(255, 255, 255, 0.15) !important;
    }

    .v-note-wrapper .op-icon-divider {
        border-left-color: #555 !important;
    }

    /* mavon-editor dark mode — textarea and wrappers */

    .auto-textarea-input,
    .content-input-wrapper,
    .auto-textarea-wrapper {
        color: #e0e0e0 !important;
        background-color: #212121 !important;
    }

    .v-note-wrapper .v-show-content,
    .v-note-wrapper .v-show-content-html,
    .v-note-wrapper .v-note-read-model {
        background-color: #212121 !important;
    }

    .v-note-wrapper .v-note-navigation-wrapper {
        background-color: rgba(33, 33, 33, 0.98) !important;
    }

    .v-note-wrapper .op-header.popup-dropdown {
        background-color: #303030 !important;
        border-color: #555 !important;
        box-shadow: 0 2px 12px rgba(0, 0, 0, 0.3) !important;
    }

    /* mavon-editor dark mode — preview panel */

    .v-note-wrapper .markdown-body {
        color: #e0e0e0 !important;
    }

    .v-note-wrapper .markdown-body a {
        color: #b98766 !important;
    }

    .v-note-wrapper .markdown-body h1,
    .v-note-wrapper .markdown-body h2 {
        border-bottom-color: #555 !important;
    }

    .v-note-wrapper .markdown-body h6 {
        color: #999 !important;
    }

    .v-note-wrapper .markdown-body hr {
        background-color: #555 !important;
    }

    .v-note-wrapper .markdown-body blockquote {
        color: #999 !important;
        border-left-color: #555 !important;
        background-color: rgba(255, 255, 255, 0.05) !important;
    }

    .v-note-wrapper .markdown-body table tr {
        background-color: #212121 !important;
        border-top-color: #555 !important;
    }

    .v-note-wrapper .markdown-body table tr:nth-child(2n) {
        background-color: #2a2a2a !important;
    }

    .v-note-wrapper .markdown-body table td,
    .v-note-wrapper .markdown-body table th {
        border-color: #555 !important;
    }

    .v-note-wrapper .markdown-body code {
        background-color: rgba(255, 255, 255, 0.1) !important;
        color: #e0e0e0 !important;
    }

    .v-note-wrapper .markdown-body .highlight pre,
    .v-note-wrapper .markdown-body pre {
        background-color: #2a2a2a !important;
        color: #e0e0e0 !important;
    }

    .v-note-wrapper .markdown-body kbd {
        color: #e0e0e0 !important;
        background-color: #333 !important;
        border-color: #555 !important;
        box-shadow: inset 0 -1px 0 #444 !important;
    }

    .v-note-wrapper .markdown-body img {
        background-color: transparent !important;
    }

    /* mavon-editor dark mode — dropdown menus */

    .v-note-wrapper .op-icon.dropdown-wrapper .dropdown-item {
        color: #e0e0e0 !important;
        background-color: #303030 !important;
    }

    .v-note-wrapper .op-icon.dropdown-wrapper .dropdown-item:hover {
        color: #fff !important;
        background-color: #424242 !important;
    }

    /* mavon-editor dark mode — scrollbar */

    .v-note-wrapper .scroll-style::-webkit-scrollbar {
        background-color: #333 !important;
    }

    .v-note-wrapper .scroll-style::-webkit-scrollbar-thumb {
        background-color: #555 !important;
    }

    /* markdown display (read-only view in StepView) */

    .markdown-body {
        color: #e0e0e0 !important;
    }

    .markdown-body a {
        color: #b98766 !important;
    }

    .markdown-body blockquote {
        background: rgba(255, 255, 255, 0.05) !important;
        border-left-color: #555 !important;
    }

    .markdown-body code {
        background-color: rgba(255, 255, 255, 0.1) !important;
        color: #e0e0e0 !important;
    }
}

.v-theme--light {
    a:not([class]) {
        color: #b98766;
        text-decoration: none;
        background-color: transparent
    }

    a:hover {
        color: #000;
        text-decoration: none
    }

    a:not([href]):not([tabindex]), a:not([href]):not([tabindex]):focus, a:not([href]):not([tabindex]):hover {
        color: inherit;
        text-decoration: none
    }

    a:not([href]):not([tabindex]):focus {
        outline: 0
    }

}

/*
 * Vuetify 4.0.6 emits .text-X / .bg-X theme color rules into
 * <style id="vuetify-theme-stylesheet"> wrapped in @layer
 * vuetify-utilities { @layer theme-base } without !important. The
 * unlayered .v-application { color: ... } rule wins the cascade,
 * so v-switch / v-checkbox color="primary" applies bg-primary to
 * the thumb but the rule loses and the on-state stays grey.
 * Re-assert each rule unlayered with !important. Drop when Vuetify
 * reinstates !important on the layered rules.
 */
.text-primary { color: rgb(var(--v-theme-primary)) !important; }
.text-secondary { color: rgb(var(--v-theme-secondary)) !important; }
.text-success { color: rgb(var(--v-theme-success)) !important; }
.text-warning { color: rgb(var(--v-theme-warning)) !important; }
.text-error { color: rgb(var(--v-theme-error)) !important; }
.text-info { color: rgb(var(--v-theme-info)) !important; }
.bg-primary { background-color: rgb(var(--v-theme-primary)) !important; color: rgb(var(--v-theme-on-primary)) !important; }
.bg-secondary { background-color: rgb(var(--v-theme-secondary)) !important; color: rgb(var(--v-theme-on-secondary)) !important; }
.bg-success { background-color: rgb(var(--v-theme-success)) !important; color: rgb(var(--v-theme-on-success)) !important; }
.bg-warning { background-color: rgb(var(--v-theme-warning)) !important; color: rgb(var(--v-theme-on-warning)) !important; }
.bg-error { background-color: rgb(var(--v-theme-error)) !important; color: rgb(var(--v-theme-on-error)) !important; }
.bg-info { background-color: rgb(var(--v-theme-info)) !important; color: rgb(var(--v-theme-on-info)) !important; }

/*
 * Disabled buttons as Material draws them: grey whatever their own colour (label 38%, a filled button's background 12% of the text colour).
 * Vuetify keeps the theme colour under a dark veil, which reads as another enabled colour. The class chain outweighs the .bg-X/.text-X above.
 */
.v-btn.v-btn.v-btn--disabled { opacity: 1; color: rgba(var(--v-theme-on-surface), .38) !important; }
.v-btn.v-btn.v-btn--disabled.v-btn--variant-elevated,
.v-btn.v-btn.v-btn--disabled.v-btn--variant-flat { background-color: rgba(var(--v-theme-on-surface), .12) !important; }
.v-btn.v-btn.v-btn--disabled > .v-btn__overlay { opacity: 0; }

/* the navigation's peek button sits where a page bar's would */
.v-application .chrome-bar__compact.app-nav-peek {
    position: fixed;
    z-index: 1005;
    /* it is fixed to the screen, not placed by the layout: above the strip the layout keeps at the bottom */
    bottom: calc(6px + env(safe-area-inset-bottom, 0px));
    left: calc(6px + env(safe-area-inset-left, 0px));
}

/* the strips at the top and sides of a phone screen (status bar, notch, rounded corners). All of this is 0 where the screen keeps none. The top
   one is reserved in the layout (app-safe-top); what is fixed to the screen outside the layout, and the sides, are handled here */
.app-safe-top.v-system-bar {
    padding: 0;
}

.v-app-bar .v-toolbar__content {
    padding-left: env(safe-area-inset-left, 0px);
    padding-right: env(safe-area-inset-right, 0px);
}

.app-bottom-nav .v-bottom-navigation__content {
    padding-left: env(safe-area-inset-left, 0px);
    padding-right: env(safe-area-inset-right, 0px);
}

/* a drawer beside the page already takes its side's strip, so the larger of the two, not the sum */
.v-main.app-main {
    padding-left: max(var(--v-layout-left, 0px), env(safe-area-inset-left, 0px));
    padding-right: max(var(--v-layout-right, 0px), env(safe-area-inset-right, 0px));
}

.app-nav-drawer.v-navigation-drawer {
    padding-left: env(safe-area-inset-left, 0px);
}

.v-navigation-drawer.v-navigation-drawer--right {
    padding-right: env(safe-area-inset-right, 0px);
}

/* a border is outside what a card scrolls: its content and pinned header never run under the status bar or the notch */
.v-dialog--fullscreen > .v-overlay__content > .v-card,
.v-dialog--fullscreen > .v-overlay__content > form > .v-card {
    border-style: solid;
    border-color: rgb(var(--v-theme-surface));
    border-width: env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px) 0 env(safe-area-inset-left, 0px);
}

.v-bottom-sheet > .v-bottom-sheet__content.v-overlay__content > .v-card {
    border-style: solid;
    border-color: rgb(var(--v-theme-surface));
    border-width: 0 env(safe-area-inset-right, 0px) 0 env(safe-area-inset-left, 0px);
}

/* Vuetify keeps 48px of the screen free around a dialog (24px above and below a centred one), which is less than a notch */
.v-bottom-sheet > .v-bottom-sheet__content.v-overlay__content {
    max-height: calc(100% - max(48px, env(safe-area-inset-top, 0px)));
}

.v-dialog:not(.v-dialog--fullscreen):not(.v-bottom-sheet) > .v-overlay__content {
    max-height: calc(100% - 2 * max(24px, env(safe-area-inset-top, 0px)));
}

/* a snackbar is padded by the layout's top, which holds the strip; Vuetify would add the strip a second time */
.v-snackbar.v-snackbar--top {
    --v-snackbar-mobile-notch: 0px;
}

.app-safe-bottom.v-footer {
    min-height: 0;
    padding: 0;
    border: 0;
}

/* the navigation's menu is a sheet over the layout, so it clears the strip the layout keeps at the bottom by itself */
.app-sheet-list.v-list {
    padding-left: calc(8px + env(safe-area-inset-left, 0px));
    padding-right: calc(8px + env(safe-area-inset-right, 0px));
    padding-bottom: calc(8px + env(safe-area-inset-bottom, 0px));
}

</style>
