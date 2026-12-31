// node --test    (rosto-referencia.obj: canonical_face_model do MediaPipe, Apache 2.0)
const test = require('node:test');
const assert = require('node:assert');
const { readFileSync } = require('node:fs');
const { medirRosto, medirPerfil, calibrar, criarSuperficie, criarMolde } = require('./molde.js');

// Rosto de referência em mm, já com as íris (468–477) que o arquivo não traz.
const rosto = readFileSync(`${__dirname}/rosto-referencia.obj`, 'utf8').split('\n')
  .filter((l) => l.startsWith('v ')).map((l) => l.trim().split(/\s+/).slice(1).map((v) => v * 10));
for (const x of [-31.5, 31.5])
  rosto.push([x, 26, 38], [x + 5.85, 26, 38], [x, 31.85, 38], [x - 5.85, 26, 38], [x, 20.15, 38]);
const naOrelha = rosto.map(([x, y, z]) => [x, y, z - rosto[234][2]]);

// Câmera em perspectiva olhando o rosto, com a saída no formato do MediaPipe.
function fotografar(pontos, { W, H, distancia, giro, focal = 0.72, erroZ = 0 }) {
  const f = focal * Math.max(W, H), g = (giro * Math.PI) / 180;
  const cam = pontos.map(([x, y, z]) => [x * Math.cos(g) + z * Math.sin(g), y, z * Math.cos(g) - x * Math.sin(g)]);
  const zIris = (cam[468][2] + cam[473][2]) / 2;
  return cam.map(([x, y, z]) => {
    const prof = distancia - (z - zIris);
    return { x: 0.5 + (x * f) / prof / W, y: 0.5 - (y * f) / prof / H, z: (-(z - zIris + erroZ * x) * f) / distancia / W };
  });
}

function conferirSolido({ posicoes, indices }) {
  const arestas = new Map();
  let volume = 0;
  const v = (i) => posicoes.subarray(i * 3, i * 3 + 3);
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = indices.slice(t, t + 3);
    for (const [i, j] of [[a, b], [b, c], [c, a]]) {
      const k = `${i},${j}`;
      assert(!arestas.has(k), `aresta repetida ${k}`);
      arestas.set(k, true);
    }
    const [p, q, r] = [v(a), v(b), v(c)];
    volume += (p[0] * (q[1] * r[2] - q[2] * r[1]) - p[1] * (q[0] * r[2] - q[2] * r[0]) + p[2] * (q[0] * r[1] - q[1] * r[0])) / 6;
  }
  for (const k of arestas.keys()) assert(arestas.has(k.split(',').reverse().join(',')), `aresta aberta ${k}`);
  assert(posicoes.every(Number.isFinite));
  // Uma peça só com um furo (a boca) tem característica de Euler 0.
  assert.strictEqual(posicoes.length / 3 - arestas.size / 2 + indices.length / 3, 0);
  assert(volume > 0, 'malha do avesso');
  return volume;
}

test('molde é um sólido fechado, de uma peça só, nos extremos dos ajustes', () => {
  const sup = criarSuperficie(naOrelha);
  const casos = [
    {}, // padrão
    { folgaLateral: 0, folgaVertical: 0, anel: 4, faixa: 8, descida: 5, curva: 0, orelha: 10, folgaPele: 0 },
    { folgaLateral: 12, folgaVertical: 8, anel: 14, faixa: 30, descida: 45, curva: 85, orelha: 60, folgaPele: 6 },
    { faixa: 8, descida: 45, curva: 85, orelha: 60 },
    { faixa: 30, descida: 5, orelha: 10, anel: 4 },
    { descida: 45, curva: 100, pescoco: 20 },
    { descida: 45, curva: 40, pescoco: 70 },
  ];
  for (const c of casos) {
    const m = criarMolde(sup, c);
    assert.strictEqual(m.contornos.length, 2, JSON.stringify(c));
    conferirSolido(m);
  }
});

test('a parede tem sempre 2 mm', () => {
  const { posicoes } = criarMolde(criarSuperficie(naOrelha), { espessura: 3 });
  const n = posicoes.length / 2;
  for (let i = 0; i < n; i += 3) {
    const e = Math.hypot(...[0, 1, 2].map((d) => posicoes[n + i + d] - posicoes[i + d]));
    assert(Math.abs(e - 2) < 1e-3);
  }
});

