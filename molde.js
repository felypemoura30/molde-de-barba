// Geometria do molde de barba. Tudo em mm, no referencial da cabeça:
// x = lado, y = para cima, z = para a frente, origem entre as orelhas.
// Script clássico (não módulo) para o index.html abrir com duplo clique, sem servidor.

const IRIS_MM = 11.7; // diâmetro horizontal da íris, quase constante em adultos
const ESPESSURA = 2; // parede da peça
const FOCAL = 0.72; // distância focal ÷ lado maior da foto
const RAIO_REF = 70; // converte ângulo em mm ao interpolar a superfície
// Contorno do rosto no MediaPipe, da testa (10) ao queixo (152), nos dois lados.
const OVAL_ESQ = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152];
const OVAL_DIR = [10, 109, 67, 103, 54, 21, 162, 127, 234, 93, 132, 58, 172, 136, 150, 149, 176, 148, 152];

const LINHA_MEDIA = [10, 1, 2, 0, 17, 152]; // testa, nariz, lábios e queixo

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const n = Math.hypot(...a) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const dist = (a, b) => Math.hypot(...sub(a, b));

/** Converte os 478 pontos do MediaPipe (imagem W×H) em mm no referencial da cabeça. */
function medirRosto(marcos, W, H) {
  const px = marcos.map((m) => [m.x * W, m.y * H, m.z * W]);
  const mmPorPx = (2 * IRIS_MM) / (dist(px[469], px[471]) + dist(px[474], px[476]));
  // shortcut: distância focal típica de webcam/celular (~26 mm equiv.), ler do EXIF se a largura sair errada
  const distancia = FOCAL * Math.max(W, H) * mmPorPx;
  const zIris = (px[468][2] + px[473][2]) / 2;
  // Desfaz a perspectiva: a mandíbula está mais longe da câmera e aparece menor do que é.
  const cam = px.map(([u, v, w]) => {
    const z = (zIris - w) * mmPorPx;
    const k = mmPorPx * (1 - z / distancia);
    return [(u - W / 2) * k, (H / 2 - v) * k, z];
  });

  const ex = unit(sub(cam[454], cam[234]));
  const vertical = sub(cam[10], cam[152]);
  const ey = unit(sub(vertical, ex.map((v) => v * dot(vertical, ex))));
  const ez = cross(ex, ey);
  const origem = mix(cam[234], cam[454], 0.5);
  const pontos = cam.map((p) => { const d = sub(p, origem); return [dot(d, ex), dot(d, ey), dot(d, ez)]; });

  // O MediaPipe erra a profundidade de um lado para o outro e joga o queixo para fora do centro.
  // A posição na foto é confiável: corrige até a linha média ficar em x = 0.
  const meio = LINHA_MEDIA.map((i) => pontos[i]);
  const desvio = meio.reduce((s, [x, , z]) => s + x * z, 0) / meio.reduce((s, [, , z]) => s + z * z, 0);
  for (const q of pontos) q[0] -= desvio * q[2];

  return {
    pontos,
    distancia,
    giro: ((Math.atan2(ez[0], ez[2]) + Math.atan(desvio)) * 180) / Math.PI,
    inclinacao: (Math.asin(ez[1]) * 180) / Math.PI,
    pupilas: dist(pontos[468], pontos[473]),
    largura: dist(pontos[234], pontos[454]),
    profundidade: pontos[152][2],
    pescoco: 0.6 * pontos[152][2], // proporção comum, vale até haver foto de perfil
    paraPixel([x, y, z]) {
      const c = [0, 1, 2].map((i) => origem[i] + ex[i] * (x + desvio * z) + ey[i] * y + ez[i] * z);
      const k = mmPorPx * (1 - c[2] / distancia);
      return [W / 2 + c[0] / k, H / 2 - c[1] / k];
    },
  };
}

/**
 * Mede o que a foto de frente não mostra. `marcas` são pixels da foto de perfil: canto do olho,
 * começo da orelha, ponto mais baixo do queixo e dobra do pescoço. As alturas dos três primeiros
 * já são conhecidas pela foto de frente, e delas saem a escala e a inclinação da cabeça.
 */
