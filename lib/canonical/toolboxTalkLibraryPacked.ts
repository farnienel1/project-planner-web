/**
 * The built-in toolbox talks for the packed script (rulebook §39, 1.162.0). Only `bundleEntry.ts` imports this: a phone
 * asks for a picker without passing 568 talks each time. Web has its own copy of the same file loaded
 * (`lib/healthSafety/toolboxLibrary.ts`) and passes it as `library`.
 */
import * as rules from './toolboxTalkLibrary'
import builtInTalks from './toolboxTalkLibrary.json'

type WithLibrary<T extends { library: unknown }> = Omit<T, 'library'> & Partial<Pick<T, 'library'>>

/** Every built-in talk, as a copy: changing it never changes the talks the picker shows. */
export function toolboxTalkLibrary(): rules.ToolboxLibraryTalk[] {
  return builtInTalks.map((talk) => ({ ...talk, trades: [...talk.trades], keyPoints: [...talk.keyPoints] }))
}

export function toolboxTalksForJob(input: WithLibrary<Parameters<typeof rules.toolboxTalksForJob>[0]> = {}) {
  return rules.toolboxTalksForJob({ ...input, library: input.library ?? builtInTalks })
}

export function toolboxTalkPicker(input: WithLibrary<Parameters<typeof rules.toolboxTalkPicker>[0]> = {}) {
  return rules.toolboxTalkPicker({ ...input, library: input.library ?? builtInTalks })
}

export function toolboxTalkById(input: WithLibrary<Parameters<typeof rules.toolboxTalkById>[0]>) {
  return rules.toolboxTalkById({ ...input, library: input.library ?? builtInTalks })
}
