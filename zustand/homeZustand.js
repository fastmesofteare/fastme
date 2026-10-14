// zustand/homeZustand.js
//
// Home-screen-only UI state. This is deliberately separate from
// store/useProviderStore.js: useProviderStore owns *server data*
// (providers, bookings, badges) and its own fetch/cache logic — that
// stays untouched. This store owns the *screen's local UI state* that
// used to be a long list of useState() calls at the top of home.js
// (search text, selected filters, which sheet/modal is open, promo
// carousel position, pagination, location dropdown state, etc).
//
// Why pull these into Zustand instead of leaving them as useState:
//   - home.js's render function was carrying 25+ useState calls; moving
//     the ones that don't need to live in React's per-render diffing
//     out of the component makes the component body easier to read.
//   - FlashList/Reanimated components (see FlashList/homeFlashList.js,
//     Reanimated/homeReanimated.js) can read/write this state directly
//     without prop-drilling every setter down through home.js.
//   - Selecting only the slice you need (e.g. `usePromoIndex`) avoids
//     re-rendering the whole screen when unrelated state changes.
//
// This intentionally holds UI state only — nothing here is fetched from
// Supabase or persisted to SQLite. (Search text, open/closed sheets, and
// scroll position have no business surviving a cold app restart.)
//
// Every generated setter below accepts either a plain value OR an
// updater function `(prev) => next` — exactly like useState's setter —
// so it's a drop-in replacement for existing call sites such as
// `setVisibleCount((v) => v + PAGE_SIZE)` or
// `setLocationMenuVisible((v) => !v)`.

import { create } from 'zustand';

const PAGE_SIZE = 10;

// Builds a useState-compatible setter for `key` on this store.
function setterFor(set, key) {
  return (valueOrUpdater) =>
    set((state) => ({
      [key]:
        typeof valueOrUpdater === 'function'
          ? valueOrUpdater(state[key])
          : valueOrUpdater,
    }));
}

