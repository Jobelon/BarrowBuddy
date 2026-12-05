import { useEffect, useRef } from 'react'
import type { MouseEvent } from 'react'

function focusContent(main: HTMLElement, scroll: boolean) {
  const heading = main.querySelector('h1')
  if (heading) heading.tabIndex = -1
  const target = heading ?? main
  target.focus({ preventScroll: true })
  if (scroll) target.scrollIntoView({ block: 'start' })
}

export function usePageContent(path: string, title: string) {
  const main = useRef<HTMLElement>(null)
  const previousPath = useRef(path)

  useEffect(() => {
    const previousTitle = document.title
    document.title = `${title} | Barrow Buddy`
    if (previousPath.current !== path && main.current) {
      focusContent(main.current, false)
    }
    previousPath.current = path
    return () => { document.title = previousTitle }
  }, [path, title])

  function skipToContent(event: MouseEvent<HTMLAnchorElement>) {
    if (!main.current || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    focusContent(main.current, true)
  }

  return { main, skipToContent }
}
