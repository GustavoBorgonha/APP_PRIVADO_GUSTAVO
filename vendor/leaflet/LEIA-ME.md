# Leaflet 1.9.4 (cópia fixa)

Cópia de `leaflet.js`, `leaflet.css`, `images/` e `LICENSE` do pacote npm `leaflet@1.9.4` (os mesmos de
`https://unpkg.com/leaflet@1.9.4/dist/`), sem mudanças. Licença BSD-2-Clause.

Usado só no mapa da tela "Cidades de SC" (`cidades.js`). Fica dentro do app para o site não depender do unpkg: a CSP
(`_headers`) só deixa rodar script do próprio site e do Google (login). O `cidades.js` continua conferindo o SRI.

Conferência (SHA-256):

```
db49d009c841f5ca34a888c96511ae936fd9f5533e90d8b2c4d57596f4e5641a  leaflet.js
a7837102824184820dfa198d1ebcd109ff6d0ff9a2672a074b9a1b4d147d04c6  leaflet.css
```

Para atualizar: `npm pack leaflet@<versão>`, copie os arquivos de `dist/`, atualize os números acima, o SRI em
`cidades.js` e a versão do `CACHE` no `sw.js`.
