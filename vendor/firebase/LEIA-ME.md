# Firebase 10.12.2 (cópia fixa)

Cópia dos arquivos `firebase-app.js`, `firebase-auth.js` e `firebase-firestore.js` do pacote npm
`firebase@10.12.2` (os mesmos de `https://www.gstatic.com/firebasejs/10.12.2/`). Licença Apache-2.0 (Google).

Ficam dentro do app para que ninguém troque o código no caminho (antes eram baixados do gstatic sem conferência).
Únicas mudanças: o `import` de `firebase-app.js` aponta para `./firebase-app.js` e a linha do sourceMappingURL saiu.

Conferência (SHA-256):

```
4e59841966bc949547d071d1044be74afe97ed86784cdd9025eeb770fffb917c  firebase-app.js
ef09c3d2feba7109ee5985ada15a3bd4e04493be3e36d71a7abf781e5bf26c29  firebase-auth.js
52b1a3073bdf99e6115ef86aeb2ef787751f1f40a6d5bd0ee456abcaef71a1a3  firebase-firestore.js
```

Para atualizar: `npm pack firebase@<versão>`, copie os 3 arquivos com as mesmas mudanças, atualize os
números acima e a versão do `CACHE` no `sw.js`.
