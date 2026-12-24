import Image from "next/image"
import logo from "@/assets/logo.webp"
import { cn } from "@/lib/utils"

export function Logo({ className }: { className?: string }) {
  return (
    <Image
      src={logo}
      alt="KaGeMuWa"
      priority
      unoptimized
      className={cn("h-9 w-auto", className)}
    />
  )
}