test('a parte de baixo dobra para trás, por baixo do queixo', () => {
  const sup = criarSuperficie(naOrelha), queixo = naOrelha[152];
  // Borda de baixo no meio do rosto, na face encostada na pele.
  const fundo = (ajustes) => {
    const m = criarMolde(sup, { folgaPele: 0, ...ajustes });
    const meio = m.contornos[0].filter(([x, y]) => Math.abs(x) < 1 && y < queixo[1] + 5);
    assert(meio.length);
    return meio.reduce((a, b) => (a[1] < b[1] ? a : b));
  };
  const [, y, z] = fundo({ descida: 22 }), recuo = queixo[2] - z, queda = queixo[1] - y;
  assert(recuo > 14 && recuo < 22, `recuo ${recuo}`);
  assert(queda > 3 && queda < 14, `queda ${queda}`);
  assert(fundo({ descida: 35 })[2] < z - 8, 'descer mais precisa ir mais para trás');
  assert(queixo[2] - fundo({ curva: 0 })[2] < 8, 'curva 0 é reto para baixo');
});

test('a casca não dobra sobre si mesma na curva', () => {
  const sup = criarSuperficie(naOrelha);
  for (const c of [{}, { descida: 45, curva: 100, folgaPele: 6 }, { descida: 45, pescoco: 20, folgaPele: 6 }]) {
    const { posicoes, indices } = criarMolde(sup, c), n = posicoes.length / 6;
    const normal = (i, j, k) => {
      const v = (q) => posicoes.subarray(q * 3, q * 3 + 3), [a, b, d] = [v(i), v(j), v(k)];
      const u = [0, 1, 2].map((e) => b[e] - a[e]), w = [0, 1, 2].map((e) => d[e] - a[e]);
      return [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    };
    let virada = 0; // mm²
    for (let t = 0; t < indices.length; t += 3) {
      const f = indices.slice(t, t + 3);
      if (!f.every((i) => i >= n)) continue; // só a face de fora; a de dentro é a mesma menos n
      const fora = normal(...f), dentro = normal(...f.map((i) => i - n));
      if (fora[0] * dentro[0] + fora[1] * dentro[1] + fora[2] * dentro[2] <= 0) virada += Math.hypot(...fora) / 2;
    }
    assert(virada < 0.5, `${virada.toFixed(2)} mm² do avesso em ${JSON.stringify(c)}`);
  }
});

// Foto de perfil do rosto de referência: câmera ao lado, cabeça inclinada, olhando para um dos lados.
function fotografarPerfil(pontos, { W, H, distancia, inclinacao, lado, erroGiro = 0 }) {
  const f = 0.72 * Math.max(W, H), t = (inclinacao * Math.PI) / 180, g = (erroGiro * Math.PI) / 180;
  return pontos.map(([x0, y, z0]) => {
    const x = x0 * Math.cos(g) - z0 * Math.sin(g), z = z0 * Math.cos(g) + x0 * Math.sin(g);
    const k = f / (distancia - x), u = lado * (z - 30), v = -(y + 20);
    return [W / 2 + (u * Math.cos(t) - v * Math.sin(t)) * k, H / 2 + (u * Math.sin(t) + v * Math.cos(t)) * k];
  });
}
// Olho, orelha e queixo do rosto, mais uma dobra do pescoço 36 mm atrás e 11 mm abaixo do queixo.
const queixoRef = naOrelha[152], dobraRef = [0, queixoRef[1] - 11, queixoRef[2] - 36];
const pontosPerfil = [naOrelha[263], naOrelha[454], queixoRef, dobraRef];

test('foto de perfil mede pescoço, inclinação e profundidade', () => {
  for (const lado of [1, -1]) for (const inclinacao of [-15, 0, 12]) for (const [W, H] of [[1280, 720], [1080, 1920]]) {
    const marcas = fotografarPerfil(pontosPerfil, { W, H, distancia: 600, inclinacao, lado });
    const m = medirPerfil(marcas, W, H, naOrelha);
    assert(Math.abs(m.profundidade - 67) < 1, `profundidade ${m.profundidade}`);
    assert(Math.abs(m.pescoco - 36) < 0.5, `pescoço ${m.pescoco}`);
    assert(Math.abs(m.distancia - 600) < 15, `distância ${m.distancia}`);
    assert(Math.abs(m.curva - 73) < 1, `inclinação ${m.curva}`);
    pontosPerfil.forEach((p, i) => {
      const [u, v] = m.paraPixel(p);
      assert(Math.hypot(u - marcas[i][0], v - marcas[i][1]) < 3, `marca ${i}`);
    });
  }
});

test('rosto não totalmente de lado quase não muda a medida embaixo do queixo', () => {
  for (const erroGiro of [-10, 10]) {
    const m = medirPerfil(fotografarPerfil(pontosPerfil, { W: 1080, H: 1920, distancia: 600, inclinacao: 0, lado: 1, erroGiro }), 1080, 1920, naOrelha);
    assert(Math.abs(m.pescoco - 36) < 2.5, `pescoço ${m.pescoco}`);
    assert(Math.abs(m.curva - 73) < 4, `inclinação ${m.curva}`);
  }
});

test('a peça passa rente à dobra do pescoço medida', () => {
  const sup = criarSuperficie(naOrelha);
  for (const [recuo, queda] of [[30, 6], [36, 11], [40, 16]]) {
    const curva = (Math.atan2(recuo, queda) * 180) / Math.PI;
    const { meio } = criarMolde(sup, { descida: 45, curva, pescoco: recuo });
    const perto = Math.min(...meio.map(([, y, z]) => Math.hypot(y - queixoRef[1] + queda, z - queixoRef[2] + recuo)));
    assert(perto < 5, `${perto.toFixed(1)} mm da dobra em ${recuo}/${queda}`); // a dobra é arredondada
    assert(Math.min(...meio.map(([, , z]) => z)) > queixoRef[2] - recuo - 3, 'entrou no pescoço');
  }
});

test('a pele não atravessa o molde', () => {
  const { curvar, plano, borda, colunas, subnasal } = criarSuperficie(naOrelha), { nos } = curvar(70, 40);
  // Raio da superfície na direção do ponto, interpolado na grade de 1 mm.
  const raio = ([x, y, z]) => {
    const u = Math.atan2(x, z) * 70 - plano[0][0], v = y - plano[0][1], i = Math.floor(u), n = Math.floor(v) * colunas + i;
    const r = (k) => Math.hypot(nos[k][0], nos[k][2]), fu = u - i, fv = v % 1;
    return (r(n) * (1 - fu) + r(n + 1) * fu) * (1 - fv) + (r(n + colunas) * (1 - fu) + r(n + colunas + 1) * fu) * fv;
  };
  // Fora dos lábios (ficam na abertura) e do nariz (fica acima do anel).
  const fora = naOrelha.slice(0, 468).filter(([x, y]) => y < subnasal && y > borda[0][1] && Math.hypot(x / 32, (y + 44) / 14) > 1);
  assert(fora.length > 60);
  for (const p of fora) {
    const sobra = Math.hypot(p[0], p[2]) - raio(p);
    assert(sobra < 1, `ponto ${p.map(Math.round)} passa ${sobra.toFixed(2)} mm`);
  }
});

test('foto → milímetros desfaz perspectiva e giro', () => {
  for (const [W, H] of [[1280, 720], [1080, 1920]]) {
    const r = medirRosto(fotografar(rosto, { W, H, distancia: 450, giro: 6 }), W, H);
    assert(Math.abs(r.largura - 153.2) < 1, `largura ${r.largura}`);
    assert(Math.abs(r.profundidade - 67) < 2, `profundidade ${r.profundidade}`);
    assert(Math.abs(r.distancia - 450) < 5, `distância ${r.distancia}`);
    assert(Math.abs(Math.abs(r.giro) - 6) < 0.5, `giro ${r.giro}`);
    // Desenhar sobre a foto precisa cair no mesmo pixel de onde o ponto veio, mesmo calibrado.
    const c = calibrar(r, { pupilas: 66, largura: 150, profundidade: 75 });
    assert(Math.abs(c.pontos[454][0] - c.pontos[234][0] - 150) < 0.5);
    assert(Math.abs(c.pontos[152][2] - 75) < 1e-6);
    const m = fotografar(rosto, { W, H, distancia: 450, giro: 6 });
    for (const i of [61, 152, 234, 454]) {
      const [u, v] = r.paraPixel(c.voltar(c.pontos[i]));
      assert(Math.hypot(u - m[i].x * W, v - m[i].y * H) < 0.5);
    }
  }
});

test('erro de profundidade entre os lados não entorta o rosto', () => {
  const [W, H] = [1280, 720], m = fotografar(rosto, { W, H, distancia: 500, giro: 4, erroZ: 0.1 });
  const r = medirRosto(m, W, H);
  for (const i of [152, 17, 2]) assert(Math.abs(r.pontos[i][0]) < 1, `ponto ${i}: x = ${r.pontos[i][0]}`);
  assert(Math.abs(r.pontos[288][0] + r.pontos[58][0]) < 2);
  assert(Math.abs(Math.abs(r.giro) - 4) < 1, `giro ${r.giro}`);
  const [u, v] = r.paraPixel(r.pontos[152]);
  assert(Math.hypot(u - m[152].x * W, v - m[152].y * H) < 0.5);
});

test('campo de visão diferente do suposto erra pouco', () => {
  const r = medirRosto(fotografar(rosto, { W: 1280, H: 720, distancia: 500, giro: 0, focal: 0.95 }), 1280, 720);
  assert(Math.abs(r.largura - 153.2) < 9, `largura ${r.largura}`);
});
