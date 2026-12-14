/**
 * @module PersonaAvatar
 * @description Componente memoizado de avatar de persona com fallback de iniciais.
 *
 * Usa `loading="lazy"`, `decoding="async"` e cache em memória de URLs que falharam
 * para evitar requests 404 repetidos ao alternar filtros/telas.
 */

import { memo, useState } from "react";
import type { Persona } from "@pbl/shared/constants";
import { idToColor, getInitials } from "./PersonaAvatarUtils";

const AVATAR_BASE_DEFAULT =
  "https://raw.githubusercontent.com/marlonmotta/PROMETHEUS-BRIDGE-LEARN/main/personas/avatars";

/** Cache em memória para evitar re-tentativas de imagens 404 ao remontar tiles */
const failedAvatarSrcs = new Set<string>();

interface Props {
  persona: Persona;
  size?: number;
  base?: string;
}

export default memo(function PersonaAvatar({
  persona,
  size = 40,
  base = AVATAR_BASE_DEFAULT,
}: Props) {
  const id = persona.meta?.id || "";
  const name = persona.meta?.display_name || "?";
  const src = `${base}/${id}.webp`;
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  const isFailed = !id || failedSrc === src || failedAvatarSrcs.has(src);

  if (isFailed) {
    return (
      <div
        className="rounded-full flex items-center justify-center font-bold text-white shrink-0 aspect-square select-none"
        style={{
          width: size,
          height: size,
          backgroundColor: idToColor(id || name),
          fontSize: size * 0.38,
        }}
      >
        {getInitials(name)}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={name}
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      onError={() => {
        failedAvatarSrcs.add(src);
        setFailedSrc(src);
      }}
      className="rounded-full object-cover shrink-0 aspect-square"
      style={{ width: size, height: size, minWidth: size, minHeight: size }}
    />
  );
});
