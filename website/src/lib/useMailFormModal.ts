"use client"

import { useState, useEffect } from "react"
import { useSearchParams } from "next/navigation"

export function useMailFormModal() {
  const searchParams = useSearchParams()
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (searchParams?.get("mail-form") !== "open") return
    const timer = setTimeout(() => setOpen(true), 0)
    return () => clearTimeout(timer)
  }, [searchParams])

  return { open, setOpen }
}
