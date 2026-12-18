"use client"

import * as React from "react"

const MOBILE_BREAKPOINT = 768

/**
 * 是否处于移动端视口。SSR 期间没有 window，返回 false，
 * 首次客户端渲染后再同步真实值，避免 hydration 不匹配。
 */
export function useIsMobile() {
  const [isMobile, setIsMobile] = React.useState(false)

  React.useEffect(() => {
    const mql = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`)
    const onChange = () => setIsMobile(window.innerWidth < MOBILE_BREAKPOINT)

    onChange()
    mql.addEventListener("change", onChange)
    return () => mql.removeEventListener("change", onChange)
  }, [])

  return isMobile
}
