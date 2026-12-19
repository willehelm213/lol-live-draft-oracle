/**
 * Teste de regressao de derivePassiveOnHit (v4.1.15). Uso: node teste_passivas.js   (na pasta do Oracle, ao lado de js/)
 * Textos reais da API (pt_br) + nomes dos calculos de passiva sem destino. Sai com codigo 1 se algum caso falhar.
 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const file = path.join(__dirname, 'js', '01_estado_e_dados.js');
const ctx = vm.createContext({ console, setTimeout });
try { vm.runInContext(fs.readFileSync(file, 'utf8') + '\n;globalThis.__d = derivePassiveOnHit;', ctx); } catch (e) { /* o arquivo toca DOM; a funcao ja esta declarada */ }
if (!ctx.__d) { console.log('derivePassiveOnHit nao encontrada em ' + file); process.exit(1); }

// [campeao, texto, calculos livres, esperado ({mode, calcKey, cap}) ou null]
const CASOS = [
  ['Ekko',    'Cada terceiro ataque ou habilidade de dano no mesmo alvo causa Dano Mágico adicional e concede a Ekko um impulso de velocidade se o alvo for um Campeão.', ['BonusMS', 'ThreeHitDamage', 'SpeedDuration'], { mode: 'every', calcKey: 'ThreeHitDamage', cap: 3 }],
  ['Diana',   'Cada terceiro Ataque atinge os inimigos próximos, causando Dano Mágico adicional. Depois de conjurar uma Habilidade, Diana recebe Velocidade de Ataque por 5s.', ['CleaveDamage', 'BonusAS', 'EmpoweredAS'], { mode: 'every', calcKey: 'CleaveDamage', cap: 3 }],
  ['Irelia',  'Quando Irelia acerta inimigos com suas habilidades, ela ganha acúmulo de Velocidade de Ataque adicional. Ao atingir o máximo de acúmulos, Irelia também ganha dano adicional ao contato.', ['SingleStackAS', 'OnHitBonus'], { mode: 'always', calcKey: 'OnHitBonus', cap: 0 }],
  ['Nautilus', 'O primeiro Ataque de Nautilus a um alvo causa Dano Físico aumentado e Enraíza-o brevemente.', ['BonusDamage'], { mode: 'cooldown', calcKey: 'BonusDamage', cap: 0 }],
  ['Quinn',   'Valor, a águia demaciana de Quinn, periodicamente marca inimigos com Rapina. O primeiro Ataque básico de Quinn contra alvos marcados com Rapina causará Dano Físico adicional.', ['BonusDamage'], { mode: 'cooldown', calcKey: 'BonusDamage', cap: 0 }],
  ['Qiyana',  'O primeiro ataque básico ou habilidade de Qiyana contra cada inimigo causa dano adicional.', ['FinalDamage'], { mode: 'cooldown', calcKey: 'FinalDamage', cap: 0 }],
  // v4.1.15: textos reais do raio-X (--kit Sona Locke Warwick)
  ['Warwick', 'Os ataques básicos de Warwick causam Dano Mágico adicional. Se ele estiver com menos de 50% de Vida, cura a si mesmo com a mesma quantia. Se ele estiver com menos de 25% de Vida, a cura é triplicada.', ['OnHitDamage'], { mode: 'always', calcKey: 'OnHitDamage', cap: 0 }],
  ['Locke',   'Os Ataques de Locke causam Dano Mágico adicional ao contato, aumentado com base na Vida perdida do inimigo.', ['MinOnHitDamage', 'MaxOnHitDamage'], { mode: 'always', calcKey: 'MinOnHitDamage', cap: 0 }],
  // v4.1.14: "periodicamente" esta em outra frase (almas aprisionadas); o dano do Canhao Relicario vale em todo ataque. Texto truncado no ponto que o raio-X mostra.
  ['Senna',   'Quando unidades são abatidas perto de Senna, suas almas são periodicamente aprisionadas na Névoa Negra. Senna pode atacar essas almas para libertá-las, absorvendo a Névoa que as aprisiona na morte. A Névoa é o combustível do poder de seu Canhão Relicário, alimentando-o com Dano de Ataque, Alcance de Ataque e Chance de Acerto Crítico. Ataques do Canhão Relicário de Senna demoram mais para disparar, causam dano adicional.', ['BonusOnHitDamage', 'MSSteal', 'BonusCurentHealthDamage', 'DebuffDuration', 'CriticalDamage'], { mode: 'always', calcKey: 'BonusOnHitDamage', cap: 0 }],
  // negativos: nao podem virar on-hit
  ['Sona',    'Accelerando: Sona recebe Aceleração permanentemente para as Habilidades básicas (exceto a ultimate), caso use-as corretamente, até um limite. Depois disso, o uso bem-sucedido reduz o Tempo de Recarga restante da ultimate.Power Chord: depois de algumas Habilidades conjuradas, o próximo Ataque de Sona causará Dano Mágico adicional e um efeito extra com base na última Habilidade básica ativada por ela.', ['PowerChordDamage', 'AccelerandoAHCurrent'], null],
  ['Sylas',   'Após conjurar uma habilidade, Sylas armazena uma carga de Explosão de Petricita. Seus ataques básicos gastam uma carga e agitam as correntes energizadas ao redor dele, causando Dano Mágico adicional.', ['PassiveAoEDamage'], null],
  ['Caitlyn', 'A cada poucos ataques básicos, ou contra um alvo preso em uma armadilha ou rede, Caitlyn fará um disparo Bem na Mira causando dano adicional que escala com sua Chance de Acerto Crítico.', ['HeadShotBonusDamage'], null],
  ['Akshan',  'Os Ataques e Habilidades de Akshan causam dano adicional a cada terceiro acerto e concedem a ele um Escudo se o alvo for um Campeão.', ['PassiveProcDamage', 'SecondAutoDamage'], null],
  ['Shaco',   'Os ataques básicos de Shaco e Veneno de Dois Gumes causam dano adicional ao atingirem o inimigo por trás.', ['BasicAttackDamage', 'ShivDamage', 'ShivDamageExecute'], null],
  ['Samira',  'Seus Ataques corpo a corpo causam Dano Mágico adicional.', ['BonusMeleeDamage'], null],
  ['Twitch',  'Os ataques básicos de Twitch infectam o alvo %i:OnHit% ao contato, causando Dano Verdadeiro a cada segundo.', ['DamagePerSecond'], null],
  ['Milio',   'As habilidades de Milio encantam aliados ao toque, fazendo com que o próximo ataque deles cause uma explosão de dano adicional.', ['BurnDamage'], null],
];
let falhas = 0;
for (const [champ, txt, calcs, esperado] of CASOS) {
  const r = ctx.__d(txt, calcs);
  const ok = esperado === null ? r === null : (r && r.mode === esperado.mode && r.calcKey === esperado.calcKey && (r.cap || 0) === esperado.cap);
  if (!ok) falhas++;
  console.log((ok ? '[OK]    ' : '[FALHOU]') + ' ' + champ.padEnd(9) + ' -> ' + (r ? `${r.mode}${r.cap ? '/' + r.cap : ''} (${r.calcKey})` : 'nao mapeia') + (ok ? '' : '   esperado: ' + JSON.stringify(esperado)));
}
console.log(falhas ? `\n${falhas} caso(s) falharam` : `\nTodos os ${CASOS.length} casos passaram.`);
process.exit(falhas ? 1 : 0);
