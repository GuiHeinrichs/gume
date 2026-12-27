// Página do Gume: o comportamento dela. Sem este arquivo a página continua inteira (um corte de
// exemplo fixo, as quatro capturas uma embaixo da outra, tudo à vista, os links para o repositório).

const semMovimento = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- endereço do repositório ----------
// No GitHub Pages (<dono>.github.io/<repositório>/) os links saem do próprio endereço da página,
// então não precisam ser reescritos se o repositório mudar de nome ou de dono.
(function repositorio() {
  const dono = location.hostname.match(/^([^.]+)\.github\.io$/)?.[1];
  const nome = location.pathname.split('/').filter(Boolean)[0];
  if (!dono || !nome) return;
  const base = `https://github.com/${dono}/${nome}`;
  for (const a of document.querySelectorAll('a[data-repo]')) a.href = base + a.dataset.repo;
  const clone = document.querySelector('[data-clone]');
  const pasta = document.querySelector('[data-pasta]');
  if (clone) clone.textContent = `${base}.git`;
  if (pasta) pasta.textContent = nome;
})();

// ---------- tema claro ou escuro ----------
// Sem escolha, vale o do sistema. A escolha fica no navegador (localStorage) e é aplicada no <head>,
// antes de pintar. As capturas do app trocam junto.
(function tema() {
  const raiz = document.documentElement;
  const botao = document.getElementById('tema');
  const icone = document.getElementById('tema-icone');
  if (!botao || !icone) return;
  const sistema = matchMedia('(prefers-color-scheme: dark)');
  const atual = () => raiz.dataset.tema || (sistema.matches ? 'escuro' : 'claro');

  function pintar() {
    const tema = atual();
    icone.setAttribute('href', tema === 'escuro' ? '#i-sol' : '#i-lua');
    botao.setAttribute('aria-label', tema === 'escuro' ? 'Mudar para o tema claro' : 'Mudar para o tema escuro');
    if (!raiz.dataset.tema) return; // sem escolha, o <picture> já segue o sistema
    for (const img of document.querySelectorAll('img[data-tela]')) {
      for (const fonte of img.parentElement.querySelectorAll('source')) fonte.remove();
      img.src = `img/${img.dataset.tela}-${tema}.webp`;
    }
  }

  botao.addEventListener('click', () => {
    const novo = atual() === 'escuro' ? 'claro' : 'escuro';
    raiz.dataset.tema = novo;
    try {
      localStorage.setItem('gume.tema', novo);
    } catch {
      // navegação privada sem armazenamento: o tema vale só nesta visita
    }
    pintar();
  });
  sistema.addEventListener('change', pintar);
  pintar();
})();

// ---------- cabeçalho: sombra ao rolar e a seção em que a pessoa está ----------
(function cabecalho() {
  const topo = document.getElementById('topo');
  if (!topo) return;
  const aoRolar = () => topo.classList.toggle('rolando', scrollY > 12);
  addEventListener('scroll', aoRolar, { passive: true });
  aoRolar();

  if (!('IntersectionObserver' in window)) return;
  const links = new Map();
  for (const a of topo.querySelectorAll('.topo-nav a')) {
    const secao = document.querySelector(a.getAttribute('href'));
    if (secao) links.set(secao, a);
  }
  const olheiro = new IntersectionObserver(
    (entradas) => {
      for (const e of entradas) {
        const link = links.get(e.target);
        link.classList.toggle('atual', e.isIntersecting);
        if (e.isIntersecting) link.setAttribute('aria-current', 'true');
        else link.removeAttribute('aria-current');
      }
    },
    { rootMargin: '-45% 0px -50% 0px' },
  );
  for (const secao of links.keys()) olheiro.observe(secao);
})();

// ---------- entrada dos blocos ao rolar ----------
(function revelar() {
  const blocos = document.querySelectorAll('[data-revelar]');
  if (!('IntersectionObserver' in window)) {
    for (const b of blocos) b.classList.add('visto');
    return;
  }
  const olheiro = new IntersectionObserver(
    (entradas) => {
      for (const e of entradas) {
        if (!e.isIntersecting) continue;
        e.target.classList.add('visto');
        olheiro.unobserve(e.target);
      }
    },
    { threshold: 0.12, rootMargin: '0px 0px -6% 0px' },
  );
  for (const b of blocos) olheiro.observe(b);
})();

