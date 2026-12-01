import { create } from 'zustand'

type WorkspaceState = {
  selectedId: string
  activeSpeaker: string
  setSelectedId: (id: string) => void
  toggleSelectedId: (id: string) => void
  setActiveSpeaker: (speaker: string) => void
  reset: () => void
}

export const useWorkspaceStore = create<WorkspaceState>((set) => ({
  selectedId: '',
  activeSpeaker: 'ALL',
  setSelectedId: (selectedId) => set({ selectedId }),
  toggleSelectedId: (id) => set((state) => ({ selectedId: state.selectedId === id ? '' : id })),
  setActiveSpeaker: (activeSpeaker) => set({ activeSpeaker }),
  reset: () => set({ selectedId: '', activeSpeaker: 'ALL' }),
}))