function medirPerfil(marcas, W, H, pontos) {
  const f = FOCAL * Math.max(W, H);
  const par = (i, j) => [(Math.abs(pontos[i][0]) + Math.abs(pontos[j][0])) / 2, (pontos[i][1] + pontos[j][1]) / 2];
  const refs = [par(33, 263), par(234, 454), [0, pontos[152][1]]]; // [lado, altura]
  let a, b, escala = Infinity;
  // Olho e orelha estão mais perto da câmera que o queixo e aparecem maiores do que são.
  const plano = (i, x) => [marcas[i][0] - W / 2, marcas[i][1] - H / 2].map((v) => v * (1 - x / (f * escala)));
  for (let volta = 0; volta < 12; volta++) {
    const [olho, orelha, queixo] = refs.map(([x], i) => plano(i, x));
    const [u1, v1, u2, v2] = [olho[0] - queixo[0], olho[1] - queixo[1], orelha[0] - queixo[0], orelha[1] - queixo[1]];
    const y1 = refs[0][1] - refs[2][1], y2 = refs[1][1] - refs[2][1], det = u1 * v2 - v1 * u2;
    a = (y1 * v2 - y2 * v1) / det; b = (u1 * y2 - u2 * y1) / det;
    escala = Math.hypot(a, b);
  }
  const orelha = plano(1, refs[1][0]), queixo = plano(2, 0), dobra = plano(3, 0);
  const frente = ([u, v]) => b * u - a * v;
  const lado = Math.sign(frente(queixo) - frente(orelha)); // olhando para a esquerda ou para a direita
  const altura = ([u, v]) => a * u + b * v;
  const pescoco = lado * (frente(queixo) - frente(dobra));
  return {
    profundidade: lado * (frente(queixo) - frente(orelha)),
    pescoco,
    distancia: f * escala,
    curva: (Math.atan2(pescoco, altura(queixo) - altura(dobra)) * 180) / Math.PI,
    paraPixel([x, y, z]) {
      const dy = (y - refs[2][1] + altura(queixo)) / escala ** 2, dz = (lado * z + frente(orelha)) / escala ** 2;
      const k = 1 - Math.abs(x) / (f * escala);
      return [W / 2 + (a * dy + b * dz) / k, H / 2 + (b * dy - a * dz) / k];
    },
  };
}

/** Ajusta o rosto às medidas reais do usuário. `voltar` desfaz o ajuste (para desenhar sobre a foto). */
function calibrar(rosto, { pupilas, largura, profundidade }) {
  const escala = pupilas / rosto.pupilas;
  const kx = largura / (rosto.largura * escala);
  const kz = profundidade / (rosto.profundidade * escala);
  // A correção de largura vale 100% nas orelhas e some no queixo, para não deformar a boca.
  const fator = (z) => 1 + (kx - 1) * Math.min(1, Math.max(0, 1 - z / rosto.profundidade));
  return {
    pontos: rosto.pontos.map(([x, y, z]) => [x * escala * fator(z), y * escala, z * escala * kz]),
    voltar([x, y, z]) {
      const z0 = z / (escala * kz);
      return [x / (escala * fator(z0)), y / escala, z0];
    },
  };
}

