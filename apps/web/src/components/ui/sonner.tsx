"use client";

import { Toaster as SonnerToaster, type ToasterProps } from "sonner";

/**
 * Toast notifications (Sonner). Dark mode is deferred (D-11), so the
 * toaster is pinned to the light RepWatch palette instead of following
 * an invented dark theme.
 */
const Toaster = ({ ...props }: ToasterProps) => (
  <SonnerToaster
    theme="light"
    className="toaster group"
    toastOptions={{
      classNames: {
        toast:
          "group toast group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg",
        description: "group-[.toast]:text-muted-foreground",
        actionButton: "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",
        cancelButton: "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
      },
    }}
    {...props}
  />
);

export { Toaster };