// ---------- a live, os momentos e o corte tocando no celular ----------
(function trilha() {
  const faixa = document.getElementById('faixa');
  const ondas = document.getElementById('ondas');
  const agulha = document.getElementById('agulha');
  if (!faixa || !ondas) return;

  const MOMENTOS = [
    { hora: '0:42:10', dur: 29, gancho: 'ELE SÓ QUERIA O CARRO DO UBER', fala: ['eu', 'só', 'pedi', 'um', 'uber'], motivo: 'Pico de volume, com o chat disparando junto.' },
    { hora: '1:17:45', dur: 31, gancho: 'O ASSALTO DEU RUIM', fala: ['corre,', 'corre,', 'corre!'], motivo: 'É o trecho mais repetido da live.' },
    { hora: '1:58:02', dur: 34, gancho: 'A BIKE SAIU CARA', fala: ['quanto', 'custa', 'isso?'], motivo: 'Palavras de reação na fala e pico de volume.' },
    { hora: '2:36:30', dur: 27, gancho: 'ACHOU UMA BALEIA', fala: ['olha', 'o', 'tamanho', 'disso'], motivo: 'Pico no chat e trecho repetido.' },
  ];
  const botoes = [...faixa.querySelectorAll('.momento')];
  const centros = botoes.map((b) => parseFloat(b.style.getPropertyValue('--x')) / 100);

  // O desenho do som: ruído baixo com um morro em cada momento. Sempre igual (sem sorteio).
  const BARRAS = 148;
  const barras = [];
  for (let i = 0; i < BARRAS; i++) {
    const x = (i + 0.5) / BARRAS;
    const ruido = 0.5 + 0.5 * Math.sin(i * 12.9898) * Math.sin(i * 4.1414 + 1.3);
    let altura = 0.14 + 0.2 * ruido;
    for (const c of centros) altura += 0.62 * Math.exp(-(((x - c) / 0.021) ** 2));
    const barra = document.createElement('i');
    barra.style.setProperty('--h', `${Math.min(100, Math.round(altura * 100))}%`);
    barra.style.setProperty('--n', String(i % 7));
    ondas.append(barra);
    barras.push(barra);
  }

  const gancho = document.getElementById('gancho');
  const legenda = document.getElementById('legenda');
  const duracao = document.getElementById('duracao');
  const leitura = document.getElementById('leitura');
  const barra = document.getElementById('barra');

  function pintar(indice) {
    const largura = faixa.clientWidth || 1;
    const meia = Math.max(0.019, 17 / largura);
    barras.forEach((b, i) => {
      const x = (i + 0.5) / BARRAS;
      b.classList.toggle('no-corte', indice >= 0 && Math.abs(x - centros[indice]) <= meia);
    });
    botoes.forEach((b, i) => b.setAttribute('aria-pressed', String(i === indice)));
  }

  // A legenda palavra por palavra, como sai no corte: a palavra da vez fica amarela.
  let relogio = 0;
  function falar(palavras) {
    clearInterval(relogio);
    const partes = palavras.map((p) => Object.assign(document.createElement('span'), { textContent: p }));
    legenda.replaceChildren(...partes.flatMap((p) => [p, ' ']));
    const marcar = (vez) =>
      partes.forEach((p, i) => {
        p.classList.toggle('dita', i < vez);
        p.classList.toggle('falada', i === vez);
      });
    if (semMovimento) {
      marcar(palavras.length - 1);
      return;
    }
    let passo = 0;
    marcar(0);
    relogio = setInterval(() => {
      passo = (passo + 1) % (palavras.length + 3); // segura a última palavra um instante e recomeça
      marcar(Math.min(passo, palavras.length - 1));
    }, 380);
  }

  function escolher(indice, animar) {
    const m = MOMENTOS[indice];
    pintar(indice);
    gancho.textContent = m.gancho;
    duracao.textContent = `0:${m.dur}`;
    leitura.replaceChildren(Object.assign(document.createElement('b'), { textContent: m.hora }), `${m.motivo} Vira um corte de ${m.dur} segundos.`);
    falar(m.fala);
    if (!animar || semMovimento) return;
    for (const a of barra?.getAnimations() || []) a.currentTime = 0; // o corte recomeça
    gancho.animate(
      [
        { transform: 'scale(1.45)', opacity: 0 },
        { transform: 'scale(0.96)', opacity: 1, offset: 0.7 },
        { transform: 'scale(1)', opacity: 1 },
      ],
      { duration: 380, easing: 'cubic-bezier(.2,.8,.2,1)' },
    );
  }

  botoes.forEach((b, i) => b.addEventListener('click', () => escolher(i, true)));
  addEventListener('resize', () => pintar(botoes.findIndex((b) => b.getAttribute('aria-pressed') === 'true')));

  // Na chegada, a agulha percorre a live e para no momento escolhido.
  const inicial = 1;
  falar(MOMENTOS[inicial].fala);
  if (semMovimento || !agulha.animate) {
    pintar(inicial);
    return;
  }
  pintar(-1);
  const destino = `${centros[inicial] * 100}%`;
  agulha
    .animate(
      [
        { left: '0%', opacity: 0 },
        { left: '3%', opacity: 1, offset: 0.08 },
        { left: destino, opacity: 1, offset: 0.9 },
        { left: destino, opacity: 0 },
      ],
      { duration: 1500, delay: 900, easing: 'cubic-bezier(.45,.05,.25,1)' },
    )
    .finished.then(() => {
      // se a pessoa já escolheu outro enquanto a agulha andava, a escolha dela vale
      if (!botoes.some((b) => b.getAttribute('aria-pressed') === 'true')) pintar(inicial);
    });
})();

