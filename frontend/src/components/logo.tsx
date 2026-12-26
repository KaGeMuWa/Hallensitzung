import Image from "next/image"
import logoWhite from "@/assets/logo.webp"
import logoBlack from "@/assets/logo-black.webp"
import { cn } from "@/lib/utils"

/** White lettering in the dark theme, black in the light one. */
export function Logo({ className }: { className?: string }) {
  return (
    <>
      <Image
        src={logoWhite}
        alt="KaGeMuWa"
        loading="eager"
        unoptimized
        className={cn("h-9 w-auto", className, "light:hidden")}
      />
      <Image
        src={logoBlack}
        alt="KaGeMuWa"
        loading="eager"
        unoptimized
        className={cn("h-9 w-auto", className, "hidden light:block")}
      />
    </>
  )
}