/** Superfície lisa da parte de baixo do rosto: raio r(ângulo, y) em volta do eixo da cabeça. */
function criarSuperficie(pontos) {
  const espelhado = (i, j) => { const a = pontos[i], b = pontos[j]; return [(a[0] - b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]; };
  let contorno = OVAL_ESQ.map((e, k) => espelhado(e, OVAL_DIR[k])).reverse(); // queixo → testa
  contorno[0][0] = contorno[contorno.length - 1][0] = 0;
  // São só 19 pontos: corta os cantos (Chaikin) para a peça não sair em gomos.
  for (let volta = 0; volta < 3; volta++)
    contorno = [contorno[0], ...contorno.slice(1).flatMap((q, k) => [mix(contorno[k], q, 0.25), mix(contorno[k], q, 0.75)]), contorno[contorno.length - 1]];
  const subnasal = pontos[2][1];

  // O nariz fica de fora: o anel passa por baixo dele. Cada ponto entra também espelhado,
  // o que cancela boa parte do erro de profundidade de uma foto só.
  const nuvem = [];
  for (const [x, y, z] of pontos.slice(0, 468)) {
    if (Math.abs(x) < 30 && y > subnasal) continue;
    const s = Math.atan2(x, z) * RAIO_REF, r = Math.hypot(x, z);
    nuvem.push([s, y, r], [-s, y, r]);
  }

  const alvo = nuvem.map((q) => q[2]);

  // Mínimos quadrados móveis (plano local com peso gaussiano).
  const SIGMA = 6;
  const interpolar = (s, y) => {
    let w0 = 0, ws = 0, wy = 0, wss = 1e-3, wsy = 0, wyy = 1e-3, b0 = 0, bs = 0, by = 0;
    for (const [ps, py, r] of nuvem) {
      const ds = ps - s, dy = py - y, d2 = ds * ds + dy * dy;
      if (d2 > 1600) continue; // peso desprezível
      const w = Math.exp(-d2 / (2 * SIGMA * SIGMA));
      w0 += w; ws += w * ds; wy += w * dy; wss += w * ds * ds; wsy += w * ds * dy; wyy += w * dy * dy;
      b0 += w * r; bs += w * r * ds; by += w * r * dy;
    }
    const c0 = wss * wyy - wsy * wsy, c1 = ws * wyy - wsy * wy, c2 = ws * wsy - wss * wy;
    return (b0 * c0 - bs * c1 + by * c2) / (w0 * c0 - ws * c1 + wy * c2);
  };

  // A média achata o que é saliente (ponta do queixo): soma de volta o que ela perdeu.
  for (let volta = 0; volta < 2; volta++) {
    const falta = nuvem.map(([s, y], i) => alvo[i] - interpolar(s, y));
    nuvem.forEach((q, i) => { q[2] += falta[i]; });
  }

  // Plano desenrolado [s, y, 0]: ângulo em mm e altura. Fora do rosto, mede ao longo da pele.
  const direita = contorno.map(([x, y, z]) => [Math.atan2(x, z) * RAIO_REF, y, 0]);
  // A borda de baixo da peça copia este contorno: alisa (≈ 8 mm) para a linha do pescoço não ondular.
  const alisarVolta = (volta) => {
    for (let k = 0; k < 36; k++) volta = volta.map((q, i) => mix(q, mix(volta.at(i - 1), volta[(i + 1) % volta.length], 0.5), 0.5));
    return volta;
  };
  const poligono = alisarVolta([...direita, ...direita.slice(1, -1).reverse().map(([s, y]) => [-s, y, 0])]);
  const borda = poligono.slice(0, direita.length);
  // Em cada ponto da borda: o raio e quanto a pele já está virando para dentro.
  const saida = alisarVolta(poligono.map(([s, y], i) => {
    const a = poligono[(i || poligono.length) - 1], b = poligono[(i + 1) % poligono.length];
    const [ns, ny] = unit([b[1] - a[1], a[0] - b[0], 0]), r = interpolar(s, y);
    return [r, Math.max(0, Math.atan((interpolar(s - 2 * ns, y - 2 * ny) - r) / 2))];
  }));
  const prender = (s, y) => {
    let dentro = false, melhor = Infinity, q = null;
    poligono.forEach((a, i) => {
      const j = (i + 1) % poligono.length, b = poligono[j];
      if (a[1] > y !== b[1] > y && s < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) dentro = !dentro;
      const ds = b[0] - a[0], dy = b[1] - a[1];
      const t = Math.min(1, Math.max(0, ((s - a[0]) * ds + (y - a[1]) * dy) / (ds * ds + dy * dy)));
      const es = s - a[0] - ds * t, ey = y - a[1] - dy * t, e2 = es * es + ey * ey;
      if (e2 < melhor) { melhor = e2; q = [es, ey, i, j, t]; }
    });
    if (dentro || melhor < 1e-9) return { s, y, r: interpolar(s, y), e: 0 };
    const [es, ey, i, j, t] = q, [r, inicio] = mix(saida[i], saida[j], t), e = Math.sqrt(melhor);
    return { s: s - es, y: y - ey, r, e, inicio, ds: es / e, dy: ey / e };
  };
  const PASSO = 1, sMax = 1.9 * RAIO_REF;
  const yMin = contorno[0][1] - 55, yMax = Math.max(pontos[234][1], pontos[454][1]) + 25;
  const colunas = Math.ceil((2 * sMax) / PASSO) | 1, linhas = Math.ceil((yMax - yMin) / PASSO);
  const plano = Array.from({ length: colunas * linhas }, (_, n) => [((n % colunas) - (colunas - 1) / 2) * PASSO, yMin + Math.floor(n / colunas) * PASSO, 0]);
  const celulas = plano.map(([s, y]) => prender(s, y));
  const ponto = (s, y, r) => [r * Math.sin(s / RAIO_REF), y, r * Math.cos(s / RAIO_REF)];
  // O que a foto de frente mostra de cada nó: embaixo da mandíbula, só a borda dela.
  const vistos = celulas.map(({ s, y, r }) => ponto(s, y, r));

  // Alisa a ondulação entre um ponto e outro da mandíbula (18 passadas ≈ gaussiana de 3 mm).
  const alisar = (v) => {
    for (let volta = 0; volta < 18; volta++)
      for (const [p, naBorda] of [[1, (n) => n % colunas % (colunas - 1) === 0], [colunas, (n) => n < colunas || n >= v.length - colunas]])
        v = v.map((r, n) => (naBorda(n) ? r : (v[n - p] + 2 * r + v[n + p]) / 4));
    return v;
  };

  // A câmera não vê embaixo do queixo: da borda em diante a pele vira em arco até `graus`
  // (0 = reto para baixo, 90 = reto para trás), segue assim e, no pescoço, volta a descer.
  // `pescoco` é a distância do queixo até ele, na horizontal.
  const ARCO_QUEIXO = 10, ARCO_PESCOCO = 12;
  let feita = {};
  const curvar = (graus, pescoco) => {
    if (feita.graus === graus && feita.pescoco === pescoco) return feita;
    const fim = (graus * Math.PI) / 180, queixo = saida[0][0];
    const virada = Math.max(0.2, (queixo - pescoco + ARCO_PESCOCO * (1 - Math.cos(fim))) / queixo);
    const [ss, ys, rs] = [0, 1, 2].map(() => new Float64Array(celulas.length));
    celulas.forEach(({ s, y, r, e, inicio, ds, dy }, n) => {
      if (e) {
        const limite = r * virada;
        let a = inicio, desce = 0;
        for (let resta = e; resta > 0; resta--) {
          const h = Math.min(1, resta), [meta, arco] = r > limite ? [fim, ARCO_QUEIXO] : [0, ARCO_PESCOCO];
          a += Math.max(-h / arco, Math.min(h / arco, meta - a));
          desce += Math.cos(a) * h; r -= Math.sin(a) * h;
        }
        s += ds * desce; y += dy * desce;
      }
      ss[n] = s; ys[n] = y; rs[n] = r;
    });
    const [sl, yl, rl] = [ss, ys, rs].map(alisar);
    const nos = Array.from(rl, (r, n) => ponto(sl[n], yl[n], r));
    const normais = nos.map((_, n) => {
      const i = n % colunas, j = Math.floor(n / colunas);
      const du = sub(nos[i + 1 < colunas ? n + 1 : n], nos[i ? n - 1 : n]);
      const dv = sub(nos[j + 1 < linhas ? n + colunas : n], nos[j ? n - colunas : n]);
      return unit(cross(du, dv));
    });
    return (feita = { graus, pescoco, nos, normais });
  };

  return {
    curvar, vistos, plano, borda, colunas, linhas, subnasal,
    labio: {
      meia: dist(pontos[61], pontos[291]) / 2,
      topo: Math.max(pontos[0][1], pontos[37][1], pontos[267][1]),
      base: pontos[17][1],
    },
  };
}

const AJUSTES_PADRAO = {
  folgaLateral: 6.5, folgaVertical: 1.5, anel: 7, faixa: 16,
  descida: 30, curva: 70, pescoco: 40, orelha: 40, folgaPele: 1,
};

// Distância aproximada até uma elipse (negativa por dentro).
function elipse(x, y, a, b) {
  const k0 = Math.hypot(x / a, y / b), k1 = Math.hypot(x / (a * a), y / (b * b));
  return k1 < 1e-9 ? -Math.min(a, b) : (k0 * (k0 - 1)) / k1;
}

/** Gera a malha fechada do molde sobre a superfície do rosto. */
function criarMolde(sup, ajustes) {
  const p = { ...AJUSTES_PADRAO, ...ajustes };
  const { vistos, plano, borda, colunas, linhas, labio } = sup;
  const { nos, normais } = sup.curvar(p.curva, p.pescoco);

  const cy = (labio.topo + labio.base) / 2;
  const a = labio.meia + p.folgaLateral, b = (labio.topo - labio.base) / 2 + p.folgaVertical;
  const boca = [0, cy, 0];
  const tetoAnel = Math.max(sup.subnasal - 1, cy + b + 3); // não encosta no nariz, nem some

  // Linha da mandíbula, do queixo até a altura escolhida junto à orelha.
  const linha = [borda[0]];
  for (let k = 1; k < borda.length; k++) {
    const ant = linha[linha.length - 1], fim = cy + p.orelha;
    if (borda[k][1] >= fim) { linha.push(mix(ant, borda[k], (fim - ant[1]) / (borda[k][1] - ant[1]))); break; }
    linha.push(borda[k]);
  }
  const trechos = linha.slice(1).map((q, k) => dist(q, linha[k]));
  const total = trechos.reduce((s, v) => s + v, 0);
  // Eixo da faixa: cheia no queixo, afinando até a ponta na orelha. A parte de baixo some antes,
  // porque ao lado da mandíbula o pescoço está logo ali.
  const eixo = [];
  let andado = 0;
  linha.slice(1).forEach((q, k) => {
    const n = Math.ceil(trechos[k] / 3);
    for (let i = k ? 1 : 0; i <= n; i++) {
      const base = mix(linha[k], q, i / n);
      const feito = (andado + (trechos[k] * i) / n) / total;
      const acima = 3 + (p.faixa - 3) * Math.sin((Math.min(1, (total * (1 - feito)) / 60) * Math.PI) / 2);
      const abaixo = p.descida * Math.cos((feito * Math.PI) / 2) ** 2;
      const rumo = unit(sub(boca, base));
      eixo.push({ c: base.map((v, d) => v + (rumo[d] * (acima - abaixo)) / 2), meia: (acima + abaixo) / 2 });
    }
    andado += trechos[k];
  });
  const alturaEixo = (s) => {
    const k = eixo.findIndex((e) => e.c[0] >= s);
    if (k < 1) return eixo[k < 0 ? eixo.length - 1 : 0].c[1];
    const A = eixo[k - 1].c, B = eixo[k].c;
    return A[1] + ((B[1] - A[1]) * (s - A[0])) / (B[0] - A[0] || 1);
  };

  const segmentos = eixo.slice(1).map((B, k) => {
    const { c, meia } = eixo[k], d = sub(B.c, c);
    return { c, meia, d, dd: dot(d, d) || 1, cresce: B.meia - meia };
  });

  // Campo de distância: negativo onde há molde.
  const campo = nos.map(([x0, y], n) => {
    const s = Math.abs(plano[n][0]), v = plano[n][1];
    const x = Math.max(Math.abs(x0), 0.75 * s); // o que entra sob a mandíbula não conta como perto da boca
    let faixa = Infinity;
    for (const { c, meia, d, dd, cresce } of segmentos) {
      const es = s - c[0], ev = v - c[1];
      const t = Math.min(1, Math.max(0, (es * d[0] + ev * d[1]) / dd));
      const ps = es - d[0] * t, pv = ev - d[1] * t;
      faixa = Math.min(faixa, Math.sqrt(ps * ps + pv * pv) - meia - cresce * t);
    }
    const anel = Math.max(elipse(x, y - cy, a + p.anel, b + p.anel), y - tetoAnel);
    const placa = Math.max(x - a - p.anel, v - cy, alturaEixo(s) - v);
    const frente = Math.min(anel, placa);
    const h = Math.max(4 - Math.abs(frente - faixa), 0) / 4; // canto interno arredondado: não trinca
    return Math.max(Math.min(frente, faixa) - h * h, -elipse(x, y - cy, a, b));
  });

  // Recorta a grade de triângulos na borda do molde.
  const pele = [], naFoto = [], fora = [], cache = new Map(), faces = [];
  const vertice = (m, n) => {
    const chave = m < n ? m * nos.length + n : n * nos.length + m;
    if (!cache.has(chave)) {
      // Longe dos nós: evita triângulos que virariam pontos repetidos no STL.
      const t = m === n ? 0 : Math.min(0.95, Math.max(0.05, campo[m] / (campo[m] - campo[n])));
      cache.set(chave, pele.push(mix(nos[m], nos[n], t)) - 1);
      naFoto.push(mix(vistos[m], vistos[n], t));
      fora.push(unit(mix(normais[m], normais[n], t)));
    }
    return cache.get(chave);
  };
  const recortar = (tri) => {
    const pol = [];
    tri.forEach((m, i) => {
      const n = tri[(i + 1) % 3];
      if (campo[m] < 0) pol.push(vertice(m, m));
      if (campo[m] < 0 !== campo[n] < 0) pol.push(vertice(m, n));
    });
    for (let i = 2; i < pol.length; i++) faces.push([pol[0], pol[i - 1], pol[i]]);
  };
  for (let j = 0; j + 1 < linhas; j++)
    for (let i = 0; i + 1 < colunas; i++) {
      const n = j * colunas + i;
      recortar([n, n + 1, n + colunas + 1]);
      recortar([n, n + colunas + 1, n + colunas]);
    }

  // Dá espessura: uma cópia encostada na pele, outra para fora, costuradas pela borda.
  const arestas = new Set();
  const N = pele.length;
  for (const [i, j, k] of faces) arestas.add(i * N + j).add(j * N + k).add(k * N + i);
  const posicoes = new Float32Array(N * 6);
  pele.forEach((v, i) => {
    const n = fora[i];
    for (let d = 0; d < 3; d++) {
      posicoes[i * 3 + d] = v[d] + n[d] * p.folgaPele;
      posicoes[(N + i) * 3 + d] = v[d] + n[d] * (p.folgaPele + ESPESSURA);
    }
  });
  const indices = [], seguinte = new Map();
  for (const [i, j, k] of faces) indices.push(i, k, j, N + i, N + j, N + k);
  for (const e of arestas) {
    const i = Math.floor(e / N), j = e % N;
    if (arestas.has(j * N + i)) continue;
    indices.push(i, j, N + j, i, N + j, N + i);
    seguinte.set(i, j);
  }

  // Contornos fechados: o maior é a linha de corte, o outro é a boca.
  const contornos = [];
  while (seguinte.size) {
    const volta = [];
    for (let i = seguinte.keys().next().value; seguinte.has(i);) {
      volta.push(i);
      const prox = seguinte.get(i);
      seguinte.delete(i);
      i = prox;
    }
    contornos.push(volta);
  }
  contornos.sort((u, v) => v.length - u.length);

  const lerContornos = (pontos) => contornos.map((volta) => volta.map((i) => pontos[i]));
  // Do anel até a borda de baixo, no meio do rosto: é o que aparece na foto de perfil.
  const meio = nos.filter((_, n) => plano[n][0] === 0 && plano[n][1] < cy && campo[n] < 0);
  return { posicoes, indices, meio, contornos: lerContornos(pele), contornosFoto: lerContornos(naFoto) };
}

if (typeof module !== 'undefined') module.exports = { medirRosto, medirPerfil, calibrar, criarSuperficie, criarMolde, AJUSTES_PADRAO, OVAL_ESQ, OVAL_DIR };
