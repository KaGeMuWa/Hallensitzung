"use client"

import { useEffect } from "react"
import { ThemeProvider as NextThemesProvider, useTheme } from "next-themes"

/** Colors the browser bar on phones like --background in globals.css. */
function BrowserBarColor() {
  const { resolvedTheme } = useTheme()

  useEffect(() => {
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", resolvedTheme === "light" ? "#f5f5f5" : "#0a0a0a")
  }, [resolvedTheme])

  return null
}

/** Dark is the default. The choice is stored in the browser, so it applies per device. */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemesProvider
      attribute="data-theme"
      themes={["dark", "light"]}
      defaultTheme="dark"
      enableSystem={false}
      disableTransitionOnChange
    >
      <BrowserBarColor />
      {children}
    </NextThemesProvider>
  )
}
