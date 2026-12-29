# Subterranean Shift

Projeto completo do jogo 3D de terror na primeira pessoa. O código-fonte está no arquivo `Subterranean-Shift-source.zip` na raiz deste repositório.

## Executar localmente

```bash
unzip -o Subterranean-Shift-source.zip -d .
npm install
npm run dev
```

Abre o endereço local mostrado pelo Vite. Controlos: WASD, Shift, Ctrl/C, E, F e Q/clique esquerdo.

## Tripo3D opcional

Cria um ficheiro `.env` a partir de `.env.example` e define `TRIPO_API_KEY`. Depois executa:

```bash
npm run assets:generate
```

Sem chave, o jogo usa modelos procedurais e não depende da API.

## Render

O Blueprint `render.yaml` extrai o ZIP, instala dependências, executa o build Vite e publica `dist`. Liga este repositório ao Render através de **New → Blueprint**.

O build gera um site estático; não é necessário servidor Node em produção.
