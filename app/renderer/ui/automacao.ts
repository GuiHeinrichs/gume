// O que precisa estar pronto para o Gume trabalhar sozinho (achar, cortar, publicar e medir), lido de
// uma vez só dos canais que já existem. O guia de primeiro acesso e o painel Hoje mostram a mesma lista.
import { useCallback, useEffect, useState } from 'react';
import type { AbaAjustes, IdTela } from '../telas/telas';
import type { NomeIcone } from './icones';
import { chamar, mensagemDe } from './useChamada';

export interface PassoDaAutomacao {
  id: 'ferramentas' | 'chave' | 'sobre' | 'tiktok' | 'radar';
  icone: NomeIcone;
  titulo: string;
  /** Para que serve, numa frase. */
  porque: string;
  /** Como está agora. */
  estado: string;
  /** null: ainda não deu para saber (carregando, ou conta não conferida nesta sessão). */
  pronto: boolean | null;
  /** Onde resolver. */
  destino: { tela: IdTela; aba?: AbaAjustes; rotulo: string };
}

export interface InterruptorDaAutomacao {
  id: 'assistente' | 'fila' | 'leitura';
  titulo: string;
  detalhe: string;
  ligado: boolean;
}

export interface Automacao {
  carregando: boolean;
  passos: PassoDaAutomacao[];
  interruptores: InterruptorDaAutomacao[];
  /** Quantos itens (passos e interruptores) estão prontos. */
  prontos: number;
  total: number;
  erro: string | null;
  /** Conferindo a conta do TikTok agora (abre o Chrome de publicação). */
  conferindo: boolean;
  recarregar: () => void;
  conferirTikTok: () => Promise<void>;
  mudar: (id: InterruptorDaAutomacao['id'], ligado: boolean) => Promise<void>;
}

interface Lido {
  ferramentas: { prontas: number; total: number; faltando: string[] } | null;
  temChave: boolean | null;
  sobre: string | null;
  tiktok: { logado: boolean | null; recado: string } | null;
  fontesDoRadar: number | null;
  publicarSozinho: boolean;
  modoAuto: boolean;
  horarios: string[];
  leituraDiaria: boolean;
}

const VAZIO: Lido = { ferramentas: null, temChave: null, sobre: null, tiktok: null, fontesDoRadar: null, publicarSozinho: false, modoAuto: false, horarios: [], leituraDiaria: false };

