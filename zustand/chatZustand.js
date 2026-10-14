// zustand/chatZustand.js
//
// Chat-screen-only UI state, following the same split as
// zustand/homeZustand.js: this store owns transient UI state that used
// to be scattered useState() calls in ChatListScreen.js and
// ChatScreen.js. It does NOT own:
//   - server data (conversations, messages, user profiles, unread
//     counts) — those stay in the screens' own state/data layer, same
//     as Home keeps its provider dataset out of Zustand
//   - persistent cache — that's Sqlite/chatSqlite.js
//   - list rendering — that's FlashList/chatFlashList.js
//
// Every setter accepts either a plain value or an updater function
// `(prev) => next`, so it's a drop-in replacement for existing
// `setInput((v) => ...)`-style call sites.

import { create } from 'zustand';

const CONVERSATIONS_PAGE_SIZE = 5;

function setterFor(set, key) {
  return (valueOrUpdater) =>
    set((state) => ({
      [key]:
        typeof valueOrUpdater === 'function'
          ? valueOrUpdater(state[key])
          : valueOrUpdater,
    }));
}

export const useChatStore = create((set, get) => ({
  // ============================================================
  // CHAT LIST SCREEN
  // ============================================================
  isSearching: false,
  setIsSearching: setterFor(set, 'isSearching'),

  searchQuery: '',
  setSearchQuery: setterFor(set, 'searchQuery'),

  refreshing: false,
  setRefreshing: setterFor(set, 'refreshing'),

  visibleCount: CONVERSATIONS_PAGE_SIZE,
  setVisibleCount: setterFor(set, 'visibleCount'),
  showMoreConversations: (totalCount) =>
    set((state) => ({
      visibleCount: Math.min(
        state.visibleCount + CONVERSATIONS_PAGE_SIZE,
        totalCount
      ),
    })),

  resetChatListUiState: () =>
    set({
      isSearching: false,
      searchQuery: '',
      refreshing: false,
      visibleCount: CONVERSATIONS_PAGE_SIZE,
    }),

  // ============================================================
  // CHAT SCREEN (single conversation)
  // ============================================================
  input: '',
  setInput: setterFor(set, 'input'),

  inputHeight: 40,
  setInputHeight: setterFor(set, 'inputHeight'),

  selectedImage: null,
  setSelectedImage: setterFor(set, 'selectedImage'),

  isSending: false,
  setIsSending: setterFor(set, 'isSending'),

  hasMoreHistory: true,
  setHasMoreHistory: setterFor(set, 'hasMoreHistory'),

  loadingOlder: false,
  setLoadingOlder: setterFor(set, 'loadingOlder'),

  // Reset when leaving a conversation (unmount) so reopening a
  // different chat — or logging out — never inherits a stale draft,
  // stuck "sending" flag, or leftover image preview from the last one.
  resetChatScreenUiState: () =>
    set({
      input: '',
      inputHeight: 40,
      selectedImage: null,
      isSending: false,
      hasMoreHistory: true,
      loadingOlder: false,
    }),
}));

// Convenience selector hooks, same pattern as homeZustand's
// usePromoIndex/useVisibleCount — importing these instead of the whole
// store avoids re-rendering components that only care about one slice.
export const useChatListPaging = () =>
  useChatStore((s) => [
    s.visibleCount,
    s.setVisibleCount,
    s.showMoreConversations,
  ]);

export const useChatComposer = () =>
  useChatStore((s) => [
    s.input,
    s.setInput,
    s.inputHeight,
    s.setInputHeight,
    s.isSending,
    s.setIsSending,
  ]);