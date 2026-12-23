type BrandMarkProps = {
  className?: string;
};

export function BrandMark({ className = "" }: BrandMarkProps) {
  const classes = ["brand-mark", className].filter(Boolean).join(" ");

  return (
    <span className={classes} aria-hidden="true">
      <img
        className="brand-logo-light"
        src="/brand/nomarion-logo-light.png"
        alt=""
      />
      <img
        className="brand-logo-dark"
        src="/brand/nomarion-logo-dark.png"
        alt=""
      />
    </span>
  );
}
