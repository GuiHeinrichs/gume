// A IA olha os candidatos que os sinais apontaram e diz quais valem virar corte e como cortar cada um.
// Os critérios são os que a mesa de cortes usava na escolha manual.
import { z } from 'zod';
import { comRegras, pedir, type ClienteIa, type RespostaIa } from './pedir';

export interface CandidatoParaIa {
  n: number;
  inicio: number;
  fim: number;
  sinais: string[];
  capitulo: string | null;
  /** Fala em volta do candidato, uma linha por frase: "[início → fim] texto", tempos em segundos do vídeo. */
  fala: string;
}

export interface ContextoDosMomentos {
  conta: string;
  criador: string | null;
  proprio: boolean;
  idiomaDaFala: string;
  tituloDaFonte: string;
  duracaoDaFonte: number;
  /** O que o desempenho da conta já mostrou (vazio = ainda sem dados). */
  aprendizado: string;
  /** As regras da conta sobre a escolha do corte e o gancho, já em texto. */
  regras?: string;
  candidatos: CandidatoParaIa[];
}

const esquemaMomentos = z.object({
  escolhidos: z.array(
    z.object({
      candidato: z.number(),
      trechos: z.array(z.object({ inicio: z.number(), fim: z.number() })),
      gancho: z.string(),
      porque: z.string(),
    }),
  ),
});
export type MomentosDaIa = z.infer<typeof esquemaMomentos>;

export function sugerirMomentos(cliente: ClienteIa, modelo: string, c: ContextoDosMomentos): Promise<RespostaIa<MomentosDaIa>> {
  const cabecalho = [
    c.conta ? `Sobre a conta: ${c.conta}` : null,
    c.proprio ? 'Fonte: gameplay da própria pessoa.' : `Fonte: vídeo de ${c.criador ?? 'criador não informado'}.`,
    `Título do vídeo: ${c.tituloDaFonte}`,
    `Duração do vídeo: ${Math.round(c.duracaoDaFonte)} segundos`,
    `Idioma da fala: ${c.idiomaDaFala}`,
    c.aprendizado ? `O que o desempenho desta conta já mostrou:\n${c.aprendizado}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  const candidatos = c.candidatos
    .map(
      (k) =>
        `<candidato n="${k.n}" inicio="${k.inicio.toFixed(1)}" fim="${k.fim.toFixed(1)}"${k.capitulo ? ` capitulo="${k.capitulo.replace(/"/g, "'")}"` : ''}>\n` +
        `Sinais: ${k.sinais.join(', ') || 'só o pico combinado'}\n` +
        `${k.fala || '(sem transcrição neste pedaço)'}\n</candidato>`,
    )
    .join('\n\n');

  return pedir(cliente, {
    modelo,
    esquema: esquemaMomentos,
    sistema: comRegras(`Você ajuda uma pessoa que publica cortes verticais de gameplay e lives no TikTok para o público brasileiro. Um programa achou, por sinais automáticos (volume, palavras de reação, trechos mais repetidos), pedaços de um vídeo longo que podem render corte. Os sinais só apontam onde olhar: sua tarefa é ler o que é dito em cada candidato e dizer quais valem a pena e exatamente onde cortar. A pessoa confere tudo no editor antes de renderizar.

O que faz um corte funcionar:
- Começa no gancho: o primeiro segundo já tem ação, reação ou uma fala intrigante. O "setup" morno fica de fora; se faltar contexto, ele vai no texto do gancho, não em dez segundos de vídeo.
- Fecha em alta: termina logo depois do clímax ou da piada, sem a conversa que vem depois.
- Se explica sozinho: quem nunca viu o vídeo entende.
- Duração: de 15 a 45 segundos é o ideal; até 60 se a história pedir.
- Respeita as frases: início e fim caem nos tempos das falas, sem cortar ninguém no meio da palavra.

Como responder:
- Escolha de 1 a 6 candidatos, só os que realmente rendem. Se nenhum render, devolva a lista vazia: é uma resposta válida e útil.
- Em "trechos", dê os tempos em segundos do vídeo original (os mesmos números que aparecem entre colchetes). Um trecho só quando o momento é contínuo. Use dois ou mais quando houver tempo morto no meio que vale pular (o corte junta os trechos em sequência); cada trecho precisa fazer sentido emendado no anterior.
- Fique perto do candidato: os trechos devem estar dentro dele ou a poucos segundos das bordas.
- Em "gancho", a frase que fica escrita no topo do vídeo: até 7 palavras, em português do Brasil, verdadeira sobre o que acontece, sem emoji e sem entregar o desfecho.
- Em "porque", uma ou duas frases: o que acontece no corte e por que prende. Se um candidato parecido já apareceu, não repita.
- Sem transcrição num candidato, você não tem como julgar: deixe-o de fora.`, c.regras),
    conteudo: [{ type: 'text', text: `${cabecalho}\n\nCandidatos:\n\n${candidatos}` }],
  });
}