const plural = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`;

export function useAutomacao(ativo = true): Automacao {
  const [lido, setLido] = useState<Lido>(VAZIO);
  const [carregando, setCarregando] = useState(true);
  const [conferindo, setConferindo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [rodada, setRodada] = useState(0);

  useEffect(() => {
    if (!ativo) return;
    let vale = true;
    const guardar = (parte: Partial<Lido>): void => {
      if (vale) setLido((l) => ({ ...l, ...parte }));
    };
    setCarregando(true);
    // cada leitura entra quando chega: o diagnóstico das ferramentas é o mais demorado
    const leituras = [
      chamar('ia:estado').then((ia) => guardar({ temChave: ia.temChave })),
      chamar('conta:ler').then((c) => guardar({ sobre: c.sobre })),
      chamar('fila:abrir').then((f) => guardar({ tiktok: f.conta ? { logado: f.conta.logado, recado: f.conta.recado } : null, modoAuto: f.modo === 'auto', horarios: f.horarios })),
      chamar('radar:abrir').then((r) => guardar({ fontesDoRadar: r.fontes.consultas.length + r.fontes.hashtags.length + r.fontes.canais.length + r.fontes.perfis.length })),
      chamar('assistente:ajustes').then((a) => guardar({ publicarSozinho: a.publicarSozinho })),
      chamar('desempenho:abrir').then((d) => guardar({ leituraDiaria: d.automatica })),
      chamar('motor:diagnostico').then((d) => {
        const precisa = d.itens.filter((i) => !i.opcional);
        const faltando = precisa.filter((i) => i.problema).map((i) => i.nome);
        guardar({ ferramentas: { prontas: precisa.length - faltando.length, total: precisa.length, faltando } });
      }),
    ];
    void Promise.allSettled(leituras).then((r) => {
      if (!vale) return;
      const falha = r.find((x): x is PromiseRejectedResult => x.status === 'rejected');
      setErro(falha ? mensagemDe(falha.reason) : null);
      setCarregando(false);
    });
    return () => {
      vale = false;
    };
  }, [ativo, rodada]);

  const recarregar = useCallback(() => setRodada((n) => n + 1), []);

  const conferirTikTok = useCallback(async () => {
    setConferindo(true);
    setErro(null);
    try {
      const c = await chamar('tiktok:estado');
      setLido((l) => ({ ...l, tiktok: { logado: c.logado, recado: c.recado } }));
    } catch (e) {
      setErro(mensagemDe(e));
    } finally {
      setConferindo(false);
    }
  }, []);

  const mudar = useCallback(
    async (id: InterruptorDaAutomacao['id'], ligado: boolean) => {
      setErro(null);
      const antes = lido;
      // marca na hora; se o processo principal recusar, volta ao que estava
      setLido((l) => ({ ...l, ...(id === 'assistente' ? { publicarSozinho: ligado } : id === 'fila' ? { modoAuto: ligado } : { leituraDiaria: ligado }) }));
      try {
        if (id === 'assistente') await chamar('assistente:gravarAjustes', { publicarSozinho: ligado });
        else if (id === 'fila') await chamar('fila:preferencias', { horarios: antes.horarios.length ? antes.horarios : ['12:00', '18:00', '21:00'], modo: ligado ? 'auto' : 'revisao' });
        else await chamar('desempenho:automatica', { ligada: ligado });
      } catch (e) {
        setLido(antes);
        setErro(mensagemDe(e));
      }
    },
    [lido],
  );

  const f = lido.ferramentas;
  const passos: PassoDaAutomacao[] = [
    {
      id: 'ferramentas',
      icone: 'ferramentas',
      titulo: 'Ferramentas do computador',
      porque: 'ffmpeg renderiza, yt-dlp baixa, Whisper transcreve e o Chrome publica.',
      estado: f === null ? 'Conferindo…' : f.faltando.length === 0 ? `${plural(f.total, 'ferramenta encontrada', 'ferramentas encontradas')}` : `Falta: ${f.faltando.join(', ')}`,
      pronto: f === null ? null : f.faltando.length === 0,
      destino: { tela: 'ajustes', aba: 'ferramentas', rotulo: 'Instalar o que falta' },
    },
    {
      id: 'chave',
      icone: 'chave',
      titulo: 'Chave da Anthropic',
      porque: 'É com ela que o Assistente pensa e escolhe os cortes. Fica cifrada neste computador.',
      estado: lido.temChave === null ? 'Conferindo…' : lido.temChave ? 'Chave guardada' : 'Nenhuma chave guardada',
      pronto: lido.temChave,
      destino: { tela: 'ajustes', aba: 'ia', rotulo: 'Guardar a chave' },
    },
    {
      id: 'sobre',
      icone: 'edicao',
      titulo: 'Descrição da conta',
      porque: 'Duas frases sobre o tema e o público: entram em toda sugestão da IA.',
      estado: lido.sobre === null ? 'Conferindo…' : lido.sobre.trim() ? 'Descrição salva' : 'Ainda sem descrição',
      pronto: lido.sobre === null ? null : lido.sobre.trim().length > 0,
      destino: { tela: 'ajustes', aba: 'geral', rotulo: 'Escrever' },
    },
    {
      id: 'tiktok',
      icone: 'tiktok',
      titulo: 'Conta do TikTok conectada',
      porque: 'O login é feito uma vez no Chrome de publicação e fica guardado no perfil dele.',
      estado: lido.tiktok === null ? 'Ainda não conferida nesta sessão' : lido.tiktok.logado ? 'Conectada' : lido.tiktok.recado,
      pronto: lido.tiktok === null ? null : lido.tiktok.logado === true,
      destino: { tela: 'fila', rotulo: 'Abrir a Fila' },
    },
    {
      id: 'radar',
      icone: 'radar',
      titulo: 'Onde o Radar procura',
      porque: 'Buscas, hashtags, canais e perfis de onde saem os virais e as pautas.',
      estado: lido.fontesDoRadar === null ? 'Conferindo…' : lido.fontesDoRadar > 0 ? plural(lido.fontesDoRadar, 'fonte configurada', 'fontes configuradas') : 'Nenhuma fonte configurada',
      pronto: lido.fontesDoRadar === null ? null : lido.fontesDoRadar > 0,
      destino: { tela: 'radar', rotulo: 'Abrir o Radar' },
    },
  ];

  const interruptores: InterruptorDaAutomacao[] = [
    { id: 'assistente', titulo: 'Assistente publica sem pedir confirmação', detalhe: 'Quando você pedir para publicar ou agendar, ele manda direto ao TikTok. Excluir um post sempre pede o seu clique.', ligado: lido.publicarSozinho },
    { id: 'fila', titulo: 'Fila publica sozinha', detalhe: 'O robô clica em Publicar depois de conferir a legenda. Desligado, ele preenche o post e espera você.', ligado: lido.modoAuto },
    { id: 'leitura', titulo: 'Ler os números todo dia', detalhe: 'Uma leitura diária do TikTok Studio, com o app aberto, para o Gume aprender o que rende.', ligado: lido.leituraDiaria },
  ];

  const prontos = passos.filter((p) => p.pronto === true).length + interruptores.filter((i) => i.ligado).length;
  return { carregando, passos, interruptores, prontos, total: passos.length + interruptores.length, erro, conferindo, recarregar, conferirTikTok, mudar };
}
