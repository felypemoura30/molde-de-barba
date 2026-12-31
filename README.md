# Molde de barba

Gera, a partir de uma foto do rosto, um molde de barba sob medida para imprimir em 3D.

**Usar agora:** https://felypemoura30.github.io/molde-de-barba/

1. Tire ou envie uma foto de frente, a uns 50 cm e sem zoom.
2. Escolha **De perfil**, envie uma foto de lado e marque os quatro pontos pedidos.
3. Ajuste até a linha vermelha seguir a barba que você quer manter e confira as medidas com uma régua.
4. Baixe o STL, em milímetros, e fatie com suportes. Lixe as bordas antes de encostar na pele.

As fotos são processadas no navegador e não são enviadas para nenhum servidor. O app baixa o
three.js, o MediaPipe e as fontes da internet.

O encaixe ainda não foi validado com peças impressas: faça um rascunho antes da peça final.

## Desenvolvimento

Não há build. Abra `index.html` no navegador; a geometria está em `molde.js`.

```
node --test
```

`rosto-referencia.obj`, usado só nos testes, é o `canonical_face_model.obj` do
[MediaPipe](https://github.com/google-ai-edge/mediapipe), sob a
[licença Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0).
