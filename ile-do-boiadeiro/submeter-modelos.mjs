// Entrada compatível: um único fluxo de validação, auditoria e submissão.
// Sem argumentos: validação local. --audit: consulta ao provedor.
// --submit: usa os controles de conta, identidade e autorização do gerenciador.
const args = process.argv.slice(2);
if (args.length === 0) process.argv.push('--validate');
else if (args.length === 1 && args[0] === '--audit') process.argv.splice(2,1);
else if (args.length !== 1 || args[0] !== '--submit') {
  console.error('Use sem argumentos, --audit ou --submit.');
  process.exit(1);
}
await import('./gerenciar-modelos.mjs');
