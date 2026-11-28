"use client"

import { useState, useEffect } from "react"
import { useSearchParams } from "next/navigation"
import posthog from "posthog-js"

export function useDonateModal() {
  const searchParams = useSearchParams()
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (searchParams?.get("donate") !== "open") return
    posthog.capture("donate_modal_opened")
    const timer = setTimeout(() => setOpen(true), 0)
    return () => clearTimeout(timer)
  }, [searchParams])

  return { open, setOpen }
}
