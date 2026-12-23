# O adversário do computador

O computador joga com os vermelhos. Decide depois de carregares em **Go** e vê apenas as posições atuais, **nunca os teus planos**.

## Regras do bot "casas"

### Sem bola, "casa pequena"

1. Só o jogador mais próximo vai à bola, e tenta ficar do lado da sua baliza.
2. O segundo fica na sobra, entre a bola e a baliza.
3. Os outros dois guardam cada um a sua zona. Se um adversário sem bola entrar nela, marcam-no de perto, do lado da baliza.
4. Um adversário muito atrás da bola fica solto, para a equipa não se abrir.
5. Quem não vai à bola fica afastado dela e não a cruza pelo caminho.

### Com bola, "casa grande"

1. Um jogador em cada ala e um terceiro à frente ou atrás, para dar apoio.
2. Quem não tem bola procura um espaço vazio perto do seu lugar, onde possa receber.
3. Quem tem a bola remata se estiver perto da baliza (um pouco menos de meio campo) e ninguém lhe tapar logo o caminho.
4. Senão, passa a um colega livre mais adiantado.
5. Sob pressão, também passa para o lado ou para trás.
6. Sem passe, avança com a bola para o espaço livre.

### Reposições

- **Pontapé de saída:** passa ao colega mais próximo.
- **Lançamento lateral:** passa a um colega livre; se não houver, a bola entra a direito.

### Guarda-redes

1. Acompanha a bola na linha e só sai se ela estiver perto e ele for o mais próximo. Nesse caso, mais ninguém vai à bola.
2. Com bola, passa a um colega livre ou alivia para a frente. Os colegas abrem: dois atrás, nas alas, e dois mais à frente.

## Onde está no código

| Ficheiro | O que tem |
|---|---|
| `casas.js` | O bot "casas": os valores (distâncias) e que regras usa em cada cenário |
| `attack.js` | Regras com bola |
| `defend.js` | Regras sem bola e do guarda-redes |
| `tools.js` | Ajudas para ler o campo (espaço livre, linhas de passe) |
| `registry.js` | A lista dos bots e qual está a jogar |

## Como mudar

**Mudar um valor** (por exemplo, rematar de mais perto): `settings` em `casas.js`.

**Nova regra:** uma função que recebe a jogada (`turn`: `owner`, `ours`, `keeper`, `field`, `settings`) e marca planos com `setPlayerPlan` ou `setBallPlan`. Depois junta-se à lista `rules` de um cenário. Uma regra para quem tem a bola devolve `true` quando decide, e entra em `onBall(...)`, por ordem de preferência.

**Novo cenário:** mais um `{ name, when, rules }` em `scenarios`. Joga-se o primeiro cujo `when` for verdadeiro, por isso os casos especiais ficam antes de `attacking`.

**Outro tipo de bot:** um ficheiro novo, carregado em `../index.html` depois de `casas.js`. Pode ser uma variante do "casas":

```js
F.bots.add('remates', F.bots.variant('casas', { settings: { shootFrom: 450 } }));
```

ou um bot completamente diferente:

```js
F.bots.add('meu', { plan() { /* marca os planos dos vermelhos */ } });
```

Para o experimentar, abre o jogo com `?bot=remates` no endereço. Para passar a ser o normal, muda `DEFAULT` em `registry.js`.

Se mudares uma regra, atualiza também este documento.
