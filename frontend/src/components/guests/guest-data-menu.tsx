"use client"

import { useRef, useState } from "react"
import { useTranslations } from "next-intl"
import {
  DownloadIcon,
  EllipsisVerticalIcon,
  Loader2Icon,
  Trash2Icon,
  UploadIcon,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { apiFetch } from "@/lib/api"
import { toast } from "sonner"

/** Same as guestFileFormat in backend/internal/handler/person_transfer.go. */
const GUEST_FILE_FORMAT = "kagemuwa-guests"

/** The parts of a guest file used here. The backend checks the whole file. */
interface GuestFile {
  format: string
  event?: { name?: string }
  guests: unknown[]
}

function parseGuestFile(text: string): GuestFile | null {
  try {
    const file = JSON.parse(text)
    return file?.format === GUEST_FILE_FORMAT && Array.isArray(file.guests) ? file : null
  } catch {
    return null
  }
}

interface GuestDataMenuProps {
  eventId: string
  guestCount: number
  /** Called after guests were imported or deleted */
  onChange: () => void
}

/** Export, import and deletion of all guests, for admins only. */
export function GuestDataMenu({ eventId, guestCount, onChange }: GuestDataMenuProps) {
  const t = useTranslations("guests.data")
  const tc = useTranslations("common")
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  // The content outlives `open`, so that it does not change while a dialog closes
  const [importFile, setImportFile] = useState<GuestFile | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)

  async function run(action: () => Promise<void>) {
    setBusy(true)
    try {
      await action()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("failed"))
    } finally {
      setBusy(false)
    }
  }

  const handleExport = () =>
    run(async () => {
      const file = await apiFetch<GuestFile>(`/events/${eventId}/persons/export`)
      const blob = new Blob([JSON.stringify(file, null, 2)], { type: "application/json" })
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      const eventName = (file.event?.name ?? "").replace(/[^a-zA-Z0-9äöüÄÖÜß _-]/g, "").trim()
      const now = new Date()
      const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
        .map((n) => String(n).padStart(2, "0"))
        .join("-")
      a.href = url
      a.download = `${[eventName, t("fileName"), date].filter(Boolean).join("_")}.json`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      toast.success(t("exported", { count: file.guests.length }))
    })

  async function handleFileChosen(e: React.ChangeEvent<HTMLInputElement>) {
    const chosen = e.target.files?.[0]
    // Allows choosing the same file again
    e.target.value = ""
    if (!chosen) return
    const file = parseGuestFile(await chosen.text().catch(() => ""))
    if (!file) {
      toast.error(t("invalidFile"))
    } else if (file.guests.length === 0) {
      toast.error(t("emptyFile"))
    } else {
      setImportFile(file)
      setImportOpen(true)
    }
  }

  const handleImport = (mode: "add" | "replace") =>
    run(async () => {
      const { imported, unseated } = await apiFetch<{ imported: number; unseated: number }>(
        `/events/${eventId}/persons/import`,
        { method: "POST", body: JSON.stringify({ mode, file: importFile }) }
      )
      setImportOpen(false)
      toast.success(t("imported", { count: imported }))
      if (unseated > 0) toast.warning(t("importUnseated", { count: unseated }))
      onChange()
    })

  const handleDeleteAll = () =>
    run(async () => {
      const { deleted } = await apiFetch<{ deleted: number }>(`/events/${eventId}/persons`, {
        method: "DELETE",
      })
      setDeleteOpen(false)
      toast.success(t("deleted", { count: deleted }))
      onChange()
    })

  const itemClass = "min-h-11 gap-2 px-2 md:min-h-8"
  const buttonClass = "h-auto min-h-11 whitespace-normal"

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="outline" className="size-11 shrink-0 sm:w-auto" />}
          disabled={busy}
          aria-label={t("menu")}
        >
          {busy ? <Loader2Icon className="animate-spin" /> : <EllipsisVerticalIcon />}
          <span className="hidden sm:inline">{t("menu")}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-56">
          <DropdownMenuItem
            className={itemClass}
            disabled={guestCount === 0}
            onClick={handleExport}
          >
            <DownloadIcon />
            {t("export")}
          </DropdownMenuItem>
          <DropdownMenuItem className={itemClass} onClick={() => fileInputRef.current?.click()}>
            <UploadIcon />
            {t("import")}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            className={itemClass}
            variant="destructive"
            disabled={guestCount === 0}
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2Icon />
            {t("deleteAll")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        aria-label={t("import")}
        onChange={handleFileChosen}
      />

      <Dialog open={importOpen} onOpenChange={(open) => !busy && setImportOpen(open)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("importTitle")}</DialogTitle>
            <DialogDescription>
              {t("importDescription", {
                count: importFile?.guests.length ?? 0,
                event: importFile?.event?.name || "–",
              })}{" "}
              {guestCount > 0 && t("importExisting", { count: guestCount })}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Button className={buttonClass} disabled={busy} onClick={() => handleImport("add")}>
              {guestCount > 0 ? t("importAdd") : t("importConfirm")}
            </Button>
            {guestCount > 0 && (
              <Button
                variant="destructive"
                className={buttonClass}
                disabled={busy}
                onClick={() => handleImport("replace")}
              >
                {t("importReplace", { count: guestCount })}
              </Button>
            )}
            <Button
              variant="ghost"
              className={buttonClass}
              disabled={busy}
              onClick={() => setImportOpen(false)}
            >
              {tc("cancel")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteOpen} onOpenChange={(open) => !busy && setDeleteOpen(open)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("deleteTitle")}</DialogTitle>
            <DialogDescription>{t("deleteDescription", { count: guestCount })}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Button variant="outline" className={buttonClass} disabled={busy} onClick={handleExport}>
              <DownloadIcon />
              {t("exportFirst")}
            </Button>
            <Button
              variant="destructive"
              className={buttonClass}
              disabled={busy}
              onClick={handleDeleteAll}
            >
              <Trash2Icon />
              {t("deleteConfirm", { count: guestCount })}
            </Button>
            <Button
              variant="ghost"
              className={buttonClass}
              disabled={busy}
              onClick={() => setDeleteOpen(false)}
            >
              {tc("cancel")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
