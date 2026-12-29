# Subterranean Shift

Jogo cooperativo 3D de terror na primeira pessoa, passado no Complexo Geológico Sub-Zero. Three.js + Cannon-es + WebSockets, com suporte a computador e telemóvel.

## Executar localmente

Terminal 1 (servidor multiplayer):
```bash
cd server
npm install
npm test
npm start
```

Terminal 2 (cliente):
```bash
npm install
npm test
npm run dev
```

O cliente local liga por defeito a `ws://localhost:3001`. O servidor oferece salas públicas/privadas, códigos de convite, limite de 4 operadores, prontidão e sincronização de posições/monstro.

## Controlos

Computador: WASD, Shift, Ctrl/C, E, F, Q ou clique esquerdo.
Telemóvel: joystick virtual, botões de correr, agachar, usar, lanterna e eco; arrastar a zona livre do ecrã para olhar.

## Avatares

Todos os operadores têm capacetes opacos e lisos, sem olhos, nariz, boca, visor ou marcas faciais. É possível escolher cores e fatos.

## Tripo3D opcional

Cria `.env` a partir de `.env.example` e define `TRIPO_API_KEY`; executa `npm run assets:generate`. Sem chave, permanecem os modelos procedurais.

## Render

O Blueprint cria um servidor Node/WebSocket e um Static Site. O cliente liga ao domínio WebSocket do servidor; o build executa os cinco testes de sala antes de gerar `dist`.
