import { useId } from 'react';

/** O ícone do Gume (o mesmo de assets/marca/gume.svg): um play fatiado pelo corte. Decorativo. */
export function Selo({ tamanho = 30 }: { tamanho?: number }) {
  const id = useId();
  return (
    <svg className="selo" width={tamanho} height={tamanho} viewBox="0 0 96 96" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-fundo`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#6A68EC" />
          <stop offset="1" stopColor="#4744C6" />
        </linearGradient>
      </defs>
      <rect width="96" height="96" rx="22" fill={`url(#${id}-fundo)`} />
      <g transform="translate(1 -4)" strokeLinejoin="round" strokeWidth="5">
        <path d="M34 22L68.35 44.33L34 54.78Z" fill="#fff" stroke="#fff" />
        <path d="M34 54.78L68.35 44.33L74 48L34 74Z" fill="#FFD60A" stroke="#FFD60A" transform="translate(2 6.6)" />
      </g>
    </svg>
  );
}

/** Ícone e nome, para a barra lateral e as boas-vindas. */
export function Marca({ tamanho = 30 }: { tamanho?: number }) {
  return (
    <div className="marca">
      <Selo tamanho={tamanho} />
      <strong>Gume</strong>
    </div>
  );
}
