import * as React from "react"
import * as TabsPrimitive from "@radix-ui/react-tabs"

import { cn } from "@/lib/utils"

const Tabs = TabsPrimitive.Root

// One highlight slides to the chosen tab (instead of each tab painting its own and the colour jumping).
function useTabIndicator(list: React.RefObject<HTMLDivElement | null>) {
  React.useLayoutEffect(() => {
    const el = list.current
    if (!el) return
    const place = () => {
      const active = el.querySelector<HTMLElement>('[role="tab"][data-state="active"]')
      if (!active) {
        el.style.setProperty("--tab-w", "0px")
        return
      }
      el.style.setProperty("--tab-x", `${active.offsetLeft}px`)
      el.style.setProperty("--tab-w", `${active.offsetWidth}px`)
      el.style.setProperty("--tab-top", `${active.offsetTop}px`)
      el.style.setProperty("--tab-h", `${active.offsetHeight}px`)
    }
    place()
    const mo = new MutationObserver(place)
    mo.observe(el, { subtree: true, attributes: true, attributeFilter: ["data-state"], childList: true })
    const ro = new ResizeObserver(place)
    ro.observe(el)
    return () => {
      mo.disconnect()
      ro.disconnect()
    }
  }, [list])
}

const TabsList = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.List>
>(({ className, children, ...props }, ref) => {
  const inner = React.useRef<HTMLDivElement | null>(null)
  useTabIndicator(inner)
  return (
    <TabsPrimitive.List
      ref={(node) => {
        inner.current = node
        if (typeof ref === "function") ref(node)
        else if (ref) ref.current = node
      }}
      className={cn(
        "relative inline-flex h-9 max-w-full items-center justify-start overflow-x-auto overscroll-x-contain rounded-lg bg-muted p-1 text-muted-foreground sm:justify-center",
        className
      )}
      {...props}
    >
      <span className="tab-indicator" aria-hidden />
      {children}
    </TabsPrimitive.List>
  )
})
TabsList.displayName = TabsPrimitive.List.displayName

const TabsTrigger = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Trigger
    ref={ref}
    className={cn(
      "relative z-[1] inline-flex items-center justify-center whitespace-nowrap rounded-md px-3 py-1 text-sm font-medium ring-offset-background transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 data-[state=active]:text-foreground",
      className
    )}
    {...props}
  />
))
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName

const TabsContent = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Content
    ref={ref}
    className={cn(
      "mt-2 ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
      className
    )}
    {...props}
  />
))
TabsContent.displayName = TabsPrimitive.Content.displayName

export { Tabs, TabsList, TabsTrigger, TabsContent }
