import { Logo } from "@/components/logo"

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center bg-background p-4">
      <div className="mb-8">
        <Logo className="h-24" />
      </div>
      <div className="w-full max-w-sm">{children}</div>
    </div>
  )
}
