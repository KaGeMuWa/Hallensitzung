import { useTranslations } from "next-intl"

interface AuthError {
  code?: string
  status?: number
}

/**
 * BetterAuth only sends English messages, so show our own text for its error
 * codes and the fallback for codes that have none.
 */
export function useAuthErrorMessage() {
  const t = useTranslations("authErrors")

  return (error: AuthError, fallback: string): string => {
    if (error.status === 429) return t("TOO_MANY_REQUESTS")
    return error.code && t.has(error.code) ? t(error.code) : fallback
  }
}
