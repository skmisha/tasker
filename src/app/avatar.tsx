import { iconBg, iconSrc } from "@/lib/icons";

/** A member's icon as a round picture. Decorative: the name is always written next to it. */
export function Avatar({ icon, size = 28, on }: { icon: string | null | undefined; size?: number; on?: boolean }) {
  const src = iconSrc(icon);
  return (
    <span className="avatar" data-icon={icon ?? ""} aria-hidden="true" style={{ width: size, height: size, background: iconBg(icon) }}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" width={size} height={size} decoding="async" draggable={false} />
      ) : (
        <span style={{ fontSize: Math.round(size * 0.58) }}>🙂</span>
      )}
      {on && <span className="avatar-on" />}
    </span>
  );
}
