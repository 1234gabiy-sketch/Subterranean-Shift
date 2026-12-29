# Subterranean Shift

Jogo 3D de terror na primeira pessoa, passado no Complexo Geológico Sub-Zero. Construído com Three.js, Cannon-es e Vite; o monstro, o cenário e o dispositivo têm modelos procedurais para o jogo arrancar sem assets externos.

## Executar localmente

```bash
npm install
npm run dev
```

Abre o endereço indicado pelo Vite. Para compilar: `npm run build`.

## Controlos

- WASD: mover; Shift: correr; Ctrl/C: agachar.
- E: interagir; F: lanterna; Q ou clique esquerdo: emissor sísmico.
- Pulso rápido: ecolocalização durante 3 segundos.
- Segurar e soltar: atordoamento de curto alcance durante 4 segundos.
- O emissor aquece; a sobrecarga bloqueia-o por 8 segundos e atrai a criatura.

## Tripo3D opcional

Cria `.env` a partir de `.env.example` e define `TRIPO_API_KEY`. Depois executa `npm run assets:generate`. Sem chave, o jogo usa os modelos procedurais e continua jogável.

## Render

O Blueprint `render.yaml` compila a raiz do projeto com `npm install && npm run build` e publica `dist`. Liga o repositório ao Render através de **New → Blueprint**.

O jogo é um site estático; não precisa de servidor Node em produção.
