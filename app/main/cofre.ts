// O que fica só nesta máquina, no perfil do app: onde está a pasta de trabalho e a chave da IA.
// A chave é cifrada pelo sistema (no Windows, DPAPI) e nunca sai do processo principal.
// Sem dependência do Electron: a cifra é passada por quem cria o cofre.
import fs from 'node:fs';
import path from 'node:path';

export interface Cifra {
  disponivel(): boolean;
  cifrar(texto: string): Buffer;
  decifrar(dados: Buffer): string;
}

export type Tema = 'sistema' | 'claro' | 'escuro';

interface Preferencias {
  pastaTrabalho: string | null;
  /** Claro, escuro, ou seguir o Windows. */
  tema: Tema;
  /** Últimos caracteres da chave guardada, só para a pessoa reconhecer qual é. */
  finalDaChave: string | null;
}

const VAZIO: Preferencias = { pastaTrabalho: null, tema: 'sistema', finalDaChave: null };

export class Cofre {
  private readonly arquivoPreferencias: string;
  private readonly arquivoChave: string;

  constructor(
    pastaPerfil: string,
    private readonly cifra: Cifra,
  ) {
    fs.mkdirSync(pastaPerfil, { recursive: true });
    this.arquivoPreferencias = path.join(pastaPerfil, 'gume-local.json');
    this.arquivoChave = path.join(pastaPerfil, 'chave-ia.bin');
  }

  preferencias(): Preferencias {
    try {
      return { ...VAZIO, ...(JSON.parse(fs.readFileSync(this.arquivoPreferencias, 'utf8')) as Partial<Preferencias>) };
    } catch {
      return { ...VAZIO };
    }
  }

  private gravar(mudanca: Partial<Preferencias>): void {
    fs.writeFileSync(this.arquivoPreferencias, JSON.stringify({ ...this.preferencias(), ...mudanca }, null, 2));
  }

  definirPastaDeTrabalho(pasta: string): void {
    this.gravar({ pastaTrabalho: pasta });
  }

  definirTema(tema: Tema): void {
    this.gravar({ tema });
  }

  cifraDisponivel(): boolean {
    return this.cifra.disponivel();
  }

  temChave(): boolean {
    return fs.existsSync(this.arquivoChave);
  }

  guardarChave(chave: string): void {
    if (!this.cifra.disponivel()) {
      throw Object.assign(new Error('Este sistema não oferece armazenamento cifrado; a chave não foi guardada.'), { esperado: true });
    }
    fs.writeFileSync(this.arquivoChave, this.cifra.cifrar(chave));
    this.gravar({ finalDaChave: chave.slice(-4) });
  }

  removerChave(): void {
    fs.rmSync(this.arquivoChave, { force: true });
    this.gravar({ finalDaChave: null });
  }

  /** Só para uso dentro do processo principal. null quando não há chave ou ela não pôde ser lida. */
  lerChave(): string | null {
    if (!this.temChave() || !this.cifra.disponivel()) return null;
    try {
      return this.cifra.decifrar(fs.readFileSync(this.arquivoChave));
    } catch {
      return null;
    }
  }
}
