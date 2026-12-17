/**
 * @module Icon
 * @description Componente de ícones SVG inline do PBL.
 *
 * Utiliza paths SVG inline ao invés de uma biblioteca de ícones para
 * manter o bundle mínimo (zero dependências externas para ícones).
 * Todos os ícones seguem o padrão Lucide/Feather (24x24 viewBox, 2px stroke).
 *
 * ## Adicionando novos ícones
 *
 * 1. Encontre o path SVG no site do Lucide (lucide.dev)
 * 2. Adicione a entrada no objeto `ICON_PATHS` abaixo
 * 3. O tipo será automaticamente inferido pelo TypeScript
 */

/**
 * Mapa de nome → path SVG para cada ícone disponível.
 * A key é usada como `name` no componente Icon.
 */
const ICON_PATHS: Record<string, string> = {
  copy: "M8 4H6a2 2 0 00-2 2v14a2 2 0 002 2h12a2 2 0 002-2V6a2 2 0 00-2-2h-2 M8 4a2 2 0 012-2h6a2 2 0 012 2v0a2 2 0 01-2 2H10a2 2 0 01-2-2z",
  save: "M19 21H5a2 2 0 01-2-2V5a2 2 0 012-2h11l5 5v11a2 2 0 01-2 2z M17 21v-8H7v8 M7 3v5h8",
  refresh:
    "M1 4v6h6 M23 20v-6h-6 M20.49 9A9 9 0 005.64 5.64L1 10m22 4l-4.64 4.36A9 9 0 013.51 15",
  trash:
    "M3 6h18 M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2 M10 11v6 M14 11v6",
  download: "M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4 M7 10l5 5 5-5 M12 15V3",
  print:
    "M6 9V2h12v7 M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2 M6 14h12v8H6z",
  info: "M12 22a10 10 0 100-20 10 10 0 000 20z M12 16v-4 M12 8h.01",
  check: "M20 6L9 17l-5-5",
  x: "M18 6L6 18 M6 6l12 12",
  clock: "M12 22a10 10 0 100-20 10 10 0 000 20z M12 6v6l4 2",
  star: "M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z",
  "star-off":
    "M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z M4.5 4.5l15 15",
  lock: "M19 11H5a2 2 0 00-2 2v7a2 2 0 002 2h14a2 2 0 002-2v-7a2 2 0 00-2-2z M7 11V7a5 5 0 0110 0v4",
  upload: "M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4 M17 8l-5-5-5 5 M12 3v12",
  plus: "M12 5v14 M5 12h14",
  bolt: "M13 2L3 14h9l-1 8 10-12h-9l1-8",
  user: "M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2 M12 3a4 4 0 100 8 4 4 0 000-8z",
  menu: "M3 12h18 M3 6h18 M3 18h18",
  "arrow-left": "M19 12H5 M12 19l-7-7 7-7",
  "arrow-right": "M5 12h14 M12 5l7 7-7 7",
  "arrow-up": "M18 15l-6-6-6 6",
  search: "M21 21l-4.35-4.35 M11 19a8 8 0 100-16 8 8 0 000 16z",
  sliders: "M4 6h16 M6 12h12 M8 18h8",
  sparkles:
    "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z M19 16l.7 1.8L21.5 18.5l-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7L19 16z",
  home: "M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z M9 22V12h6v10",
  folder: "M22 19a2 2 0 01-2 2H4a2 2 0 01-2-2V5a2 2 0 012-2h5l2 3h9a2 2 0 012 2z",
  settings:
    "M14.7 6.3a1 1 0 000 1.4l1.6 1.6a1 1 0 001.4 0l3.77-3.77a6 6 0 01-7.94 7.94l-6.91 6.91a2.12 2.12 0 01-3-3l6.91-6.91a6 6 0 017.94-7.94l-3.76 3.76z",
  eye: "M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z M12 9a3 3 0 100 6 3 3 0 000-6z",
  "eye-off":
    "M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94 M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19 M1 1l22 22",
  code: "M16 18l6-6-6-6 M8 6l-6 6 6 6",
  "file-text": "M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z M14 2v6h6 M16 13H8 M16 17H8 M10 9H8",
  maximize: "M15 3h6v6 M9 21H3v-6 M21 3l-7 7 M3 21l7-7",
  minimize: "M4 14h6v6 M20 10h-6V4 M14 10l7-7 M3 21l7-7",
  sun: "M12 7a5 5 0 100 10 5 5 0 000-10z M12 1v2 M12 21v2 M4.22 4.22l1.42 1.42 M18.36 18.36l1.42 1.42 M1 12h2 M21 12h2 M4.22 19.78l1.42-1.42 M18.36 5.64l1.42-1.42",
  moon: "M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z",
  monitor: "M4 3h16a2 2 0 012 2v10a2 2 0 01-2 2H4a2 2 0 01-2-2V5a2 2 0 012-2z M8 21h8 M12 17v4",
  "panel-left": "M3 5a2 2 0 012-2h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V5z M9 3v18",
  "chevron-down": "M6 9l6 6 6-6",
  "chevron-up": "M18 15l-6-6-6 6",
  "external-link": "M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6 M15 3h6v6 M10 14L21 3",
  "alert-triangle":
    "M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z M12 9v4 M12 17h.01",
};

interface Props {
  /** Nome do ícone (deve corresponder a uma key em `ICON_PATHS`) */
  name: keyof typeof ICON_PATHS;
  /** Tamanho em pixels (largura e altura) */
  size?: number;
  /** Classes CSS adicionais para estilização */
  className?: string;
  /** Se `true`, preenche o ícone com a cor atual ao invés de stroke */
  fill?: boolean;
}

/**
 * Renderiza um ícone SVG inline com tamanho e estilo configuráveis.
 *
 * @example
 * ```tsx
 * <Icon name="check" size={16} className="text-ok" />
 * <Icon name="star" size={14} fill />
 * ```
 */
export default function Icon({
  name,
  size = 16,
  className = "",
  fill = false,
}: Props) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}
