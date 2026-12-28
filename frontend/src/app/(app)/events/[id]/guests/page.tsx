"use client"

import { useEffect, useState, useCallback, useMemo, useRef } from "react"
import { useParams } from "next/navigation"
import { useLocale, useTranslations } from "next-intl"
import {
  Loader2Icon,
  PlusIcon,
  Trash2Icon,
  MicIcon,
  PencilIcon,
  SearchIcon,
  StarIcon,
  UserIcon,
  XIcon,
} from "lucide-react"
import { HonoraryStar } from "@/components/honorary-star"
import { EventStats } from "@/components/event-stats"
import { GuestDataMenu } from "@/components/guests/guest-data-menu"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { useSpeechInput } from "@/hooks/use-speech-input"
import { apiFetch } from "@/lib/api"
import { useSession } from "@/lib/auth"
import {
  formatTableName,
  getTotalSeatCount,
  MAX_GROUP_SIZE,
  migrateLayout,
  parseGuestInput,
  sortPersons,
} from "@/lib/floorplan"
import { toast } from "sonner"
import type { FloorPlan, Person } from "@/lib/types"

export default function GuestsPage() {
  const t = useTranslations("guests")
  const tc = useTranslations("common")
  const te = useTranslations("errors")
  const locale = useLocale()
  const params = useParams<{ id: string }>()
  const { data: session } = useSession()
  const isAdmin = (session?.user as { role?: string } | undefined)?.role === "admin"

  const [persons, setPersons] = useState<Person[]>([])
  const [chairs, setChairs] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState("")

  // Quick-add form state
  const [quickName, setQuickName] = useState("")
  const [quickTable, setQuickTable] = useState("")
  const [quickHonorary, setQuickHonorary] = useState(false)
  const [adding, setAdding] = useState(false)
  const nameInputRef = useRef<HTMLInputElement>(null)

  // Edit dialog state
  const [editDialogOpen, setEditDialogOpen] = useState(false)
  const [editPerson, setEditPerson] = useState<Person | null>(null)
  const [saving, setSaving] = useState(false)
  const editCounter = useRef(0)

  // Delete confirmation state
  const [deleteTarget, setDeleteTarget] = useState<Person | null>(null)

  // ── Data fetching ──────────────────────────────────────────

  const fetchData = useCallback(() => {
    apiFetch<Person[]>(`/events/${params.id}/persons`)
      .then((p) => setPersons(p ?? []))
      .catch(() => {})
      .finally(() => setLoading(false))
    // Only needed for the number of free seats
    apiFetch<FloorPlan>(`/events/${params.id}/floorplan`)
      .then(({ layout }) => {
        const tables = layout ? migrateLayout(layout).tables : []
        setChairs(
          tables.length > 0 ? tables.reduce((n, table) => n + getTotalSeatCount(table), 0) : null
        )
      })
      .catch(() => setChairs(null))
  }, [params.id])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  // Focus name input on mount
  useEffect(() => {
    if (!loading) {
      nameInputRef.current?.focus()
    }
  }, [loading])

  // ── Derived data ───────────────────────────────────────────

  const filtered = useMemo(() => {
    const term = search.toLowerCase()
    const list = term
      ? persons.filter((p) => p.name.toLowerCase().includes(term))
      : persons
    return sortPersons(list)
  }, [persons, search])

  // ── Quick-add handler ──────────────────────────────────────

  const quickAdd = parseGuestInput(quickName, quickTable)

  const speech = useSpeechInput({
    lang: locale === "de" ? "de-DE" : "en-US",
    onText: (spoken, isFinal) => {
      if (!isFinal) {
        setQuickName(spoken)
        return
      }
      const guest = parseGuestInput(spoken.replace(/[.!?]+$/, ""), "")
      setQuickName(guest.text)
      // A table that was spoken wins, otherwise keep the one in the field
      if (guest.table) setQuickTable(guest.table)
    },
    onError: (error) => toast.error(t(`speech.${error}`)),
  })

  // Move a table typed into the name field to where it belongs
  function handleNameBlur() {
    if (quickAdd.table === quickTable.trim()) return
    setQuickName(quickAdd.text)
    setQuickTable(quickAdd.table)
  }

  async function handleQuickAdd(e: React.FormEvent) {
    e.preventDefault()
    const { name, table, count } = quickAdd
    if (!name || count > MAX_GROUP_SIZE) return

    setAdding(true)
    try {
      const guest = { name, booked_table: table || null, honorary: quickHonorary }
      const created =
        count === 1
          ? [
              await apiFetch<Person>(`/events/${params.id}/persons`, {
                method: "POST",
                body: JSON.stringify(guest),
              }),
            ]
          : await apiFetch<Person[]>(`/events/${params.id}/persons/group`, {
              method: "POST",
              body: JSON.stringify({ ...guest, count }),
            })
      setPersons((prev) => [...prev, ...created])
      setQuickName("")
      setQuickTable("")
      setQuickHonorary(false)
      const names =
        count === 1 ? created[0].name : `${created[0].name} – ${created[created.length - 1].name}`
      toast.success(t("guestsAdded", { count }), {
        description: [names, created[0].booked_table].filter(Boolean).join(" · "),
      })
      nameInputRef.current?.focus()
    } catch (err: any) {
      toast.error(err.message ?? te("createFailed"))
    } finally {
      setAdding(false)
    }
  }

  // ── Edit dialog handlers ───────────────────────────────────

  function openEdit(person: Person) {
    editCounter.current++
    setEditPerson(person)
    setEditDialogOpen(true)
  }

  async function handleEditSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!editPerson) return
    setSaving(true)

    const form = new FormData(e.currentTarget)
    const bookedRaw = (form.get("booked_table") as string)?.trim() || null

    try {
      const updated = await apiFetch<Person>(`/persons/${editPerson.id}`, {
        method: "PUT",
        body: JSON.stringify({
          name: form.get("name"),
          booked_table: bookedRaw,
          honorary: form.get("honorary") === "on",
        }),
      })
      setPersons((prev) =>
        prev.map((p) => (p.id === updated.id ? updated : p))
      )
      toast.success(t("guestUpdated"))
      setEditDialogOpen(false)
    } catch (err: any) {
      toast.error(err.message ?? te("saveFailed"))
    } finally {
      setSaving(false)
    }
  }

  // ── Delete handler ─────────────────────────────────────────

  async function handleDelete(personId: string) {
    try {
      await apiFetch(`/persons/${personId}`, { method: "DELETE" })
      setPersons((prev) => prev.filter((p) => p.id !== personId))
      toast.success(t("guestRemoved"))
      setDeleteTarget(null)
      setEditDialogOpen(false)
    } catch (err: any) {
      toast.error(err.message ?? te("deleteFailed"))
    }
  }

  // ── Loading state ──────────────────────────────────────────

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2Icon className="size-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  // ── Render ─────────────────────────────────────────────────

  return (
    <div>
      <h1 className="sr-only">{t("title")}</h1>

      {/* Stays visible below the top bar while the list scrolls, unless the screen is too low */}
      <div className="sticky top-(--top-bar-height) z-20 border-b border-border bg-background [@media(max-height:500px)]:static">
        <EventStats persons={persons} chairs={chairs}>
          {isAdmin && (
            <GuestDataMenu eventId={params.id} guestCount={persons.length} onChange={fetchData} />
          )}
        </EventStats>
        <div className="space-y-2 px-4 py-3">
          {/* Quick-add form */}
          <form onSubmit={handleQuickAdd} className="grid grid-cols-[1fr_auto] gap-2 sm:flex sm:items-end">
            <div className="col-span-2 flex min-w-0 flex-1 items-center gap-2">
              <Label htmlFor="quick-name" className="sr-only">
                {tc("name")}
              </Label>
              <Input
                ref={nameInputRef}
                id="quick-name"
                placeholder={t("namePlaceholder")}
                value={quickName}
                onChange={(e) => setQuickName(e.target.value)}
                onBlur={handleNameBlur}
                disabled={adding}
                readOnly={speech.listening}
                autoComplete="off"
              />
              {speech.supported && (
                <Button
                  type="button"
                  variant={speech.listening ? "default" : "outline"}
                  size="icon"
                  className="size-11 shrink-0 sm:size-9"
                  disabled={adding}
                  aria-pressed={speech.listening}
                  aria-label={t(speech.listening ? "speech.stop" : "speech.start")}
                  title={t(speech.listening ? "speech.stop" : "speech.start")}
                  onClick={speech.listening ? speech.stop : speech.start}
                >
                  <MicIcon className={speech.listening ? "animate-pulse" : ""} />
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                className={`size-11 shrink-0 sm:h-9 sm:w-auto ${
                  quickHonorary
                    ? "border-honorary bg-honorary text-white hover:bg-honorary/90 hover:text-white"
                    : ""
                }`}
                aria-pressed={quickHonorary}
                aria-label={t("honorary")}
                title={t("honorary")}
                disabled={adding}
                onClick={() => setQuickHonorary(!quickHonorary)}
              >
                <StarIcon className={quickHonorary ? "fill-current" : ""} />
                <span className="hidden sm:inline">{t("honorary")}</span>
              </Button>
            </div>
            <div className="sm:w-40">
              <Label htmlFor="quick-table" className="sr-only">
                {t("bookedTable")}
              </Label>
              <Input
                id="quick-table"
                placeholder={t("bookedTablePlaceholder")}
                value={quickTable}
                onChange={(e) => setQuickTable(e.target.value)}
                disabled={adding}
                autoComplete="off"
              />
            </div>
            <Button type="submit" disabled={adding || speech.listening || !quickName.trim() || quickAdd.count > MAX_GROUP_SIZE}>
              {adding ? (
                <Loader2Icon className="animate-spin" />
              ) : (
                <PlusIcon />
              )}
              <span className="sm:hidden">{t("addGuest")}</span>
            </Button>
          </form>
          {speech.listening && (
            <p role="status" className="text-sm text-muted-foreground">
              {t("speech.listening")}
            </p>
          )}
          {quickHonorary && (
            <p role="status" className="text-sm text-honorary-text">
              {t("honoraryNew")}
            </p>
          )}
          {!speech.listening && quickAdd.count > 1 && (
            <p
              role="status"
              className={`text-sm ${quickAdd.count > MAX_GROUP_SIZE ? "text-destructive" : "text-muted-foreground"}`}
            >
              {quickAdd.count > MAX_GROUP_SIZE
                ? t("groupTooLarge", { max: MAX_GROUP_SIZE })
                : t("groupHint", { count: quickAdd.count, name: quickAdd.name })}
            </p>
          )}

          {/* Search bar */}
          {persons.length > 0 && (
            <div className="relative">
              <SearchIcon className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder={t("searchPlaceholder")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9"
              />
              {search && (
                <button
                  type="button"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  onClick={() => setSearch("")}
                >
                  <XIcon className="size-4" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="p-4">
        {/* Guest list */}
        {filtered.length > 0 ? (
          <div className="divide-y divide-border rounded-lg border">
            {filtered.map((person) => {
              const isSeated = !!(person.table_ref && person.seat_ref)

              return (
                <div
                  key={person.id}
                  className="flex items-center gap-3 px-3 py-2.5 active:bg-accent transition-colors cursor-pointer"
                  role="button"
                  tabIndex={0}
                  onClick={() => openEdit(person)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault()
                      openEdit(person)
                    }
                  }}
                >
                  {/* Avatar */}
                  <div
                    className={`flex size-10 shrink-0 items-center justify-center rounded-full ${
                      person.honorary ? "bg-honorary text-white" : "bg-muted text-muted-foreground"
                    }`}
                  >
                    <UserIcon className="size-4" />
                  </div>

                  {/* Name */}
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 text-sm font-medium">
                      <span className="truncate">{person.name}</span>
                      {person.honorary && <HonoraryStar />}
                    </p>
                  </div>

                  {/* Badges */}
                  <div className="flex shrink-0 items-center gap-1.5">
                    {person.booked_table && (
                      <Badge variant="secondary" className="text-[10px]">
                        {formatTableName(person.booked_table)}
                      </Badge>
                    )}
                    {isSeated ? (
                      <Badge className="bg-green-900 text-green-300 hover:bg-green-900 light:bg-green-100 light:text-green-800 light:hover:bg-green-100 text-[10px]">
                        {t("seated")}
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-[10px]">
                        {t("notSeated")}
                      </Badge>
                    )}
                  </div>

                  {/* Edit icon hint (desktop) */}
                  <PencilIcon className="hidden sm:block size-4 shrink-0 text-muted-foreground" />
                </div>
              )
            })}
          </div>
        ) : persons.length === 0 ? (
          /* Empty state - no guests at all */
          <div className="flex flex-col items-center gap-4 py-16 text-center">
            <div className="flex size-16 items-center justify-center rounded-full bg-muted">
              <UserIcon className="size-8 text-muted-foreground" />
            </div>
            <div>
              <p className="font-medium">{t("noGuests")}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {t("newGuestDescription")}
              </p>
            </div>
            <Button onClick={() => nameInputRef.current?.focus()}>
              <PlusIcon />
              {t("addFirstGuest")}
            </Button>
          </div>
        ) : (
          /* No search results */
          <div className="py-12 text-center text-muted-foreground">
            {t("noResults")}
          </div>
        )}
      </div>

      {/* ── Edit Dialog ─────────────────────────────────────── */}
      <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
        <DialogContent
          key={`edit-${editPerson?.id ?? "none"}-${editCounter.current}`}
        >
          <DialogHeader>
            <DialogTitle>{t("editGuest")}</DialogTitle>
            <DialogDescription>{t("editGuestDescription")}</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleEditSave} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="edit-name">{tc("name")}</Label>
              <Input
                id="edit-name"
                name="name"
                defaultValue={editPerson?.name}
                placeholder={t("namePlaceholder")}
                required
                disabled={saving}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="edit-booked-table">{t("bookedTable")}</Label>
              <Input
                id="edit-booked-table"
                name="booked_table"
                defaultValue={formatTableName(editPerson?.booked_table ?? "")}
                placeholder={t("bookedTablePlaceholder")}
                disabled={saving}
              />
            </div>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
              <input
                type="checkbox"
                name="honorary"
                defaultChecked={editPerson?.honorary}
                disabled={saving}
                className="size-5 shrink-0 accent-honorary"
              />
              <span>
                <span className="block font-medium">{t("honorary")}</span>
                <span className="block text-xs text-muted-foreground">{t("honoraryHint")}</span>
              </span>
            </label>
            <DialogFooter className="flex-row gap-2">
              {/* Delete button */}
              {editPerson && (
                <Button
                  type="button"
                  variant="outline"
                  className="text-destructive mr-auto"
                  onClick={() => setDeleteTarget(editPerson)}
                >
                  <Trash2Icon className="size-4" />
                  <span className="sm:hidden">{tc("delete")}</span>
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditDialogOpen(false)}
              >
                {tc("cancel")}
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2Icon className="animate-spin" />}
                {tc("save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ── Delete Confirmation ─────────────────────────────── */}
      <AlertDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteGuest")}</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget
                ? t("deleteGuestDescription", { name: deleteTarget.name })
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleteTarget) handleDelete(deleteTarget.id)
              }}
            >
              {t("removeConfirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
