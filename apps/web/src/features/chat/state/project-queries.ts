import type { QueryClient } from '@tanstack/react-query'
import {
  getListProjectsQueryKey,
  getListProjectsQueryOptions,
  listProjects,
  updateProject,
  type Project,
  type UpdateProjectRequest,
} from '@/api'
import { clearLegacyProjectBadge, readProjectBadgeOverrides } from './project-badges'

export const projectListOptions = getListProjectsQueryOptions({
  query: {
    queryFn: async ({ signal }) => {
      const projects = await listProjects({ signal })
      const overrides = readProjectBadgeOverrides()
      for (const [index, project] of projects.entries()) {
        const legacy = overrides[project.id]
        if (!legacy) continue
        const patch: UpdateProjectRequest = {
          ...(legacy.abbr && !project.shortName ? { shortName: legacy.abbr } : {}),
          ...(legacy.hue && !project.color ? { color: legacy.hue } : {}),
        }
        try {
          if (Object.keys(patch).length)
            projects[index] = await updateProject(project.id, patch, { signal })
          clearLegacyProjectBadge(project.id, { shortName: legacy.abbr, color: legacy.hue })
        } catch {
          signal.throwIfAborted()
          // Keep the original preference for the next attempt if the write failed.
        }
      }
      return projects
    },
  },
})

export async function cacheProject(client: QueryClient, project: Project): Promise<void> {
  const queryKey = getListProjectsQueryKey()
  await client.cancelQueries({ queryKey, exact: true })
  client.setQueryData<Project[]>(queryKey, (projects = []) =>
    projects.some(({ id }) => id === project.id)
      ? projects.map((entry) => (entry.id === project.id ? project : entry))
      : [project, ...projects],
  )
  void client.invalidateQueries({ queryKey, exact: true })
}

export async function saveProject(
  client: QueryClient,
  id: string,
  patch: UpdateProjectRequest,
): Promise<Project> {
  await client.cancelQueries({ queryKey: getListProjectsQueryKey(), exact: true })
  const saved = await updateProject(id, patch)
  clearLegacyProjectBadge(id, patch)
  await cacheProject(client, saved)
  return saved
}

export async function removeProjectFromCache(client: QueryClient, id: string): Promise<void> {
  const queryKey = getListProjectsQueryKey()
  await client.cancelQueries({ queryKey, exact: true })
  clearLegacyProjectBadge(id, { shortName: null, color: null })
  client.setQueryData<Project[]>(queryKey, (projects = []) =>
    projects.filter((entry) => entry.id !== id),
  )
  void client.invalidateQueries({ queryKey, exact: true })
}

export function projectErrorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/u, '')
    : '暂时无法读取或保存项目，请重试'
}
