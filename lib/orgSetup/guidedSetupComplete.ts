import type { GuidedSetupData } from '@/components/setup/GuidedOrgSetup'

/** True when the guided wizard collected enough to write a first project. */
export function hasRequiredGuidedProject(guidedData: GuidedSetupData): boolean {
  const project = guidedData.project
  const clientName = project.clientName.trim() || guidedData.client.name.trim()
  return Boolean(
    project.jobNumber.trim() &&
      project.siteName.trim() &&
      project.startDate &&
      project.endDate &&
      clientName
  )
}

export type GuidedSetupPart = 'project' | 'client' | 'subcontractor' | 'wholesaler' | 'qualification' | 'jobType'

/** Which parts of the set-up hold enough to be saved. Each stands on its own: a skipped project never drops the others. */
export function guidedSetupParts(guidedData: GuidedSetupData): Record<GuidedSetupPart, boolean> {
  return {
    project: hasRequiredGuidedProject(guidedData),
    client: Boolean(guidedData.client.name.trim()),
    subcontractor: Boolean(guidedData.subcontractor.name.trim() && guidedData.subcontractor.tradeType.trim()),
    wholesaler: Boolean(guidedData.wholesaler.name.trim()),
    qualification: Boolean(guidedData.qualification.name.trim()),
    jobType: Boolean(guidedData.jobType.name.trim()),
  }
}

/**
 * "Skip this step": what was typed in that step goes, so the recap shows what will be there. A client carried over from the
 * project goes with it, unless the client's own step was filled in. A step that holds nothing changes nothing: the same
 * answers come back, so an empty set never replaces the one a first try has saved with the company.
 */
export function guidedSetupSkipping(guidedData: GuidedSetupData, part: GuidedSetupPart, empty: GuidedSetupData): GuidedSetupData {
  const { client, project } = guidedData
  const carriedClient =
    part === 'project' && Boolean(client.name.trim()) && client.name.trim() === project.clientName.trim() && !client.email.trim() && !client.phone.trim()
  if (!carriedClient && JSON.stringify(guidedData[part]) === JSON.stringify(empty[part])) return guidedData
  return { ...guidedData, [part]: empty[part], ...(carriedClient ? { client: empty.client } : {}) }
}

/** The client that will be there: the one of its own step, else the first project's. */
export function guidedClientName(guidedData: GuidedSetupData): string {
  return guidedData.client.name.trim() || (hasRequiredGuidedProject(guidedData) ? guidedData.project.clientName.trim() : '')
}

/** "Team & data you set up" on Review & pay: only what will be saved. */
export function guidedSetupSummary(guidedData: GuidedSetupData): string {
  const { project, jobType } = guidedSetupParts(guidedData)
  const site = project ? guidedData.project.siteName.trim() : ''
  const type = jobType ? guidedData.jobType.name.trim() : project ? guidedData.project.jobType.trim() : ''
  return `Project: ${site || '—'} · Client: ${guidedClientName(guidedData) || '—'} · Job type: ${type || '—'}`
}
