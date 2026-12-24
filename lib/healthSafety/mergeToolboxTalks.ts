import type { HSToolboxTalk } from '@/types'

export function blankToolboxTalkTemplate(now = new Date()): HSToolboxTalk {
  return {
    id: 'TBT-BLANK',
    referenceCode: 'TBT-BLANK',
    title: 'Toolbox Talk — blank template',
    category: 'general',
    isGeneral: true,
    trades: [],
    purpose: 'Write the purpose of this talk here.',
    keyPoints: ['Key control point 1', 'Key control point 2', 'Key control point 3'],
    source: 'library',
    status: 'draft',
    version: 1,
    updatedAt: now,
  }
}
