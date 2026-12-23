import { useEffect, useState } from "react";

type RoutePlaceholderProps = {
  label?: string;
  delay?: number;
  variant?: "page" | "list";
};

export function RoutePlaceholder({
  label = "Loading content",
  delay = 300,
  variant = "page",
}: RoutePlaceholderProps) {
  const [visible, setVisible] = useState(delay <= 0);

  useEffect(() => {
    if (delay <= 0) return;
    const timer = window.setTimeout(() => setVisible(true), delay);
    return () => window.clearTimeout(timer);
  }, [delay]);

  return (
    <main
      className={`route-placeholder route-placeholder--${variant}${visible ? " is-visible" : ""}`}
      aria-busy="true"
      aria-label={label}
    >
      {visible && (
        <>
          <span className="sr-only" role="status">
            {label}
          </span>
          <div className="route-placeholder__heading" aria-hidden="true" />
          <div className="route-placeholder__line" aria-hidden="true" />
          <div className="route-placeholder__panel" aria-hidden="true" />
          {variant === "list" && (
            <div className="route-placeholder__panel" aria-hidden="true" />
          )}
        </>
      )}
    </main>
  );
}
