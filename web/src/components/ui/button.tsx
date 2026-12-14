import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { Slot } from "radix-ui";

// shadcn/ui with OmniWave's existing size, colour and spacing rules.
const buttonVariants = cva(
  "disabled:pointer-events-none [&_svg]:pointer-events-none",
  {
    variants: {
      variant: {
        default: "",
        primary: "primary",
        active: "active",
        selected: "on",
      },
      size: { default: "", icon: "shrink-0" },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot.Root : "button";

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