// ---------- o celular acompanha o ponteiro ----------
(function inclinar() {
  const campo = document.querySelector('.abertura-campo');
  const palco = document.getElementById('palco');
  if (!campo || !palco || semMovimento || !matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  campo.addEventListener('pointermove', (e) => {
    const r = palco.getBoundingClientRect();
    const dx = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / (innerWidth / 2)));
    const dy = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 2)) / (innerHeight / 2)));
    palco.style.setProperty('--ry', `${(-4 + dx * 12).toFixed(2)}deg`);
    palco.style.setProperty('--rx', `${(2 - dy * 9).toFixed(2)}deg`);
  });
  campo.addEventListener('pointerleave', () => {
    palco.style.removeProperty('--ry');
    palco.style.removeProperty('--rx');
  });
})();

// ---------- o vídeo de demonstração ----------
// Toca só enquanto está à vista e para de vez se a pessoa pausar. Quem pediu menos movimento vê o
// primeiro quadro e decide. Sem este script, ficam os controles do próprio navegador.
(function demo() {
  const video = document.querySelector('#demo video');
  const botao = document.getElementById('demo-botao');
  const icone = document.getElementById('demo-icone');
  if (!video || !botao || !icone || !('IntersectionObserver' in window)) return;
  let querVer = !semMovimento;
  video.controls = false;
  botao.hidden = false;

  const tocar = () => video.play().catch(() => {}); // o navegador pode recusar: o botão continua lá
  function pintar() {
    icone.setAttribute('href', video.paused ? '#i-tocar' : '#i-pausar');
    botao.setAttribute('aria-label', video.paused ? 'Assistir à demonstração' : 'Pausar a demonstração');
  }
  video.addEventListener('play', pintar);
  video.addEventListener('pause', pintar);
  botao.addEventListener('click', () => {
    querVer = video.paused;
    if (querVer) tocar();
    else video.pause();
  });
  new IntersectionObserver(
    ([e]) => {
      if (!e.isIntersecting) video.pause();
      else if (querVer) tocar();
    },
    { threshold: 0.35 },
  ).observe(video);
})();

// ---------- capturas em abas ----------
(function telas() {
  const abas = [...document.querySelectorAll('.aba')];
  if (!abas.length) return;
  const paineis = abas.map((a) => document.getElementById(a.getAttribute('aria-controls')));

  function mostrar(indice, focar, animar) {
    abas.forEach((aba, i) => {
      const ativa = i === indice;
      aba.setAttribute('aria-selected', String(ativa));
      aba.tabIndex = ativa ? 0 : -1;
      paineis[i].hidden = !ativa;
    });
    if (focar) abas[indice].focus();
    if (animar && !semMovimento) {
      paineis[indice].animate(
        [
          { opacity: 0, transform: 'translateY(10px)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' },
      );
    }
  }

  abas.forEach((aba, i) => {
    aba.addEventListener('click', () => mostrar(i, false, true));
    aba.addEventListener('keydown', (e) => {
      const passo = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!passo) return;
      e.preventDefault();
      mostrar((i + passo + abas.length) % abas.length, true, true);
    });
  });
  mostrar(0, false, false);
})();

// ---------- o Revisor: quebra → correção → cumpre ----------
(function revisor() {
  const caixa = document.getElementById('revisor');
  const botao = document.getElementById('corrigir');
  if (!caixa || !botao) return;
  botao.addEventListener('click', () => {
    const cumpre = caixa.dataset.estado !== 'cumpre';
    caixa.dataset.estado = cumpre ? 'cumpre' : 'quebra';
    document.getElementById('veredito-quebra').hidden = cumpre;
    document.getElementById('veredito-cumpre').hidden = !cumpre;
    botao.textContent = cumpre ? 'Desfazer a correção' : 'Aplicar correção';
    botao.className = cumpre ? 'botao botao-liso botao-p' : 'botao botao-tinta botao-p';
  });
})();

// ---------- copiar os comandos ----------
(function copiar() {
  const botao = document.getElementById('copiar');
  const comandos = document.getElementById('comandos');
  if (!botao || !comandos) return;
  if (!navigator.clipboard) {
    botao.hidden = true;
    return;
  }
  botao.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(comandos.textContent);
      botao.textContent = 'Copiado';
    } catch {
      botao.textContent = 'Não deu para copiar';
    }
    setTimeout(() => (botao.textContent = 'Copiar'), 1800);
  });
})();
