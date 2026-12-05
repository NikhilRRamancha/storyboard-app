import { createContext, useContext } from 'react'

export type Workspace = { id: string; name: string; isAdmin: boolean; isPersonal: boolean }
export type WorkspaceList = { workspaces: Workspace[]; invitations: { id: string; name: string }[] }
export type WorkspaceSelection = {
  selected: Workspace | undefined
  setSelectedId: (id: string) => void
  data: WorkspaceList | undefined
  error: Error | null
  loading: boolean
}

export const WorkspaceContext = createContext<WorkspaceSelection | null>(null)

export function useWorkspaceSelection() {
  const context = useContext(WorkspaceContext)
  if (!context) throw new Error('WorkspaceProvider is required.')
  return context
}
