/**
 * What a text box holds after the stored text is read again: the stored text when the box still holds what it was last
 * filled with, else what the person typed. `filledWith` is null when another request is opened.
 */
export function refilledBox(typed: string, filledWith: string | null, stored: string): string {
  return filledWith === null || typed === filledWith ? stored : typed
}
