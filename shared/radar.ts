/** Um número estável para cada endereço: a fila reconhece o mesmo raio-X pedido duas vezes e a interface sabe qual vídeo está em andamento. */
export function idDoEndereco(url: string): number {
  let h = 0;
  for (const c of url) h = (h * 31 + c.charCodeAt(0)) | 0;
  return (Math.abs(h) % 2_000_000_000) + 1;
}