export const useHomeStore = create((set, get) => ({
  // ============================================================
  // SEARCH & FILTERS
  // ============================================================
  topSearchQuery: '',
  setTopSearchQuery: setterFor(set, 'topSearchQuery'),

  selectedCategoryFilter: null,
  setSelectedCategoryFilter: setterFor(set, 'selectedCategoryFilter'),
  toggleCategoryFilter: (category) =>
    set((state) => ({
      selectedCategoryFilter:
        state.selectedCategoryFilter?.id === category?.id ? null : category,
      visibleCount: PAGE_SIZE,
    })),

  nearbyTab: 'active', // 'active' | 'online'
  setNearbyTab: setterFor(set, 'nearbyTab'),

  // ============================================================
  // PAGINATION ("Show me more")
  // ============================================================
  visibleCount: PAGE_SIZE,
  setVisibleCount: setterFor(set, 'visibleCount'),
  showMore: (totalCount) =>
    set((state) => ({
      visibleCount: Math.min(state.visibleCount + PAGE_SIZE, totalCount),
    })),
  resetVisibleCount: () => set({ visibleCount: PAGE_SIZE }),

  // ============================================================
  // PROMO CAROUSEL
  // ============================================================
  activePromoIndex: 0,
  setActivePromoIndex: setterFor(set, 'activePromoIndex'),

  // ============================================================
  // NOTIFICATIONS MODAL
  // ============================================================
  notificationsModalVisible: false,
  notificationsList: [],
  setNotificationsModalVisible: setterFor(set, 'notificationsModalVisible'),
  setNotificationsList: setterFor(set, 'notificationsList'),

  // ============================================================
  // BOOKING SHEET
  // ============================================================
  bookingTarget: null,
  bookingDescription: '',
  bookingSheetVisible: false,
  setBookingTarget: setterFor(set, 'bookingTarget'),
  setBookingDescription: setterFor(set, 'bookingDescription'),
  setBookingSheetVisible: setterFor(set, 'bookingSheetVisible'),
  openBookingSheet: (target, initialDescription = '') =>
    set({
      bookingTarget: target,
      bookingDescription: initialDescription,
      bookingSheetVisible: true,
    }),
  closeBookingSheet: () =>
    set({ bookingSheetVisible: false, bookingTarget: null, bookingDescription: '' }),

  // ============================================================
  // SEARCH SHEET (ProviderSearchSheet)
  // ============================================================
  searchSheetVisible: false,
  searchCandidates: [],
  searchRequestDescription: '',
  setSearchSheetVisible: setterFor(set, 'searchSheetVisible'),
  setSearchCandidates: setterFor(set, 'searchCandidates'),
  setSearchRequestDescription: setterFor(set, 'searchRequestDescription'),
  openSearchSheet: (candidates, description = '') =>
    set({
      searchSheetVisible: true,
      searchCandidates: candidates,
      searchRequestDescription: description,
    }),
  closeSearchSheet: () =>
    set({ searchSheetVisible: false, searchCandidates: [] }),

  // ============================================================
  // CATEGORIES MODAL / QUICK PROFILE
  // ============================================================
  showCategoriesModal: false,
  setShowCategoriesModal: setterFor(set, 'showCategoriesModal'),

  showQuickProfile: false,
  selectedProfile: null,
  setShowQuickProfile: setterFor(set, 'showQuickProfile'),
  setSelectedProfile: setterFor(set, 'selectedProfile'),
  openQuickProfile: (profile) =>
    set({ showQuickProfile: true, selectedProfile: profile }),
  closeQuickProfile: () =>
    set({ showQuickProfile: false, selectedProfile: null }),

  // ============================================================
  // LOCATION MENU / MODE
  // ============================================================
  locationMenuVisible: false,
  setLocationMenuVisible: setterFor(set, 'locationMenuVisible'),

  locationMatchMode: 'address', // 'address' | 'lga'
  setLocationMatchMode: setterFor(set, 'locationMatchMode'),

  fetchingCurrentLocation: false,
  setFetchingCurrentLocation: setterFor(set, 'fetchingCurrentLocation'),

  showMandatoryProfileModal: false,
  setShowMandatoryProfileModal: setterFor(set, 'showMandatoryProfileModal'),

  showLocationDisclosure: false,
  setShowLocationDisclosure: setterFor(set, 'showLocationDisclosure'),

  // ============================================================
  // HIRE ADDRESS SHEET
  // ============================================================
  hireAddressSheetVisible: false,
  manualAddressInput: '',
  setHireAddressSheetVisible: setterFor(set, 'hireAddressSheetVisible'),
  setManualAddressInput: setterFor(set, 'manualAddressInput'),
  openHireAddressSheet: () =>
    set({ hireAddressSheetVisible: true, manualAddressInput: '' }),
  closeHireAddressSheet: () =>
    set({ hireAddressSheetVisible: false, manualAddressInput: '' }),

  // ============================================================
  // RESET (call on logout so the next user doesn't inherit UI state)
  // ============================================================
  resetHomeUiState: () =>
    set({
      topSearchQuery: '',
      selectedCategoryFilter: null,
      nearbyTab: 'active',
      visibleCount: PAGE_SIZE,
      activePromoIndex: 0,
      notificationsModalVisible: false,
      notificationsList: [],
      bookingTarget: null,
      bookingDescription: '',
      bookingSheetVisible: false,
      searchSheetVisible: false,
      searchCandidates: [],
      searchRequestDescription: '',
      showCategoriesModal: false,
      showQuickProfile: false,
      selectedProfile: null,
      locationMenuVisible: false,
      fetchingCurrentLocation: false,
      showMandatoryProfileModal: false,
      showLocationDisclosure: false,
      hireAddressSheetVisible: false,
      manualAddressInput: '',
    }),
}));

// Convenience selector hooks — importing these instead of pulling the
// whole store keeps components from re-rendering on unrelated state
// changes (e.g. a component that only cares about the promo carousel
// won't re-render when topSearchQuery changes).
export const usePromoIndex = () =>
  useHomeStore((s) => [s.activePromoIndex, s.setActivePromoIndex]);

export const useVisibleCount = () =>
  useHomeStore((s) => [s.visibleCount, s.setVisibleCount, s.showMore]);

export const useCategoryFilter = () =>
  useHomeStore((s) => [s.selectedCategoryFilter, s.toggleCategoryFilter]);