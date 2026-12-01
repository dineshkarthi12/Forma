import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { cn } from "../cn";
import { Spinner } from "./Feedback";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "accent";
export type ButtonSize = "xs" | "sm" | "md" | "lg";

const variants: Record<ButtonVariant, string> = {
  primary: "bg-brand text-text-on-brand hover:bg-brand-hover shadow-xs",
  accent: "bg-accent text-brand hover:bg-accent/90 shadow-xs",
  secondary: "bg-surface text-text border border-border hover:bg-surface2 hover:border-border-strong",
  ghost: "text-text-secondary hover:text-text hover:bg-surface2",
  danger: "bg-danger text-white hover:bg-danger/90",
};
const sizes: Record<ButtonSize, string> = {
  xs: "h-6 px-2 text-caption gap-1 rounded-xs",
  sm: "h-[30px] px-3 text-body-sm gap-1.5 rounded-sm",
  md: "h-9 px-4 text-body-sm gap-2 rounded-md",
  lg: "h-11 px-5 text-body gap-2 rounded-md",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: ReactNode;
  iconRight?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "secondary", size = "md", loading, icon, iconRight, className, children, disabled, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        "inline-flex select-none items-center justify-center whitespace-nowrap font-medium transition-colors duration-fast ease-standard",
        "focus-visible:outline-none focus-visible:shadow-focus disabled:cursor-not-allowed disabled:opacity-50",
        variants[variant],
        sizes[size],
        className,
      )}
      {...rest}
    >
      {loading ? <Spinner size={14} /> : icon}
      {children}
      {iconRight}
    </button>
  );
});

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  active?: boolean;
  size?: "xs" | "sm" | "md";
}

/** Square icon button. `label` is required: it becomes the accessible name and tooltip. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, active, size = "sm", className, children, type = "button", ...rest },
  ref,
) {
  const dim = size === "xs" ? "h-6 w-6" : size === "sm" ? "h-8 w-8" : "h-9 w-9";
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      aria-pressed={active}
      className={cn(
        "inline-flex items-center justify-center rounded-sm text-text-secondary transition-colors duration-fast",
        "hover:bg-surface2 hover:text-text focus-visible:outline-none focus-visible:shadow-focus disabled:opacity-40",
        active && "bg-accent-soft text-brand hover:bg-accent-soft",
        dim,
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
});
