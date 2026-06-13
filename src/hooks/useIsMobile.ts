import { useEffect, useState } from 'react'

/** Treat narrow viewports or touch-capable devices as "mobile". */
function detectMobile(): boolean {
  return window.innerWidth < 768 || 'ontouchstart' in window
}

/** Reactive mobile flag — recomputes on viewport resize/orientation change. */
export function useIsMobile(): boolean {
  const [isMobile, setIsMobile] = useState(detectMobile)

  useEffect(() => {
    const onResize = () => setIsMobile(detectMobile())
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  return isMobile
}
