// store/useRequestStore.js

import { create } from "zustand";

export const useRequestStore = create((set, get) => ({
  sentRequests: [],
  receivedRequests: [],

  setSentRequests: (list) => set({ sentRequests: list }),
  setReceivedRequests: (list) => set({ receivedRequests: list }),

  updateBooking: (booking) =>
    set((state) => ({
      sentRequests: state.sentRequests.map((b) =>
        b.id === booking.id ? { ...b, ...booking } : b
      ),
      receivedRequests: state.receivedRequests.map((b) =>
        b.id === booking.id ? { ...b, ...booking } : b
      ),
    })),

  removeBooking: (id) =>
    set((state) => ({
      sentRequests: state.sentRequests.filter((b) => b.id !== id),
      receivedRequests: state.receivedRequests.filter((b) => b.id !== id),
    })),
}));