import { useId, type ButtonHTMLAttributes, type CSSProperties } from "react";

export interface SwitchProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onChange" | "role" | "children"> {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
  /** Label on the left and switch on the right, as in settings rows. */
  row?: boolean;
  size?: "sm" | "md";
  /** Token reference or colour-mix expression used for the "on" track. */
  tone?: string;
}

/** Accessible on/off switch with the reference's glide and press-stretch motion. */
export function Switch({
  checked,
  onChange,
  label,
  description,
  row = false,
  size = "md",
  tone,
  className = "",
  style,
  ...rest
}: SwitchProps) {
  const id = useId();
  const labelId = `${id}-label`;
  const descriptionId = `${id}-description`;
  const classes = [
    "switch",
    row ? "switch--row" : "",
    size === "sm" ? "switch--sm" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");
  const switchStyle = tone ? ({ ...style, "--switch-on": tone } as CSSProperties) : style;

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelId}
      aria-describedby={description ? descriptionId : undefined}
      disabled={rest.disabled}
      className={classes}
      style={switchStyle}
      onClick={() => onChange(!checked)}
      {...rest}
    >
      <span className="switch__track" aria-hidden="true">
        <span className="switch__knob" />
      </span>
      <span className="switch__text">
        <span id={labelId} className="switch__label">
          {label}
        </span>
        {description ? (
          <span id={descriptionId} className="switch__description">
            {description}
          </span>
        ) : null}
      </span>
    </button>
  );
}
