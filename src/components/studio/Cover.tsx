import { useState } from "react";
import { useCustomArtworkStore } from "../../stores/customArtworkStore";
import { useGameStore } from "../../stores/gameStore";
import { getHeaderImageUrl } from "../../lib/tauri";

export function Cover({ id, name, className = "" }: { id: number; name: string; className?: string }) {
  const custom = useCustomArtworkStore((s) => s.overrides[id]?.headerUrl);
  const cached = useGameStore((s) => s.details[id]?.header_image);
  const url = custom || cached || (id > 0 ? getHeaderImageUrl(id) : "");
  const [failed, setFailed] = useState("");
  return url && failed !== url ? (
    <img
      src={url}
      alt={name}
      loading="lazy"
      decoding="async"
      className={"rp-cover " + className}
      onError={() => setFailed(url)}
    />
  ) : (
    <span className={"rp-cover rp-cover-fallback " + className}>{name}</span>
  );
}
