"use client"

import { useState } from "react"
import { useSearchParams } from "next/navigation"
import Link from "next/link"
import { useTranslations } from "next-intl"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { authClient } from "@/lib/auth"
import { useAuthErrorMessage } from "@/lib/auth-error"
import { CheckCircleIcon, Loader2Icon, XCircleIcon } from "lucide-react"

export default function SetPasswordPage() {
  const t = useTranslations("setPassword")
  const authError = useAuthErrorMessage()
  const token = useSearchParams().get("token")
  const [status, setStatus] = useState<"form" | "success" | "invalid">(
    token ? "form" : "invalid"
  )
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!token) return
    setError(null)

    const form = new FormData(e.currentTarget)
    const newPassword = form.get("password") as string

    if (newPassword !== form.get("confirmPassword")) {
      setError(t("passwordMismatch"))
      return
    }

    setLoading(true)
    try {
      const { error } = await authClient.resetPassword({ newPassword, token })
      if (!error) {
        setStatus("success")
      } else if (error.code === "INVALID_TOKEN") {
        setStatus("invalid")
      } else {
        setError(authError(error, t("error")))
      }
    } catch {
      setError(t("error"))
    } finally {
      setLoading(false)
    }
  }

  if (status !== "form") {
    const success = status === "success"
    return (
      <Card className="w-full">
        <CardHeader className="items-center text-center">
          {success ? (
            <CheckCircleIcon className="mb-2 size-10 text-green-400 light:text-green-700" />
          ) : (
            <XCircleIcon className="mb-2 size-10 text-destructive" />
          )}
          <CardTitle className="text-xl">
            {t(success ? "success" : "invalidLink")}
          </CardTitle>
          <CardDescription>
            {t(success ? "successDescription" : "invalidLinkDescription")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/login" className="block">
            <Button variant={success ? "default" : "outline"} className="w-full">
              {t("toLogin")}
            </Button>
          </Link>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className="w-full">
      <CardHeader>
        <CardTitle className="text-xl">{t("title")}</CardTitle>
        <CardDescription>{t("description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="password">{t("password")}</Label>
            <Input
              id="password"
              name="password"
              type="password"
              placeholder={t("passwordPlaceholder")}
              autoComplete="new-password"
              required
              minLength={8}
              disabled={loading}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="confirmPassword">{t("confirmPassword")}</Label>
            <Input
              id="confirmPassword"
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              disabled={loading}
            />
          </div>
          <Button type="submit" className="w-full" disabled={loading}>
            {loading && <Loader2Icon className="animate-spin" />}
            {t("submit")}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
