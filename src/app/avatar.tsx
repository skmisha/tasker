import { iconBg } from "@/lib/icons";

/** A member's icon on a soft round background. Decorative: the name is always written next to it. */
export function Avatar({ icon, size = 28, on }: { icon: string | null | undefined; size?: number; on?: boolean }) {
  return (
    <span className="avatar" aria-hidden="true" style={{ width: size, height: size, fontSize: Math.round(size * 0.58), background: iconBg(icon) }}>
      {icon ?? "🙂"}
      {on && <span className="avatar-on" />}
    </span>
  );
}
