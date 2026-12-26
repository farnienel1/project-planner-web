/** The mark on a notification that has not been opened yet (the page and the bell's list). */
export function UnreadMark() {
  return (
    <span className="ml-2 inline-block h-2 w-2 shrink-0 rounded-full bg-(--blue) align-middle">
      <span className="sr-only">Unread</span>
    </span>
  )
}
