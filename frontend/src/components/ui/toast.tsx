"use client"

import * as React from "react"
import { Toast as ToastPrimitive } from "@base-ui/react/toast"
import { XIcon } from "lucide-react"

import { cn } from "@/lib/utils"

// Not mounted in the console shell yet, so pages that never toast do not pay for it. Wrap the part of the tree that
// raises toasts in <ToastProvider>, then call useToast().add({ title, description, type }) from inside it.
// `type` is a free string; "allow", "review" and "block" pick the decision colours, anything else stays neutral.
const useToast = ToastPrimitive.useToastManager

const accent: Record<string, string> = {
  allow: "border-allow-line",
  review: "border-review-line",
  block: "border-block-line",
}

function ToastList() {
  const { toasts } = useToast()
  return toasts.map((toast) => (
    <ToastPrimitive.Root
      key={toast.id}
      toast={toast}
      data-slot="toast"
      className={cn(
        "flex w-full items-start gap-3 rounded-xl border bg-popover p-3.5 text-popover-foreground shadow-lg shadow-black/20 transition-[opacity,translate] duration-200 data-ending-style:translate-y-2 data-ending-style:opacity-0 data-starting-style:translate-y-2 data-starting-style:opacity-0",
        (toast.type && accent[toast.type]) || "border-border"
      )}
    >
      <ToastPrimitive.Content className="flex min-w-0 flex-1 flex-col gap-0.5">
        <ToastPrimitive.Title className="text-sm font-semibold" />
        <ToastPrimitive.Description className="text-sm text-muted-foreground" />
      </ToastPrimitive.Content>
      <ToastPrimitive.Close
        aria-label="Dismiss"
        className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <XIcon className="size-4" aria-hidden="true" />
      </ToastPrimitive.Close>
    </ToastPrimitive.Root>
  ))
}

function ToastProvider({ children, ...props }: ToastPrimitive.Provider.Props) {
  return (
    <ToastPrimitive.Provider timeout={5000} {...props}>
      {children}
      <ToastPrimitive.Portal>
        <ToastPrimitive.Viewport
          data-slot="toast-viewport"
          className="fixed right-4 bottom-4 z-[60] flex w-[calc(100vw-2rem)] flex-col gap-2 sm:w-96"
        >
          <ToastList />
        </ToastPrimitive.Viewport>
      </ToastPrimitive.Portal>
    </ToastPrimitive.Provider>
  )
}

export { ToastProvider, useToast }
