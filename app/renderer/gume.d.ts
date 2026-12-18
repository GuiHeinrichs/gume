import type { PonteGume } from '../../shared/ipc';

declare global {
  interface Window {
    /** Ponte para o processo principal. Só existe dentro do app (não ao abrir a interface num navegador). */
    gume?: PonteGume;
  }
}
