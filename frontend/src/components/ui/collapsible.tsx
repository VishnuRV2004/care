// CareUI registry source: ohcnetwork/careui (4e143863).
/**
 * @name collapsible
 * @description An interactive component which expands/collapses a panel.
 * @dependencies @base-ui/react
 * @type registry:ui
 */
import { Collapsible as CollapsiblePrimitive } from "@base-ui/react/collapsible";

import {
  resolveAsChild,
  type RenderProp,
} from "@/components/ui/overlay-compat";

function Collapsible({
  asChild,
  render,
  children,
  ...props
}: Omit<CollapsiblePrimitive.Root.Props, "render"> & {
  asChild?: boolean;
  render?: RenderProp;
}) {
  const resolved = resolveAsChild(asChild, children, render);
  return (
    <CollapsiblePrimitive.Root
      data-slot="collapsible"
      render={resolved.render}
      {...props}
    >
      {resolved.children}
    </CollapsiblePrimitive.Root>
  );
}

function CollapsibleTrigger({
  asChild,
  render,
  children,
  ...props
}: Omit<CollapsiblePrimitive.Trigger.Props, "render"> & {
  asChild?: boolean;
  render?: RenderProp;
}) {
  const resolved = resolveAsChild(asChild, children, render);
  return (
    <CollapsiblePrimitive.Trigger
      data-slot="collapsible-trigger"
      render={resolved.render}
      nativeButton={resolved.nativeButton}
      {...props}
    >
      {resolved.children}
    </CollapsiblePrimitive.Trigger>
  );
}

function CollapsibleContent({
  forceMount,
  keepMounted,
  ...props
}: CollapsiblePrimitive.Panel.Props & { forceMount?: boolean }) {
  return (
    <CollapsiblePrimitive.Panel
      data-slot="collapsible-content"
      keepMounted={keepMounted ?? forceMount}
      {...props}
    />
  );
}

export { Collapsible, CollapsibleContent, CollapsibleTrigger };
